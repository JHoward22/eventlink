import type { SmsUsage } from "./types";

/**
 * What one blast will use, and how many people it would leave out: the month's included texts
 * first, then bought texts. A team's own Twilio is never capped.
 */
export function blastEstimate(usage: SmsUsage, segmentsPerText: number, people: number) {
  const segments = segmentsPerText * people;
  if (!usage.capped || segmentsPerText <= 0) return { segments, sendable: people, paused: 0 };
  const available = usage.remaining + (usage.credits ?? 0);
  const sendable = Math.max(0, Math.min(people, Math.floor(available / segmentsPerText)));
  return { segments, sendable, paused: people - sendable };
}

/**
 * The price of extra texts in cents, rounded up to a whole cent: the same as
 * ticketing_create_sms_purchase (the price per text is in hundredths of a cent).
 */
export function textPackPriceMinor(segments: number, pricePerTextCenticents: number) {
  return Math.floor((segments * pricePerTextCenticents + 99) / 100);
}

/** The pack sizes offered first (any amount from 500 can be typed). */
export const TEXT_PACKS = [1000, 5000, 10000, 25000];
export const MIN_TEXT_PACK = 500;
export const MAX_TEXT_PACK = 1000000;
