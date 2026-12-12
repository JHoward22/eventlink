import type { Cell } from "./exportFiles";
import type { FanConsentState, FanFilter, FanRow, FanSource, FanStage } from "./types";

/**
 * The fan list's rules on the browser side: the demo uses them to filter, the screens to label.
 * They mirror the database (ticketing_normalize_phone, ticketing_fan_row_matches) so the demo
 * behaves like production.
 */

/** Phones in one form: 10 digits → +1…, 11 starting with 1 → +…, 8–15 digits → +…, else null. */
export function normalizePhone(value: string | undefined | null): string | null {
  const digits = (value || "").replace(/\D/g, "");
  if (/^\d{10}$/.test(digits)) return `+1${digits}`;
  if (/^1\d{10}$/.test(digits)) return `+${digits}`;
  if (digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

export const totalSpentMinor = (row: Pick<FanRow, "eventLinkSpentMinor" | "otherSpentMinor">) =>
  row.eventLinkSpentMinor + row.otherSpentMinor;

/** Marketing email goes to anyone with an email who hasn't declined, unsubscribed or been turned off. */
export const isEmailable = (row: Pick<FanRow, "email" | "emailState">) =>
  Boolean(row.email) && (row.emailState === "opted_in" || row.emailState === "not_asked");

/** Texts only after the fan opted in (checkout "Text me" or START). */
export const isTextable = (row: Pick<FanRow, "phone" | "smsState">) =>
  Boolean(row.phone && normalizePhone(row.phone) === row.phone) && row.smsState === "opted_in";

export function fanMatches(row: FanRow, filter: FanFilter): boolean {
  const q = (filter.search || "").trim().toLowerCase();
  const digits = (filter.search || "").replace(/\D/g, "");
  if (
    q &&
    !(
      row.name.toLowerCase().includes(q) ||
      (row.email || "").includes(q) ||
      row.city.toLowerCase().includes(q) ||
      (digits.length >= 3 && (row.phone || "").replace(/\D/g, "").includes(digits))
    )
  )
    return false;
  if (filter.min_events !== undefined && row.eventsCount < filter.min_events) return false;
  if (filter.min_spent_minor !== undefined && totalSpentMinor(row) < filter.min_spent_minor)
    return false;
  if (filter.max_spent_minor !== undefined && totalSpentMinor(row) > filter.max_spent_minor)
    return false;
  if (filter.no_show !== undefined && row.noShowCount > 0 !== filter.no_show) return false;
  if (filter.attended !== undefined && row.attendedCount > 0 !== filter.attended) return false;
  if (filter.textable !== undefined && isTextable(row) !== filter.textable) return false;
  if (filter.emailable !== undefined && isEmailable(row) !== filter.emailable) return false;
  if (
    filter.unsubscribed !== undefined &&
    (row.emailState === "unsubscribed" || row.emailState === "turned_off") !== filter.unsubscribed
  )
    return false;
  if (filter.stage && row.stage !== filter.stage) return false;
  if (filter.source && row.firstSource !== filter.source) return false;
  if (filter.link_code && row.firstLinkCode !== filter.link_code) return false;
  if (filter.tags_any?.length) {
    const wanted = filter.tags_any.map((t) => t.toLowerCase());
    if (!row.tags.some((t) => wanted.includes(t.toLowerCase()))) return false;
  }
  if (filter.platforms?.length && !row.platforms.some((p) => filter.platforms!.includes(p)))
    return false;
  return true;
}

export const STAGE_LABEL: Record<FanStage, string> = {
  lead: "Lead",
  ticket_buyer: "Ticket buyer",
  repeat_fan: "Repeat fan",
  vip: "VIP",
};

export const SOURCE_LABEL: Record<FanSource, string> = {
  eventlink: "EventLink",
  door: "Door",
  eventbrite: "Eventbrite",
  posh: "Posh",
};

export const CONSENT_LABEL: Record<FanConsentState, string> = {
  opted_in: "Opted in",
  not_asked: "Not asked",
  declined: "Said no",
  unsubscribed: "Unsubscribed",
  stopped: "Replied STOP",
  turned_off: "Turned off",
};

const dollars = (minor: number) =>
  `$${(minor / 100).toLocaleString("en-US", { maximumFractionDigits: minor % 100 ? 2 : 0 })}`;

/** "3+ events · No-shows · Spent $50+": how a segment reads in campaigns and saved lists. */
export function filterLabel(filter: FanFilter): string {
  const parts: string[] = [];
  if (filter.search) parts.push(`"${filter.search}"`);
  if (filter.min_events) parts.push(`${filter.min_events}+ events`);
  if (filter.no_show === true) parts.push("No-shows");
  if (filter.attended === true) parts.push("Came to an event");
  if (filter.min_spent_minor) parts.push(`Spent ${dollars(filter.min_spent_minor)}+`);
  if (filter.max_spent_minor !== undefined)
    parts.push(`Spent up to ${dollars(filter.max_spent_minor)}`);
  if (filter.platforms?.length)
    parts.push(filter.platforms.map((p) => SOURCE_LABEL[p as FanSource] || p).join(" or "));
  if (filter.source) parts.push(`First from ${SOURCE_LABEL[filter.source]}`);
  if (filter.link_code) parts.push(`Link ${filter.link_code}`);
  if (filter.tags_any?.length) parts.push(`Tagged ${filter.tags_any.join(" or ")}`);
  if (filter.stage) parts.push(STAGE_LABEL[filter.stage]);
  if (filter.textable === true) parts.push("Textable");
  if (filter.emailable === true) parts.push("Emailable");
  if (filter.unsubscribed === true) parts.push("Unsubscribed");
  return parts.join(" · ") || "Everyone";
}

/** The full export: one row per fan, header first. */
export function fanExportTable(rows: FanRow[]): Cell[][] {
  return [
    [
      "Name",
      "Email",
      "Phone",
      "City",
      "Platforms",
      "First from",
      "Tracking link",
      "Events",
      "Tickets",
      "Attended",
      "No-shows",
      "EventLink spent",
      "Other platforms spent",
      "Total spent",
      "Last event",
      "Email marketing",
      "Texts",
      "Stage",
      "Tags",
    ],
    ...rows.map((row) => [
      row.name,
      row.email || "",
      row.phone || "",
      row.city,
      row.platforms.map((p) => SOURCE_LABEL[p as FanSource] || p).join(", "),
      row.firstSource ? SOURCE_LABEL[row.firstSource] : "",
      row.firstLinkName || "",
      row.eventsCount,
      row.tickets,
      row.attendedCount,
      row.noShowCount,
      row.eventLinkSpentMinor / 100,
      row.otherSpentMinor / 100,
      totalSpentMinor(row) / 100,
      row.lastEventDate || "",
      CONSENT_LABEL[row.emailState],
      CONSENT_LABEL[row.smsState],
      STAGE_LABEL[row.stage],
      row.tags.join(", "),
    ]),
  ];
}
