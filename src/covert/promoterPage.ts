import type { Event, ExternalListing, ProfileLinkKind } from "./types";

/**
 * A promoter's page (/<slug>) mixes their EventLink events and their events on other platforms
 * (which link out) into one list per tab, by date: upcoming soonest first, past latest first.
 */
export type PageItem =
  | { kind: "eventlink"; key: string; sortKey: string; event: Event }
  | { kind: "external"; key: string; sortKey: string; listing: ExternalListing };

export const LINK_LABEL: Record<ProfileLinkKind, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  x: "X",
  youtube: "YouTube",
  spotify: "Spotify",
  website: "Website",
};

export const PLATFORM_TICKETS_LABEL: Record<ExternalListing["platform"], string> = {
  posh: "Tickets on Posh",
  eventbrite: "Tickets on Eventbrite",
  other: "Get tickets",
};

const eventSortKey = (event: Event) =>
  `${event.date || "9999-12-31"}T${event.doorsTime || event.time || "00:00"}`;

export const isPastListing = (listing: ExternalListing, now = Date.now()) =>
  new Date(listing.startsAt).getTime() < now;

export function pageItems(
  events: Event[],
  listings: ExternalListing[],
  tab: "upcoming" | "past",
  search = "",
  now = Date.now(),
): PageItem[] {
  const q = search.trim().toLowerCase();
  const matches = (...values: string[]) => !q || values.some((v) => v.toLowerCase().includes(q));
  const items: PageItem[] = [
    ...events
      .filter((e) => e.status !== "Draft" && !e.isTemplate && e.listed !== false)
      .filter((e) => (tab === "past") === Boolean(e.isPast || e.status === "Ended"))
      .filter((e) => matches(e.name, e.venue, e.city))
      .map((event) => ({
        kind: "eventlink" as const,
        key: `e:${event.id}`,
        sortKey: eventSortKey(event),
        event,
      })),
    ...listings
      .filter((l) => !l.hidden && (tab === "past") === isPastListing(l, now))
      .filter((l) => matches(l.title, l.venue, l.city))
      .map((listing) => ({
        kind: "external" as const,
        key: `x:${listing.id}`,
        sortKey: listing.startsAt.slice(0, 16),
        listing,
      })),
  ];
  return items.sort((a, b) =>
    tab === "upcoming" ? a.sortKey.localeCompare(b.sortKey) : b.sortKey.localeCompare(a.sortKey),
  );
}
