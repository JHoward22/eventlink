/**
 * How a text is billed: segments, the way Twilio and the carriers count them. Plain functions with
 * no imports, used by the outbox, the composer's estimate and the app's tests.
 *
 * GSM-7 (the basic SMS alphabet): 160 characters in one segment, 153 per segment when split.
 *   Characters from the extension table (^ { } \ [ ~ ] | € and form feed) take two.
 * UCS-2 (anything else, emoji included): 70 in one segment, 67 per segment when split, counted
 *   in UTF-16 units (an emoji is two).
 */

const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
  "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENDED = "^{}\\[~]|€\f";
const basic = new Set(Array.from(GSM_BASIC));
const extended = new Set(Array.from(GSM_EXTENDED));

export type SmsCount = { encoding: "GSM-7" | "UCS-2"; units: number; segments: number };

export function smsSegments(text: string): SmsCount {
  if (!text) return { encoding: "GSM-7", units: 0, segments: 0 };
  let units = 0;
  let gsm = true;
  for (const char of Array.from(text)) {
    if (basic.has(char)) units += 1;
    else if (extended.has(char)) units += 2;
    else {
      gsm = false;
      break;
    }
  }
  if (gsm) return { encoding: "GSM-7", units, segments: units <= 160 ? 1 : Math.ceil(units / 153) };
  const utf16 = text.length;
  return { encoding: "UCS-2", units: utf16, segments: utf16 <= 70 ? 1 : Math.ceil(utf16 / 67) };
}

export const OPT_OUT_LINE = "Reply STOP to opt out.";

/** Every blast says how to stop texts (carrier rules); added once, when the text doesn't already. */
export function withOptOut(text: string): string {
  if (/\bstop\b/i.test(text)) return text;
  const body = text.trimEnd();
  return body ? `${body}\n${OPT_OUT_LINE}` : OPT_OUT_LINE;
}

/**
 * Automations that are marketing (they count toward the monthly texts and carry the STOP line).
 * The rest are service messages to people with tickets: order confirmations, refunds, entry
 * details before doors, and changes to the event they bought for.
 */
const BLAST_TRIGGERS = new Set(["event_published", "inventory_threshold", "after_event"]);

export function isBlastTrigger(trigger: string): boolean {
  return BLAST_TRIGGERS.has(trigger);
}

/** Words that stop or restart texts from a number (carrier standard keywords). */
const STOP_WORDS = new Set([
  "STOP",
  "STOPALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
  "OPTOUT",
  "REVOKE",
]);
const START_WORDS = new Set(["START", "UNSTOP", "YES"]);

export function inboundKeyword(body: string, optOutType?: string | null): "stop" | "start" | null {
  const kind = (optOutType || "").trim().toUpperCase();
  if (kind === "STOP") return "stop";
  if (kind === "START") return "start";
  const word = body
    .trim()
    .toUpperCase()
    .replace(/[.!]+$/, "");
  if (STOP_WORDS.has(word)) return "stop";
  if (START_WORDS.has(word)) return "start";
  return null;
}
