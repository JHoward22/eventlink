/**
 * Campaign results tracking (ticketing-track): short tracked links, an open pixel for emails and
 * Twilio delivery reports. Works the same whichever email or SMS provider sends the message.
 */
import { LINK_PATTERN, splitTrailing } from "./delivery.ts";

/** Public address of the ticketing-track function ("" when it can't be worked out). */
export function trackBase() {
  const base = (Deno.env.get("SUPABASE_URL") || "").trim().replace(/\/$/, "");
  return base ? `${base}/functions/v1/ticketing-track` : "";
}

/** The distinct web links in a message, as they'll be matched for replacing. */
export function linksIn(text: string) {
  return [...new Set((text.match(LINK_PATTERN) || []).map((match) => splitTrailing(match).link))];
}

/** Swaps each link for its tracked link; links without a key stay as they are. */
export function withTrackedLinks(text: string, keys: Map<string, string>, base: string) {
  return text.replace(LINK_PATTERN, (match) => {
    const { link, tail } = splitTrailing(match);
    const key = keys.get(link);
    return key ? `${base}?k=${key}${tail}` : match;
  });
}

/** A 1×1 image that counts an email open. */
export const openPixel = (base: string, recipientId: string) =>
  `<img src="${base}?o=${recipientId}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0" />`;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Twilio signs each status report: base64 HMAC-SHA1 (auth token) of the full URL followed by every
 * POST parameter's name and value, sorted by name.
 */
export async function twilioSignatureValid(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string,
) {
  if (!authToken || !signature) return false;
  const data = url + Object.keys(params).sort().map((key) => key + params[key]).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  const expected = btoa(String.fromCharCode(...mac));
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
