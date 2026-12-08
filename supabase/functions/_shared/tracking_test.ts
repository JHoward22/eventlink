// Run: npx deno test --no-config --node-modules-dir=none --allow-env supabase/functions/_shared/
import { createHmac } from "node:crypto";
import { deliverEmail, deliverSms, textToHtml } from "./delivery.ts";
import { linksIn, openPixel, trackBase, twilioSignatureValid, withTrackedLinks } from "./tracking.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("links are found once each, without trailing punctuation", () => {
  const text = "Tickets: https://t.example/e/show. Again https://t.example/e/show! And https://t.example/e/show/vip";
  const links = linksIn(text);
  assert(links.length === 2 && links[0] === "https://t.example/e/show" && links[1] === "https://t.example/e/show/vip", JSON.stringify(links));
});

Deno.test("each link is swapped for its own tracked link, even when one is the start of another", () => {
  const text = "Go https://t.example/e/show. VIP https://t.example/e/show/vip";
  const out = withTrackedLinks(text, new Map([["https://t.example/e/show", "aaaaaaaaaaaa"], ["https://t.example/e/show/vip", "bbbbbbbbbbbb"]]), "https://x/track");
  assert(out === "Go https://x/track?k=aaaaaaaaaaaa. VIP https://x/track?k=bbbbbbbbbbbb", out);
});

Deno.test("links without a key are left alone", () => {
  assert(withTrackedLinks("See https://a.example", new Map(), "https://x") === "See https://a.example", "unchanged");
});

Deno.test("emails make links tappable and escape everything else", () => {
  const html = textToHtml("Hi <b>you</b>\nTickets: https://t.example/x?a=1&b=2.");
  assert(html.includes("&lt;b&gt;you&lt;/b&gt;<br>"), "escaped with line break");
  assert(html.includes('<a href="https://t.example/x?a=1&amp;b=2" style="color:#B7791F">https://t.example/x?a=1&amp;b=2</a>.'), html);
});

Deno.test("the open pixel and tracker address come from the project URL", () => {
  Deno.env.set("SUPABASE_URL", "https://ref.supabase.co/");
  assert(trackBase() === "https://ref.supabase.co/functions/v1/ticketing-track", trackBase());
  assert(openPixel(trackBase(), "r1").includes('src="https://ref.supabase.co/functions/v1/ticketing-track?o=r1"'), "pixel");
});

Deno.test("Twilio's signature is checked exactly as Twilio computes it", async () => {
  const url = "https://ref.supabase.co/functions/v1/ticketing-track?s=11111111-2222-4333-8444-555555555555";
  const params = { MessageStatus: "delivered", MessageSid: "SM123", AccountSid: "AC1", To: "+15555550100" };
  const data = url + Object.keys(params).sort().map((k) => k + params[k as keyof typeof params]).join("");
  const signature = createHmac("sha1", "secret-token").update(data).digest("base64");
  assert(await twilioSignatureValid("secret-token", url, params, signature), "valid signature accepted");
  assert(!(await twilioSignatureValid("other-token", url, params, signature)), "wrong token refused");
  assert(!(await twilioSignatureValid("secret-token", url, { ...params, MessageStatus: "failed" }, signature)), "tampered body refused");
  assert(!(await twilioSignatureValid("secret-token", url, params, "")), "missing signature refused");
});

Deno.test("texts ask Twilio for a delivery report and return its message id", async () => {
  let sent = new URLSearchParams();
  globalThis.fetch = ((_input: string | URL | Request, init: RequestInit = {}) => {
    sent = new URLSearchParams(String(init.body));
    return Promise.resolve(new Response('{"sid":"SM42"}', { status: 201 }));
  }) as typeof fetch;
  const result = await deliverSms("+15555550100", "Doors at 7", {}, {
    provider: "twilio", accountSid: "AC" + "1".repeat(32), authToken: "t", from: "+15555550199",
  }, { statusCallback: "https://x/track?s=r1" });
  assert(result.provider === "twilio" && result.messageId === "SM42", JSON.stringify(result));
  assert(sent.get("StatusCallback") === "https://x/track?s=r1", "status callback sent");
});

Deno.test("emails return the provider's message id", async () => {
  globalThis.fetch = ((input: string | URL | Request) =>
    Promise.resolve(
      String(input).includes("sendgrid")
        ? new Response(null, { status: 202, headers: { "x-message-id": "sg-1" } })
        : new Response('{"id":"re-1"}'),
    )) as typeof fetch;
  const resend = await deliverEmail({ to: "a@b.co", subject: "s", text: "t" }, { provider: "resend", apiKey: "re_x", fromEmail: "t@x.co" });
  const sendgrid = await deliverEmail({ to: "a@b.co", subject: "s", text: "t" }, { provider: "sendgrid", apiKey: "SG.x", fromEmail: "t@x.co" });
  assert(resend.messageId === "re-1" && sendgrid.messageId === "sg-1", JSON.stringify([resend, sendgrid]));
});
