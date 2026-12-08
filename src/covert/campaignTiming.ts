import type { Event } from "./types";

/**
 * Suggested send times for a blast, worked out from the event's date and doors/show time in the
 * event's own timezone (so "3 hours before doors" is right even when you're somewhere else).
 */

export type TimingSuggestion = { id: string; label: string; at: Date };

/** Minutes the timezone is ahead of UTC at that moment. */
function offsetMinutes(timeZone: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** The moment a wall-clock date and time happen in a timezone (device time if the zone is unknown). */
export function zonedTime(date: string, time: string, timeZone?: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  const t = /^(\d{1,2}):(\d{2})/.exec(time || "");
  if (!d || !t) return null;
  const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [hh, mm] = [Number(t[1]), Number(t[2])];
  if (!timeZone) return new Date(y, m - 1, day, hh, mm);
  try {
    const guess = Date.UTC(y, m - 1, day, hh, mm);
    const first = offsetMinutes(timeZone, new Date(guess));
    let at = guess - first * 60000;
    const second = offsetMinutes(timeZone, new Date(at));
    if (second !== first) at = guess - second * 60000;
    return new Date(at);
  } catch {
    return new Date(y, m - 1, day, hh, mm);
  }
}

/** "yyyy-mm-dd" moved by whole days. */
export function shiftDate(date: string, days: number) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!d) return date;
  const next = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]) + days));
  return next.toISOString().slice(0, 10);
}

/** Value for a datetime-local input (this device's time). */
export function toLocalInput(at: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** "Sat 6:00 PM" for a suggestion chip. */
export function formatSuggestion(at: Date) {
  return at.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Up to three future send times that suit the template: doors reminders a few hours before doors,
 * last-chance pushes the day before and the morning of the show, thank-yous the morning after.
 */
export function timingSuggestions(recipeId: string, event: Event | undefined, now = new Date()): TimingSuggestion[] {
  const tz = event?.timezone;
  const date = event?.date || "";
  const doors = event?.doorsTime || event?.time || "";
  const at = (day: string, time: string) => zonedTime(day, time, tz);
  const minus = (when: Date | null, hours: number) => (when ? new Date(when.getTime() - hours * 3600000) : null);
  const tomorrowTen = () => {
    const d = new Date(now.getTime() + 86400000);
    d.setHours(10, 0, 0, 0);
    return d;
  };
  const options: (TimingSuggestion | null)[] = [];
  const add = (id: string, label: string, when: Date | null) => {
    if (when && !Number.isNaN(when.getTime())) options.push({ id, label, at: when });
  };
  if (date) {
    switch (recipeId) {
      case "doors":
        add("doors-3h", "3 hours before doors", minus(at(date, doors), 3));
        add("show-noon", "Noon on show day", at(date, "12:00"));
        break;
      case "last-call":
        add("day-before-noon", "Day before, noon", at(shiftDate(date, -1), "12:00"));
        add("show-morning", "Morning of the show", at(date, "10:00"));
        break;
      case "presale":
        add("tomorrow-10", "Tomorrow, 10 AM", tomorrowTen());
        add("week-before", "A week before, 10 AM", at(shiftDate(date, -7), "10:00"));
        break;
      case "thanks":
        add("morning-after", "Morning after the show", at(shiftDate(date, 1), "10:00"));
        break;
      case "update":
        add("show-morning", "Morning of the show", at(date, "10:00"));
        break;
      default:
        add("day-before-6", "Day before, 6 PM", at(shiftDate(date, -1), "18:00"));
        add("show-morning", "Morning of the show", at(date, "10:00"));
        if (doors) add("doors-3h", "3 hours before doors", minus(at(date, doors), 3));
    }
  } else if (recipeId === "presale") {
    add("tomorrow-10", "Tomorrow, 10 AM", tomorrowTen());
  }
  // Only times still ahead (with a few minutes to spare), soonest first.
  return (options.filter(Boolean) as TimingSuggestion[])
    .filter((s) => s.at.getTime() > now.getTime() + 5 * 60000)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, 3);
}
