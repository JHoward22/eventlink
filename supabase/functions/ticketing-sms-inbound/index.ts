import { serviceClient } from "../_shared/http.ts";
import { platformSmsAccount, teamAccounts } from "../_shared/delivery.ts";
import { twilioSignatureValid } from "../_shared/tracking.ts";
import { inboundKeyword } from "../_shared/smsSegments.ts";

/**
 * Twilio's incoming-message webhook: STOP and START replies to EventLink's texts.
 *
 * Point EventLink's number (or Messaging Service) here, and any team's own Twilio number too. The
 * request is checked against the auth token of the account that owns the number it was sent to:
 *   EventLink's shared number  STOP stops texts from every promoter that texts through it
 *   a team's own number        STOP stops only that team's texts
 * START (UNSTOP, YES) brings back only what STOP ended. Twilio's Advanced Opt-Out sends the carrier
 * reply itself, so this answers with empty TwiML. Other replies are ignored.
 */
const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
const twiml = (status = 200) =>
  new Response(status === 200 ? EMPTY_TWIML : null, {
    status,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });

/** The exact public address Twilio signed (this function's URL). */
function signedUrl(request: Request) {
  const base = (Deno.env.get("SUPABASE_URL") || "").trim().replace(/\/$/, "");
  const query = new URL(request.url).search;
  return `${base}/functions/v1/ticketing-sms-inbound${query}`;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  try {
    const form = await request.formData();
    const params: Record<string, string> = {};
    for (const [name, value] of form.entries()) params[name] = String(value);
    const to = params.To || "";
    const from = params.From || "";
    const signature = request.headers.get("x-twilio-signature") || "";
    const admin = serviceClient();

    // Whose number was it? EventLink's own (by number or Messaging Service), else a team's.
    const platform = platformSmsAccount();
    const platformNumber =
      platform &&
      (platform.from === to ||
        (platform.from.startsWith("MG") && platform.from === params.MessagingServiceSid));
    let org: string | null = null;
    let authToken = "";
    if (platformNumber) {
      authToken = platform!.authToken;
    } else {
      const { data } = await admin.rpc("ticketing_org_for_sms_number", { p_number: to });
      if (!data) return twiml(404);
      org = String(data);
      authToken = (await teamAccounts(admin, org)).sms?.authToken || "";
    }
    if (!(await twilioSignatureValid(authToken, signedUrl(request), params, signature))) {
      return new Response("Invalid signature", { status: 403 });
    }

    const keyword = inboundKeyword(params.Body || "", params.OptOutType);
    if (keyword && from) {
      const { error } = await admin.rpc(
        keyword === "stop" ? "ticketing_sms_opt_out" : "ticketing_sms_opt_in",
        {
          p_phone: from,
          p_org: org,
        },
      );
      if (error) throw new Error(error.message);
    }
    return twiml();
  } catch (error) {
    console.error("ticketing-sms-inbound", error instanceof Error ? error.message : error);
    // A 5xx makes Twilio retry, so a STOP is never lost.
    return new Response(null, { status: 500 });
  }
});
