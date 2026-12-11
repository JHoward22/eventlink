import { json, serviceClient } from "../_shared/http.ts";

/**
 * Posh webhook inbox. A promoter pastes their capture address (Event › Door › Other platforms) into
 * Posh › Settings › Webhooks. Posh doesn't document its payload, so this ONLY records what arrives
 * (the latest 50 per organization) for us to read; it changes nothing, sends nothing back and never
 * calls Posh. verify_jwt is off: Posh can't send a Supabase session. The token in the address names
 * the organization; an unknown token records nothing.
 *
 *   POST …/functions/v1/ticketing-posh-capture?token=<48 hex characters>
 */
const MAX_BYTES = 200_000;
// Only headers that could help identify Posh's format or signature. Nothing else is kept.
const KEPT_HEADERS =
  /^(content-type|user-agent|x-posh-[a-z0-9-]+|x-signature[a-z0-9-]*|x-webhook-[a-z0-9-]+)$/;

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Send a POST" }, 405);
  const token = new URL(request.url).searchParams.get("token") || "";
  if (!/^[0-9a-f]{48}$/.test(token)) return json({ error: "Unknown address" }, 404);
  const declared = Number(request.headers.get("content-length") || "0");
  if (declared > MAX_BYTES) return json({ error: "Too large" }, 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES) return json({ error: "Too large" }, 413);

  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }
  if (payload === null || typeof payload !== "object") payload = { value: payload };
  const headers: Record<string, string> = {};
  request.headers.forEach((value, name) => {
    if (KEPT_HEADERS.test(name.toLowerCase())) headers[name.toLowerCase()] = value.slice(0, 500);
  });

  const { data, error } = await serviceClient().rpc("ticketing_record_capture", {
    p_token: token,
    p_platform: "posh",
    p_payload: payload,
    p_headers: headers,
  });
  if (error) return json({ error: "Not recorded" }, 400);
  if (data !== true) return json({ error: "Unknown address or too many requests" }, 404);
  return json({ ok: true });
});
