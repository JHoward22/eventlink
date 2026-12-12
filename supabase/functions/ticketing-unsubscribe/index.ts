import { corsHeaders, json, serviceClient } from "../_shared/http.ts";
import { firstAppUrl } from "../_shared/unsubscribe.ts";

/**
 * Unsubscribe from one promoter's marketing email. No sign-in (verify_jwt is off): the token in the
 * link is the fan's own, random and unguessable, and only ever turns marketing email off.
 *
 *   GET  ?t=<token>                    → the app's /unsubscribe page (a confirm button, so link
 *                                        scanners opening emails can't unsubscribe anyone)
 *   POST ?t=<token> (any body)         → unsubscribe; mail apps' one-click (RFC 8058) lands here
 *   POST {"action":"info","token"}     → the page asks who the promoter is (changes nothing)
 *   POST {"action":"unsubscribe","token"} → the page's confirm button
 */
const TOKEN = /^[0-9a-f]{48}$/;

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("t") || "";

  if (request.method === "GET") {
    const app = firstAppUrl(Deno.env.get("TICKETING_PUBLIC_APP_URL") || "");
    if (!app || !TOKEN.test(fromQuery)) {
      return new Response("This unsubscribe link isn't valid.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return Response.redirect(`${app}/unsubscribe?t=${fromQuery}`, 302);
  }
  if (request.method !== "POST") return json({ error: "Send a POST" }, 405);

  let action = "unsubscribe";
  let token = fromQuery;
  if ((request.headers.get("content-type") || "").includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as { action?: string; token?: string };
    if (body.action === "info") action = "info";
    if (typeof body.token === "string") token = body.token;
  }
  if (!TOKEN.test(token)) return json({ error: "This unsubscribe link isn't valid." }, 404);

  const admin = serviceClient();
  const result = await admin.rpc(
    action === "info" ? "ticketing_unsubscribe_info" : "ticketing_unsubscribe",
    {
      p_token: token,
    },
  );
  if (result.error) return json({ error: "Couldn't unsubscribe right now. Try again." }, 500);
  if (!result.data) return json({ error: "This unsubscribe link isn't valid." }, 404);
  return json(result.data);
});
