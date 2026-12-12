import { describe, expect, it } from "vitest";
import type { Event, ExternalListing } from "./types";
import { pageItems } from "./promoterPage";
import { MockTicketingService } from "./services/MockTicketingService";

const NOW = new Date("2027-03-10T12:00:00Z").getTime();

const event = (id: string, date: string, patch: Partial<Event> = {}): Event =>
  ({
    id,
    name: `Show ${id}`,
    date,
    time: "20:00",
    venue: "Hall",
    city: "Buffalo",
    status: "Live",
    isPast: date < "2027-03-10",
    tiers: [],
    ...patch,
  }) as Event;

const listing = (
  id: string,
  startsAt: string,
  patch: Partial<ExternalListing> = {},
): ExternalListing => ({
  id,
  platform: "posh",
  title: `Posh ${id}`,
  startsAt,
  venue: "Roof",
  city: "Buffalo",
  ticketUrl: "https://posh.vip/e/x",
  hidden: false,
  ...patch,
});

describe("a promoter's page list", () => {
  const events = [
    event("a", "2027-03-20"),
    event("b", "2027-03-12"),
    event("old", "2027-02-01"),
    event("draft", "2027-03-15", { status: "Draft" }),
    event("unlisted", "2027-03-16", { listed: false }),
  ];
  const listings = [
    listing("p1", "2027-03-14T21:00:00Z"),
    listing("p0", "2027-03-11T21:00:00Z"),
    listing("past", "2027-03-01T21:00:00Z"),
    listing("hidden", "2027-03-13T21:00:00Z", { hidden: true }),
  ];

  it("mixes EventLink and other platforms by date, soonest first", () => {
    expect(pageItems(events, listings, "upcoming", "", NOW).map((i) => i.key)).toEqual([
      "x:p0",
      "e:b",
      "x:p1",
      "e:a",
    ]);
  });

  it("past: latest first, drafts, unlisted and hidden never shown", () => {
    expect(pageItems(events, listings, "past", "", NOW).map((i) => i.key)).toEqual([
      "x:past",
      "e:old",
    ]);
  });

  it("searches both", () => {
    expect(pageItems(events, listings, "upcoming", "posh p1", NOW).map((i) => i.key)).toEqual([
      "x:p1",
    ]);
    expect(pageItems(events, listings, "upcoming", "nothing like this", NOW)).toHaveLength(0);
    expect(pageItems(events, listings, "upcoming", "roof", NOW).map((i) => i.key)).toEqual([
      "x:p0",
      "x:p1",
    ]);
  });
});

describe("demo promoter page", () => {
  it("has a page at /demo with a bio, links and events on Posh and Eventbrite", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const org = await service.getPublicOrganization("demo");
    expect(org).toMatchObject({ name: "EventLink Demo", slug: "demo" });
    expect(org!.links.length).toBeGreaterThan(0);
    expect(await service.getPublicOrganization("someone-else")).toBeNull();
    const listings = await service.getPublicExternalListings("demo");
    expect(listings.map((l) => l.platform).sort()).toEqual(["eventbrite", "posh"]);
    expect(await service.getPublicExternalListings("someone-else")).toEqual([]);
  });

  it("checks the profile like the database", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    await expect(service.updateOrganization({ bio: "x".repeat(301) })).rejects.toThrow(/300/);
    await expect(
      service.updateOrganization({ links: [{ kind: "website", url: "http://insecure.example" }] }),
    ).rejects.toThrow(/https/);
    await expect(service.updateOrganization({ slug: "unsubscribe" })).rejects.toThrow(
      /not available/,
    );
    const saved = await service.updateOrganization({ bio: "New bio", slug: "demo-nights" });
    expect(saved).toMatchObject({ bio: "New bio", slug: "demo-nights" });
    expect(await service.getPublicOrganization("demo-nights")).not.toBeNull();
  });

  it("adding the same Eventbrite event twice updates it; hidden ones leave the page", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const first = await service.saveExternalListing({
      platform: "eventbrite",
      title: "Night One",
      startsAt: "2030-01-01T20:00:00Z",
      venue: "",
      city: "",
      ticketUrl: "https://www.eventbrite.com/e/42",
      externalRef: "42",
    });
    const again = await service.saveExternalListing({
      platform: "eventbrite",
      title: "Night One (moved)",
      startsAt: "2030-01-02T20:00:00Z",
      venue: "",
      city: "",
      ticketUrl: "https://www.eventbrite.com/e/42",
      externalRef: "42",
    });
    expect(again.id).toBe(first.id);
    await service.saveExternalListing({ ...again, hidden: true });
    expect((await service.getPublicExternalListings("demo")).some((l) => l.id === first.id)).toBe(
      false,
    );
    await expect(
      service.saveExternalListing({
        ...again,
        id: undefined,
        externalRef: undefined,
        ticketUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow(/https/);
  });
});
