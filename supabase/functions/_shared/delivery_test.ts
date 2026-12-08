// Run: npx deno test --no-config --node-modules-dir=none --allow-env supabase/functions/_shared/
import { canDeliver, sendEmail, sendSms, teamAccounts } from "./delivery.ts";
import { checkResend, checkSendGrid, checkTwilio, IntegrationCheckError } from "./integrations.ts";

type Call = { url: string; init: RequestInit };
const calls: Call[] = [];
let respond: (url: string) => Response = () => new Response("{}", { status: 200 });
globalThis.fetch = ((input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  calls.push({ url, init });
  return Promise.resolve(respond(url));
}) as typeof fetch;

function reset(env: Record<string, string> = {}) {
  calls.length = 0;
  respond = () => new Response("{}", { status: 200 });
  for (const key of Object.keys(Deno.env.toObject())) if (key.startsWith("TICKETING_")) Deno.env.delete(key);
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
async function rejects(run: () => Promise<unknown>, pattern: RegExp) {
  try {
    await run();
  } catch (error) {
    assert(pattern.test((error as Error).message), `wrong error: ${(error as Error).message}`);
    return error as Error;
  }
  throw new Error(`expected an error matching ${pattern}`);
}
const body = (call: Call) => JSON.parse(String(call.init.body));
const header = (call: Call, name: string) => new Headers(call.init.headers).get(name) || "";

Deno.test("a team's own Resend account is used instead of the platform default", async () => {
  reset({ TICKETING_EMAIL_PROVIDER: "resend", TICKETING_EMAIL_API_KEY: "re_platform", TICKETING_EMAIL_FROM: "Covert <p@covert.test>" });
  const provider = await sendEmail(
    { to: "fan@example.com", subject: "Doors", text: "Hi" },
    { provider: "resend", apiKey: "re_team", fromEmail: "tickets@team.test", fromName: "Team Tickets" },
  );
  assert(provider === "resend", "provider");
  assert(calls[0]!.url === "https://api.resend.com/emails", "resend endpoint");
  assert(header(calls[0]!, "authorization") === "Bearer re_team", "team key used");
  assert(body(calls[0]!).from === "Team Tickets <tickets@team.test>", "team sender");
});

Deno.test("without a team account the platform's SendGrid default sends, attachments inline", async () => {
  reset({ TICKETING_EMAIL_PROVIDER: "sendgrid", TICKETING_EMAIL_API_KEY: "SG.platform", TICKETING_EMAIL_FROM: "Covert Tickets <p@covert.test>" });
  await sendEmail({
    to: "fan@example.com", subject: "Your tickets", text: "Hi", html: "<p>Hi</p>",
    attachments: [{ filename: "ticket-1.png", content: "AAAA", contentId: "ticket-1", contentType: "image/png" }],
  });
  const sent = body(calls[0]!);
  assert(calls[0]!.url === "https://api.sendgrid.com/v3/mail/send", "sendgrid endpoint");
  assert(sent.from.email === "p@covert.test" && sent.from.name === "Covert Tickets", "platform sender");
  assert(sent.content.length === 2 && sent.attachments[0].disposition === "inline" && sent.attachments[0].content_id === "ticket-1",
    "html and inline QR code");
});

Deno.test("a team's Twilio account sends texts, through a Messaging Service when given one", async () => {
  reset();
  await sendSms("+15555550100", "Doors at 7", {}, {
    provider: "twilio", accountSid: "AC" + "1".repeat(32), authToken: "token", from: "MG" + "2".repeat(32),
  });
  assert(calls[0]!.url.includes(`/Accounts/AC${"1".repeat(32)}/Messages.json`), "team account url");
  assert(header(calls[0]!, "authorization") === `Basic ${btoa(`AC${"1".repeat(32)}:token`)}`, "team credentials");
  const form = new URLSearchParams(String(calls[0]!.init.body));
  assert(form.get("MessagingServiceSid") === "MG" + "2".repeat(32) && !form.get("From"), "messaging service");
});

Deno.test("with nothing connected, sending says where to connect", async () => {
  reset();
  assert(!canDeliver("email") && !canDeliver("sms"), "nothing can deliver");
  await rejects(() => sendEmail({ to: "a@b.co", subject: "x", text: "y" }), /Settings › Integrations/);
  await rejects(() => sendSms("+15555550100", "x"), /Connect Twilio/);
  assert(calls.length === 0, "no request made");
});

Deno.test("a provider's refusal comes back with its reason", async () => {
  reset();
  respond = () => new Response('{"message":"The from address is not verified"}', { status: 403 });
  await rejects(
    () => sendEmail({ to: "a@b.co", subject: "x", text: "y" }, { provider: "resend", apiKey: "re_x", fromEmail: "t@team.test" }),
    /Resend returned 403: .*not verified/,
  );
});

Deno.test("team accounts are read from the database's stored connections", async () => {
  const rows: Record<string, unknown> = {
    email: { provider: "sendgrid", config: { fromEmail: "t@team.test", fromName: "Team" }, secret: "SG.key" },
    sms: { provider: "twilio", config: { from: "+15555550199" }, secret: `AC${"3".repeat(32)}:tok:en` },
  };
  const admin = { rpc: (_fn: string, args: Record<string, unknown>) => Promise.resolve({ data: rows[String(args.p_channel)], error: null }) };
  const accounts = await teamAccounts(admin, "org");
  assert(accounts.email?.provider === "sendgrid" && accounts.email.apiKey === "SG.key", "email account");
  assert(accounts.sms?.accountSid === `AC${"3".repeat(32)}` && accounts.sms.authToken === "tok:en", "token keeps its colons");
  assert(canDeliver("sms", accounts), "a team account can deliver");
});

// ---------------------------------------------------------------- checks before saving

const SID = "AC" + "a".repeat(32);

Deno.test("Twilio: a malformed Account SID is refused before calling Twilio", async () => {
  reset();
  await rejects(() => checkTwilio({ accountSid: "AC123", authToken: "x".repeat(32), from: "+15555550100" }), /starts with AC/);
  assert(calls.length === 0, "no request");
});

Deno.test("Twilio: wrong credentials are named as such", async () => {
  reset();
  respond = () => new Response("{}", { status: 401 });
  const error = await rejects(() => checkTwilio({ accountSid: SID, authToken: "x".repeat(32), from: "+15555550100" }), /didn't accept/);
  assert(error instanceof IntegrationCheckError, "plain-language error");
});

Deno.test("Twilio: the sending number must belong to the account", async () => {
  reset();
  respond = (url) =>
    url.includes("IncomingPhoneNumbers")
      ? new Response('{"incoming_phone_numbers":[]}')
      : new Response('{"status":"active","friendly_name":"Team"}');
  await rejects(() => checkTwilio({ accountSid: SID, authToken: "x".repeat(32), from: "+1 (555) 555-0100" }), /isn't a number in this Twilio account/);
});

Deno.test("Twilio: a working account is saved with a masked SID and the token kept secret", async () => {
  reset();
  respond = (url) =>
    url.includes("IncomingPhoneNumbers")
      ? new Response('{"incoming_phone_numbers":[{"sid":"PN1"}]}')
      : new Response('{"status":"active","friendly_name":"Team"}');
  const checked = await checkTwilio({ accountSid: SID, authToken: "t".repeat(32), from: "+15555550100" });
  assert(checked.config.accountSid === "AC…aaaa" && checked.config.from === "+15555550100", "public settings");
  assert(!JSON.stringify(checked.config).includes("t".repeat(32)), "token not in settings");
  assert(checked.secret === `${SID}:${"t".repeat(32)}`, "secret");
});

Deno.test("Resend: the sender's domain must be verified", async () => {
  reset();
  respond = () => new Response('{"data":[{"name":"team.test","status":"pending"}]}');
  await rejects(() => checkResend({ apiKey: "re_" + "k".repeat(20), fromEmail: "tickets@team.test" }), /isn't verified in Resend/);
  respond = () => new Response('{"data":[]}');
  await rejects(() => checkResend({ apiKey: "re_" + "k".repeat(20), fromEmail: "tickets@team.test" }), /Add and verify team\.test/);
  respond = () => new Response('{"data":[{"name":"team.test","status":"verified"}]}');
  const ok = await checkResend({ apiKey: "re_" + "k".repeat(20), fromEmail: "Tickets@Team.test", fromName: "Team <x>" });
  assert(ok.config.fromEmail === "tickets@team.test" && ok.config.fromName === "Team x", "clean sender");
});

Deno.test("Resend: a send-only key is accepted and checked by the test message", async () => {
  reset();
  respond = () => new Response('{"name":"restricted_api_key"}', { status: 403 });
  const ok = await checkResend({ apiKey: "re_" + "k".repeat(20), fromEmail: "tickets@team.test" });
  assert(String(ok.config.note).includes("test"), "explains the test checks it");
});

Deno.test("SendGrid: the key needs Mail Send access", async () => {
  reset();
  respond = () => new Response('{"scopes":["user.profile.read"]}');
  await rejects(() => checkSendGrid({ apiKey: "SG.abcdefghijkl.mnopqrstuvwxyz", fromEmail: "t@team.test" }), /can't send mail/);
  respond = () => new Response('{"scopes":["mail.send"]}');
  const ok = await checkSendGrid({ apiKey: "SG.abcdefghijkl.mnopqrstuvwxyz", fromEmail: "t@team.test" });
  assert(ok.secret.startsWith("SG."), "key kept");
});
