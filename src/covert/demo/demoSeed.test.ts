import { describe, expect, test } from "vitest";
import { buildDemoSnapshot, DEMO_SEED_VERSION, demoSeedDate } from "./demoSeed";

describe("demo seed", () => {
  const anchor = new Date(2026, 11, 8, 12, 0, 0);

  test("is deterministic for a calendar day and carries freshness metadata", () => {
    const first = buildDemoSnapshot(anchor);
    const second = buildDemoSnapshot(new Date(2026, 11, 8, 21, 30, 0));
    expect(second).toEqual(first);
    expect(first.seedVersion).toBe(DEMO_SEED_VERSION);
    expect(first.seededForDate).toBe(demoSeedDate(anchor));
  });

  test("fills the product with coherent, fictional data", () => {
    const snapshot = buildDemoSnapshot(anchor);
    expect(snapshot.events.filter((event) => event.isPast)).toHaveLength(5);
    expect(snapshot.events.filter((event) => !event.isPast)).toHaveLength(5);
    expect(snapshot.tickets.length).toBeGreaterThanOrEqual(2_000);
    expect(snapshot.tickets.length).toBeLessThanOrEqual(2_500);
    expect(snapshot.orders.length).toBeLessThanOrEqual(1_100);
    expect(snapshot.customers.every((fan) => fan.email.endsWith("@example.com"))).toBe(true);
    expect(snapshot.tickets.every((ticket) => ticket.customerEmail.endsWith("@example.com"))).toBe(true);

    const tierLists = snapshot.events.map((event) => event.tiers.map((tier) => tier.name).join("|"));
    expect(new Set(tierLists).size).toBe(snapshot.events.length);
    snapshot.events.forEach((event) => {
      const valid = snapshot.tickets.filter((ticket) => ticket.eventId === event.id && ticket.status === "valid");
      expect(event.ticketsSold).toBe(valid.length);
      expect(event.checkedIn).toBe(valid.filter((ticket) => ticket.checkedIn).length);
      event.tiers.forEach((tier) => {
        expect(tier.sold).toBe(valid.filter((ticket) => ticket.tierName === tier.name).length);
        expect(tier.sold).toBeLessThanOrEqual(tier.quantity);
      });
      const gross = snapshot.orders
        .filter((order) => order.eventId === event.id && ["confirmed", "partially_refunded"].includes(order.status))
        .reduce((sum, order) => sum + order.total, 0);
      expect(event.revenue).toBeCloseTo(gross, 2);
      expect(snapshot.mockLinks?.[event.id]?.length).toBeGreaterThanOrEqual(4);
      expect(snapshot.mockPublicDetails?.[event.id]?.address).toBeTruthy();
    });
  });

  test("keeps recent activity in the dashboard ranges", () => {
    const snapshot = buildDemoSnapshot(anchor);
    const at = anchor.getTime();
    expect(snapshot.orders.some((order) => at - new Date(order.createdAt).getTime() <= 24 * 60 * 60 * 1000)).toBe(true);
    expect(snapshot.orders.some((order) => at - new Date(order.createdAt).getTime() <= 7 * 24 * 60 * 60 * 1000)).toBe(true);
  });
});
