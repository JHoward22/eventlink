import { filterLabel } from "./fanFilter";
import type { AudienceDefinition, Event } from "./types";
import { formatEventDate } from "./dates";

/**
 * Fields a message can use. The outbox fills these per recipient when it sends
 * (ticketing_message_variables + ticketing-outbox); the preview uses the same names.
 */
export const MERGE_FIELDS = [
  { key: "first_name", label: "First name" },
  { key: "event_name", label: "Event" },
  { key: "venue", label: "Venue" },
  { key: "city", label: "City" },
  { key: "event_date", label: "Date" },
  { key: "event_time", label: "Doors time" },
  { key: "ticket_link", label: "Ticket link" },
  { key: "event_link", label: "Event link" },
] as const;

export const REFUND_FIELD = { key: "refund_amount", label: "Refund amount" } as const;

/** Unknown fields render empty, the same as the server. */
export function renderTemplate(template: string, vars: Record<string, string>) {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key: string) => vars[key] ?? "");
}

export function sampleVariables(event: Event | undefined, firstName = "Jordan") {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const date = event?.date ? formatEventDate(event.date) : "December 12, 2026";
  return {
    first_name: firstName,
    event_name: event?.name || "Your next show",
    venue: event?.venue || "the venue",
    city: event?.city || "",
    event_date: date,
    event_time: event?.time || "7:00 PM",
    ticket_link: `${origin}/tickets`,
    event_link: event
      ? `${origin}/events/${encodeURIComponent(event.publicSlug || event.id)}`
      : `${origin}/tickets`,
    refund_amount: "$45.00",
  };
}

/** GSM-7 messages split at 160 characters, or 153 per part once they span several. */
export function smsParts(text: string) {
  if (text.length <= 160) return 1;
  return Math.ceil(text.length / 153);
}

export function audienceLabel(definition: AudienceDefinition, events: Event[]) {
  switch (definition.kind) {
    case "all_subscribers":
      return "Everyone subscribed";
    case "event_ticket_holders": {
      const name = events.find((e) => e.id === definition.event_id)?.name || "event";
      const suffix =
        definition.checked_in === true
          ? " (checked in)"
          : definition.checked_in === false
            ? " (not checked in)"
            : "";
      return `Ticket holders: ${name}${suffix}`;
    }
    case "past_attendees":
      return "Past attendees";
    case "repeat_buyers":
      return `Repeat buyers (${definition.min_orders || 2}+ events)`;
    case "fan_ids":
      return definition.fan_ids.length === 1 ? "1 person" : `${definition.fan_ids.length} people`;
    case "segment":
      return `Segment: ${filterLabel(definition.filter)}`;
  }
}
