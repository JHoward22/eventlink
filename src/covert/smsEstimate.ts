import type { SmsUsage } from "./types";

/** What one blast will use of the month's texts, and how many people it would leave out. */
export function blastEstimate(usage: SmsUsage, segmentsPerText: number, people: number) {
  const segments = segmentsPerText * people;
  if (!usage.capped || segmentsPerText <= 0) return { segments, sendable: people, paused: 0 };
  const sendable = Math.max(0, Math.min(people, Math.floor(usage.remaining / segmentsPerText)));
  return { segments, sendable, paused: people - sendable };
}
