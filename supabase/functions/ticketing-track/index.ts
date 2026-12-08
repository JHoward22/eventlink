import { serviceClient } from "../_shared/http.ts";
import { platformSmsAccount, teamAccounts } from "../_shared/delivery.ts";
import { trackBase, twilioSignatureValid, UUID } from "../_shared/tracking.ts";

/**
 * Public endpoint for campaign results (no sign-in: mail apps, phones and Twilio call it).
 *   GET  ?o=<recipient>  an email was opened (returns a 1×1 image)
 *   GET  ?k=<key>        a tracked link was tapped (counts it, then forwards to the real page)
 *   POST ?s=<recipient>  Twilio's delivery report for a text (signature checked)
 * Nothing here reveals data; unknown ids and keys just do nothing.
 */
const PIXEL = Uint8Array.from(atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"), (c) => c.charCodeAt(0));
const noStore = { "Cache-Control": "no-store, no-cache, must-revalidate, private", Pragma: "no-cache" };

const pixel = () => new Response(PIXEL, { headers: { "Content-Type": "image/gif", ...noStore } });

function expiredPage() {
  const home = (Deno.env.get("TICKETING_PUBLIC_APP_URL") || "").split(",")[0]?.trim();
  if (home && /^https?:\/\//.test(home)) return Response.redirect(home, 302);
  return new Response(
    "<!doctype html><meta name=viewport content='width=device-width'><title>Link expired</title><p style='font-family:sans-serif;padding:24px'>This link has expired.</p>",
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", ...noStore } },
  );
}

Deno.serve(async (request) => {
  const url = new URL(request.url);
  const admin = serviceClient();
  try {
    if (request.method === "GET") {
      const opened = url.searchParams.get("o") || "";
      if (opened) {
        if (UUID.test(opened)) await admin.rpc("ticketing_record_open", { p_recipient: opened });
        return pixel();
      }
      const key = url.searchParams.get("k") || "";
      if (key) {
        const { data } = await admin.rpc("ticketing_record_click", { p_key: key });
        if (typeof data === "string" && /^https?:\/\//.test(data)) {
          return new Response(null, { status: 302, headers: { Location: data, ...noStore } });
        }
        return expiredPage();
      }
    }

    if (request.method === "POST") {
      const recipient = url.searchParams.get("s") || "";
      if (!UUID.test(recipient)) return new Response(null, { status: 404 });
      const form = await request.formData();
      const params: Record<string, string> = {};
      for (const [name, value] of form.entries()) params[name] = String(value);
      // The token of the Twilio account that sent it: the team's own, else the platform's.
      const { data: org } = await admin.rpc("ticketing_recipient_org", { p_recipient: recipient });
      if (!org) return new Response(null, { status: 404 });
      const account = (await teamAccounts(admin, String(org))).sms || platformSmsAccount();
      // Twilio signs the exact address it was given, which the outbox built from trackBase().
      const signed = `${trackBase()}?s=${recipient}`;
      const valid = account
        ? await twilioSignatureValid(account.authToken, signed, params, request.headers.get("x-twilio-signature") || "")
        : false;
      if (!valid) return new Response("Invalid signature", { status: 403 });
      await admin.rpc("ticketing_record_sms_status", {
        p_recipient: recipient,
        p_status: params.MessageStatus || params.SmsStatus || "",
        p_message_sid: params.MessageSid || params.SmsSid || null,
      });
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  } catch (error) {
    console.error("ticketing-track", error instanceof Error ? error.message : error);
    // Never break the person's tap: forward or show the pixel even if counting failed.
    if (url.searchParams.get("o")) return pixel();
    return request.method === "GET" ? expiredPage() : new Response(null, { status: 500 });
  }
});
