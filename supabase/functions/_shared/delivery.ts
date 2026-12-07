/**
 * Email and SMS delivery. Pick a provider with secrets only:
 *
 *   Email  TICKETING_EMAIL_PROVIDER=resend   TICKETING_EMAIL_API_KEY=re_...   TICKETING_EMAIL_FROM="Covert Tickets <tickets@yourdomain.com>"
 *   SMS    TICKETING_SMS_PROVIDER=twilio     TICKETING_SMS_ACCOUNT_SID=AC...  TICKETING_SMS_API_KEY=<auth token>
 *          TICKETING_SMS_FROM=+15551234567 (or a Messaging Service SID, MG...)
 *
 * Any other provider name posts JSON to TICKETING_<EMAIL|SMS>_ENDPOINT with a Bearer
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
  /** Sent only to a custom relay, which may want the raw data. */
  relay?: Record<string, unknown>;
};

const env = (name: string) => (Deno.env.get(name) || "").trim();

export function providerName(channel: Channel) {
  return (
    env(
      channel === "email" ? "TICKETING_EMAIL_PROVIDER" : "TICKETING_SMS_PROVIDER",
    ).toLowerCase() || "none"
  );
}

function notConfigured(channel: Channel): never {
  throw new Error(`${channel === "email" ? "Email" : "SMS"} delivery is not configured`);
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

export async function sendEmail(message: EmailMessage) {
  const provider = providerName("email");
  if (provider === "none") notConfigured("email");
  if (provider === "resend") {
    const apiKey = env("TICKETING_EMAIL_API_KEY");
    const from = env("TICKETING_EMAIL_FROM");
    if (!apiKey || !from) notConfigured("email");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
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
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Resend returned ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`,
      );
    }
    return provider;
  }
  await relay("email", {
    to: message.to,
    channel: "email",
    subject: message.subject,
    message: message.text,
    ...(message.relay || {}),
  });
  return provider;
}

export async function sendSms(to: string, text: string, meta: Record<string, unknown> = {}) {
  const provider = providerName("sms");
  if (provider === "none") notConfigured("sms");
  if (provider === "twilio") {
    const sid = env("TICKETING_SMS_ACCOUNT_SID");
    const token = env("TICKETING_SMS_API_KEY");
    const from = env("TICKETING_SMS_FROM");
    if (!sid || !token || !from) notConfigured("sms");
    const form = new URLSearchParams({ To: to, Body: text });
    form.set(from.startsWith("MG") ? "MessagingServiceSid" : "From", from);
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(`${sid}:${token}`)}`,
        },
        body: form,
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Twilio returned ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`,
      );
    }
    return provider;
  }
  await relay("sms", { to, channel: "sms", message: text, ...meta });
  return provider;
}

export const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );

/** Plain text with line breaks as simple, readable HTML. */
export const textToHtml = (text: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#111">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`;
