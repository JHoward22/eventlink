/**
 * Email and SMS delivery.
 *
 * Each team can connect its own accounts in Settings › Integrations (ticketing-integrations;
 * stored by ticketing_store_integration). Messages go out through the team's own account when it
 * has one, otherwise through the platform's default, set with Supabase secrets:
 *
 *   Email  TICKETING_EMAIL_PROVIDER=resend   TICKETING_EMAIL_API_KEY=re_...   TICKETING_EMAIL_FROM="EventLink <tickets@yourdomain.com>"
 *          TICKETING_EMAIL_PROVIDER=sendgrid TICKETING_EMAIL_API_KEY=SG...    TICKETING_EMAIL_FROM=...
 *   SMS    TICKETING_SMS_PROVIDER=twilio     TICKETING_SMS_ACCOUNT_SID=AC...  TICKETING_SMS_API_KEY=<auth token>
 *          TICKETING_SMS_FROM=+15551234567 (or a Messaging Service SID, MG...)
 *
 * Any other platform provider name posts JSON to TICKETING_<EMAIL|SMS>_ENDPOINT with a Bearer
 * TICKETING_<EMAIL|SMS>_API_KEY, for a relay of your own.
 */

export type Channel = "email" | "sms";

export type Attachment = {
  filename: string;
  content: string;
  contentId?: string;
  contentType?: string;
};

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Attachment[];
  /** Extra email headers (e.g. List-Unsubscribe on marketing email). */
  headers?: Record<string, string>;
  /** Sent only to a custom relay, which may want the raw data. */
  relay?: Record<string, unknown>;
};

export type EmailAccount = {
  provider: "resend" | "sendgrid";
  apiKey: string;
  fromEmail: string;
  fromName?: string;
};
export type SmsAccount = {
  provider: "twilio";
  accountSid: string;
  authToken: string;
  from: string;
};
export type TeamAccounts = { email?: EmailAccount; sms?: SmsAccount };

const env = (name: string) => (Deno.env.get(name) || "").trim();

export function providerName(channel: Channel) {
  return (
    env(
      channel === "email" ? "TICKETING_EMAIL_PROVIDER" : "TICKETING_SMS_PROVIDER",
    ).toLowerCase() || "none"
  );
}

/** "Name <email@x>" or "email@x" into its parts. */
export function parseFrom(value: string): { fromEmail: string; fromName?: string } {
  const match = /^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/.exec(value);
  if (match)
    return {
      fromEmail: match[2]!,
      ...(match[1] ? { fromName: match[1].replace(/^"|"$/g, "") } : {}),
    };
  return { fromEmail: value.trim() };
}

/** The platform's default email account, when one is set in the secrets. */
export function platformEmailAccount(): EmailAccount | null {
  const provider = providerName("email");
  if (provider !== "resend" && provider !== "sendgrid") return null;
  const apiKey = env("TICKETING_EMAIL_API_KEY");
  const from = env("TICKETING_EMAIL_FROM");
  if (!apiKey || !from) return null;
  return { provider, apiKey, ...parseFrom(from) };
}

/** The platform's default SMS account, when one is set in the secrets. */
export function platformSmsAccount(): SmsAccount | null {
  if (providerName("sms") !== "twilio") return null;
  const accountSid = env("TICKETING_SMS_ACCOUNT_SID");
  const authToken = env("TICKETING_SMS_API_KEY");
  const from = env("TICKETING_SMS_FROM");
  if (!accountSid || !authToken || !from) return null;
  return { provider: "twilio", accountSid, authToken, from };
}

function relayConfigured(channel: Channel) {
  const prefix = channel === "email" ? "TICKETING_EMAIL" : "TICKETING_SMS";
  const name = providerName(channel);
  return (
    name !== "none" &&
    name !== "resend" &&
    name !== "sendgrid" &&
    name !== "twilio" &&
    Boolean(env(`${prefix}_ENDPOINT`) && env(`${prefix}_API_KEY`))
  );
}

/** Is there any way to send on this channel (the team's own account or the platform's)? */
export function canDeliver(channel: Channel, team: TeamAccounts = {}) {
  if (channel === "email")
    return Boolean(team.email || platformEmailAccount() || relayConfigured("email"));
  return Boolean(team.sms || platformSmsAccount() || relayConfigured("sms"));
}

type Admin = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

/** The team's own connected accounts (Settings › Integrations). */
export async function teamAccounts(admin: Admin, organizationId: string): Promise<TeamAccounts> {
  const out: TeamAccounts = {};
  for (const channel of ["email", "sms"] as const) {
    const { data, error } = await admin.rpc("ticketing_integration_credentials", {
      p_org: organizationId,
      p_channel: channel,
    });
    if (error || !data) continue;
    const row = data as { provider: string; config: Record<string, string>; secret: string };
    if (
      channel === "email" &&
      (row.provider === "resend" || row.provider === "sendgrid") &&
      row.config.fromEmail
    ) {
      out.email = {
        provider: row.provider,
        apiKey: row.secret,
        fromEmail: row.config.fromEmail,
        ...(row.config.fromName ? { fromName: row.config.fromName } : {}),
      };
    }
    if (channel === "sms" && row.provider === "twilio" && row.config.from) {
      const split = row.secret.indexOf(":");
      if (split > 0) {
        out.sms = {
          provider: "twilio",
          accountSid: row.secret.slice(0, split),
          authToken: row.secret.slice(split + 1),
          from: row.config.from,
        };
      }
    }
  }
  return out;
}

function notConfigured(channel: Channel): never {
  throw new Error(
    `${channel === "email" ? "Email" : "SMS"} delivery is not set up. Connect ${
      channel === "email" ? "an email account" : "Twilio"
    } in Settings › Integrations.`,
  );
}

