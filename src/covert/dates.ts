/**
 * How dates and times read across Covert Tickets: the month written out, the day and the year
 * ("December 12, 2026"), and event times on a 12-hour clock ("8:00 PM").
 */

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-12-12" → "December 12, 2026" (the calendar date as written, never shifted by time zones). */
export function formatEventDate(date: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || "");
  if (!m) return date || "";
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}, ${m[1]}` : date || "";
}

/** "20:00" → "8:00 PM"; anything else is returned as given. */
export function formatTime12(time: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec((time || "").trim());
  if (!m) return (time || "").trim();
  const h = Number(m[1]);
  if (h > 23) return (time || "").trim();
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`;
}

/** An event's display time without its date, for layouts that need separate lines. */
export function formatEventTime(event: {
  time?: string | null;
  showTime?: string | null;
  doorsTime?: string | null;
}): string {
  const showTime = event.showTime || event.time;
  return showTime
    ? formatTime12(showTime)
    : event.doorsTime
      ? `Doors ${formatTime12(event.doorsTime)}`
      : "";
}

/** An event's date and time: "December 12, 2026 · 8:00 PM" (doors time when there's no show time). */
export function formatEventWhen(event: {
  date?: string | null;
  time?: string | null;
  showTime?: string | null;
  doorsTime?: string | null;
}): string {
  const day = formatEventDate(event.date);
  const time = formatEventTime(event);
  if (!day) return time || "Date to be announced";
  return time ? `${day} · ${time}` : day;
}

/** A moment (ISO time) on this device's clock: "December 12, 2026 · 8:04 PM". */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (value == null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()} · ${formatTime12(
    `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`,
  )}`;
}

/** A moment's calendar day on this device: "December 12, 2026". */
export function formatDay(value: string | number | Date | null | undefined): string {
  if (value == null || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
