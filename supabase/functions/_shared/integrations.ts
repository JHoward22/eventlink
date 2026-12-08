/**
 * Checks a team's own credentials with the provider before they're saved, so a connection that
 * shows "Connected" really works. Each check returns the settings to keep (nothing secret) or
 * throws a plain-language reason.
 */

export class IntegrationCheckError extends Error {}

const E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export const maskSid = (sid: string) => `${sid.slice(0, 2)}…${sid.slice(-4)}`;

/** Twilio: the Account SID and Auth Token work, the account is active and the sender belongs to it. */
export async function checkTwilio(input: { accountSid: string; authToken: string; from: string }) {
  const accountSid = input.accountSid.trim();
  const authToken = input.authToken.trim();
  const from = input.from.replace(/[\s()-]/g, "");
  if (!/^AC[0-9a-fA-F]{32}$/.test(accountSid)) {
    throw new IntegrationCheckError("The Account SID starts with AC and has 34 characters (Twilio Console › Account info).");
  }
  if (authToken.length < 16) throw new IntegrationCheckError("Paste the Auth Token from Twilio Console › Account info.");
  if (!E164.test(from) && !/^MG[0-9a-fA-F]{32}$/.test(from)) {
    throw new IntegrationCheckError("Send from a Twilio number like +15551234567, or a Messaging Service SID (MG…).");
  }
  const auth = { Authorization: `Basic ${btoa(`${accountSid}:${authToken}`)}` };
  const account = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}.json`, { headers: auth });
  if (account.status === 401 || account.status === 404) {
    throw new IntegrationCheckError("Twilio didn't accept that Account SID and Auth Token.");
  }
  if (!account.ok) throw new IntegrationCheckError(`Twilio couldn't be reached (${account.status}). Try again.`);
  const details = (await account.json()) as { status?: string; friendly_name?: string };
  if (details.status && details.status !== "active") {
    throw new IntegrationCheckError(`This Twilio account is ${details.status}.`);
  }
  if (from.startsWith("MG")) {
    const service = await fetch(`https://messaging.twilio.com/v1/Services/${from}`, { headers: auth });
    if (service.status === 404) throw new IntegrationCheckError("That Messaging Service isn't in this Twilio account.");
    if (!service.ok) throw new IntegrationCheckError(`Twilio couldn't check the Messaging Service (${service.status}).`);
  } else {
    const numbers = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(from)}`,
      { headers: auth },
    );
    if (!numbers.ok) throw new IntegrationCheckError(`Twilio couldn't check the number (${numbers.status}).`);
    const list = (await numbers.json()) as { incoming_phone_numbers?: unknown[] };
    if (!list.incoming_phone_numbers?.length) {
      throw new IntegrationCheckError(`${from} isn't a number in this Twilio account.`);
    }
  }
  return {
    config: { accountSid: maskSid(accountSid), from, accountName: details.friendly_name || "" },
    secret: `${accountSid}:${authToken}`,
  };
}

function checkSender(fromEmail: string, fromName: string) {
  const email = fromEmail.trim().toLowerCase();
  if (!EMAIL.test(email)) throw new IntegrationCheckError("Enter the address emails come from, like tickets@yourdomain.com.");
  const name = fromName.trim().replace(/[<>"]/g, "").slice(0, 80);
  return { email, name, domain: email.split("@")[1]! };
}

/** Resend: the API key works and the sender's domain is verified in that Resend account. */
export async function checkResend(input: { apiKey: string; fromEmail: string; fromName?: string }) {
  const apiKey = input.apiKey.trim();
  if (!/^re_[A-Za-z0-9_]{10,}$/.test(apiKey)) throw new IntegrationCheckError("A Resend API key starts with re_.");
  const sender = checkSender(input.fromEmail, input.fromName || "");
  const response = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${apiKey}` } });
  if (response.status === 401) throw new IntegrationCheckError("Resend didn't accept that API key.");
  let note = "";
  if (response.status === 403) {
    // A "sending access" key can't list domains; the test message proves it works.
    note = "This key can only send, so the domain is checked when you send a test.";
  } else if (!response.ok) {
    throw new IntegrationCheckError(`Resend couldn't be reached (${response.status}). Try again.`);
  } else {
    const body = (await response.json()) as { data?: { name: string; status: string }[] };
    const domain = (body.data || []).find((d) => d.name.toLowerCase() === sender.domain);
    if (!domain) throw new IntegrationCheckError(`Add and verify ${sender.domain} in Resend first (Resend › Domains).`);
    if (domain.status !== "verified") {
      throw new IntegrationCheckError(`${sender.domain} isn't verified in Resend yet (it's ${domain.status}).`);
    }
  }
  return {
    config: { fromEmail: sender.email, fromName: sender.name, ...(note ? { note } : {}) },
    secret: apiKey,
  };
}

/** SendGrid: the API key works and is allowed to send mail. */
export async function checkSendGrid(input: { apiKey: string; fromEmail: string; fromName?: string }) {
  const apiKey = input.apiKey.trim();
  if (!/^SG\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/.test(apiKey)) {
    throw new IntegrationCheckError("A SendGrid API key starts with SG.");
  }
  const sender = checkSender(input.fromEmail, input.fromName || "");
  const response = await fetch("https://api.sendgrid.com/v3/scopes", { headers: { Authorization: `Bearer ${apiKey}` } });
  if (response.status === 401 || response.status === 403) throw new IntegrationCheckError("SendGrid didn't accept that API key.");
  if (!response.ok) throw new IntegrationCheckError(`SendGrid couldn't be reached (${response.status}). Try again.`);
  const body = (await response.json()) as { scopes?: string[] };
  if (!(body.scopes || []).includes("mail.send")) {
    throw new IntegrationCheckError("This SendGrid key can't send mail. Give it Mail Send access.");
  }
  return {
    config: {
      fromEmail: sender.email,
      fromName: sender.name,
      note: "SendGrid only sends from a verified sender or domain; send a test to confirm.",
    },
    secret: apiKey,
  };
}
