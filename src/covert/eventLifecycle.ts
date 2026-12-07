// @ts-nocheck -- ported prototype code; strict types pending
const ISO_DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;

function dateKeyInTimezone(date: Date, timezone?: string | null): string {
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: timezone || "UTC",
  };

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", options).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).formatToParts(date);
  }

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/**
 * Canonical event dates are calendar dates in the event's timezone. An event becomes
 * historical after that calendar date, without changing its ticket publication state.
 */
export function isPastEventDate(
  eventDate: string | null | undefined,
  timezone?: string | null,
  now = new Date(),
): boolean {
  const match = eventDate?.match(ISO_DATE_PREFIX);
  if (!match) return false;

  const eventDateKey = `${match[1]}-${match[2]}-${match[3]}`;
  return eventDateKey < dateKeyInTimezone(now, timezone);
}