async function relay(channel: Channel, body: Record<string, unknown>) {
  const prefix = channel === "email" ? "TICKETING_EMAIL" : "TICKETING_SMS";
  const endpoint = env(`${prefix}_ENDPOINT`);
  const apiKey = env(`${prefix}_API_KEY`);
  if (!endpoint || !apiKey) notConfigured(channel);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${providerName(channel)} returned ${response.status}`);
}

async function failure(provider: string, response: Response) {
  const detail = await response.text().catch(() => "");
  return new Error(
    `${provider} returned ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`,
  );
}

const fromHeader = (account: EmailAccount) =>
  account.fromName
    ? `${account.fromName.replace(/[<>"]/g, "")} <${account.fromEmail}>`
    : account.fromEmail;

/** What the provider accepted: its name and its id for the message (when it gives one). */
export type Delivered = { provider: string; messageId: string | null };

async function sendWithResend(
  account: EmailAccount,
  message: EmailMessage,
): Promise<string | null> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${account.apiKey}` },
    body: JSON.stringify({
      from: fromHeader(account),
      to: [message.to],
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      ...(message.headers ? { headers: message.headers } : {}),
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map((file) => ({
              filename: file.filename,
              content: file.content,
              ...(file.contentId ? { content_id: file.contentId } : {}),
              ...(file.contentType ? { content_type: file.contentType } : {}),
            })),
          }
        : {}),
    }),
  });
  if (!response.ok) throw await failure("Resend", response);
  const body = (await response.json().catch(() => null)) as { id?: string } | null;
  return body?.id || null;
}

async function sendWithSendGrid(
  account: EmailAccount,
  message: EmailMessage,
): Promise<string | null> {
  const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${account.apiKey}` },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: message.to }] }],
      from: { email: account.fromEmail, ...(account.fromName ? { name: account.fromName } : {}) },
      subject: message.subject,
      content: [
        { type: "text/plain", value: message.text },
        ...(message.html ? [{ type: "text/html", value: message.html }] : []),
      ],
      ...(message.headers ? { headers: message.headers } : {}),
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map((file) => ({
              content: file.content,
              filename: file.filename,
              type: file.contentType || "application/octet-stream",
              disposition: file.contentId ? "inline" : "attachment",
              ...(file.contentId ? { content_id: file.contentId } : {}),
            })),
          }
        : {}),
    }),
  });
  if (!response.ok) throw await failure("SendGrid", response);
  return response.headers.get("x-message-id");
}

/** Sends an email through the given account, else the platform's. */
export async function deliverEmail(
  message: EmailMessage,
  account?: EmailAccount | null,
): Promise<Delivered> {
  const use = account || platformEmailAccount();
  if (use) {
    const messageId =
      use.provider === "sendgrid"
        ? await sendWithSendGrid(use, message)
        : await sendWithResend(use, message);
    return { provider: use.provider, messageId };
  }
  if (!relayConfigured("email")) notConfigured("email");
  await relay("email", {
    to: message.to,
    channel: "email",
    subject: message.subject,
    message: message.text,
    ...(message.relay || {}),
  });
  return { provider: providerName("email"), messageId: null };
}

/** Sends an email; returns the provider used. */
export async function sendEmail(message: EmailMessage, account?: EmailAccount | null) {
  return (await deliverEmail(message, account)).provider;
}

/** The Twilio account a text goes out through (the team's, else the platform's). */
export const smsAccountFor = (account?: SmsAccount | null) => account || platformSmsAccount();

/**
 * Sends a text through the given Twilio account, else the platform's. statusCallback asks Twilio
 * to report delivery there (campaign results).
 */
export async function deliverSms(
  to: string,
  text: string,
  meta: Record<string, unknown> = {},
  account?: SmsAccount | null,
  options: { statusCallback?: string } = {},
): Promise<Delivered> {
  const use = smsAccountFor(account);
  if (use) {
    const form = new URLSearchParams({ To: to, Body: text });
    form.set(use.from.startsWith("MG") ? "MessagingServiceSid" : "From", use.from);
    if (options.statusCallback) form.set("StatusCallback", options.statusCallback);
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(use.accountSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(`${use.accountSid}:${use.authToken}`)}`,
        },
        body: form,
      },
    );
    if (!response.ok) throw await failure("Twilio", response);
    const body = (await response.json().catch(() => null)) as { sid?: string } | null;
    return { provider: "twilio", messageId: body?.sid || null };
  }
  if (!relayConfigured("sms")) notConfigured("sms");
  await relay("sms", { to, channel: "sms", message: text, ...meta });
  return { provider: providerName("sms"), messageId: null };
}

/** Sends a text; returns the provider used. */
export async function sendSms(
  to: string,
  text: string,
  meta: Record<string, unknown> = {},
  account?: SmsAccount | null,
) {
  return (await deliverSms(to, text, meta, account)).provider;
}

export const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );

/** Web links in a message (trailing punctuation stays outside the link). */
export const LINK_PATTERN = /https?:\/\/[^\s<>"'()\]]+/g;
export const splitTrailing = (match: string) => {
  const link = match.replace(/[.,!?;:]+$/, "");
  return { link, tail: match.slice(link.length) };
};

/** Plain text with line breaks as simple, readable HTML; web links can be tapped. */
export const textToHtml = (text: string) => {
  const linked = escapeHtml(text).replace(LINK_PATTERN, (match) => {
    const { link, tail } = splitTrailing(match);
    return `<a href="${link}" style="color:#B7791F">${link}</a>${tail}`;
  });
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#111">${linked.replace(/\n/g, "<br>")}</div>`;
};
