import { describe, expect, it } from "vitest";
import type { Event } from "./types";
import {
  TRANSFER_POLICY,
  basicsChanged,
  eventFromScreen,
  screenFromEvent,
  screenProblems,
  type ScreenState,
} from "./eventScreen";

const policy = {
  cancellation: "a",
  reschedule: "b",
  refund: "c",
  transfer: "Transfers allowed",
  reentry: "e",
  age: "f",
  accessibility: "g",
  feeTaxDisplay: "h",
  delivery: "i",
};

const base: Event = {
  id: "EV-1",
  name: "Spring Clash",
  category: "4th Rope Wrestling",
  eventType: "4th Rope",
  date: "2099-05-02",
  time: "19:00",
  doorsTime: "19:00",
  venue: "Hall",
  city: "Atlanta, GA",
  image: "",
  status: "Draft",
  ticketsSold: 0,
  revenue: 0,
  checkedIn: 0,
  publicSlug: "spring-clash",
  ticketingVersion: 3,
  ticketingPolicy: policy,
  tiers: [
    { id: "ga", name: "GA", price: 25, quantity: 300, sold: 0, inventoryPoolId: "pool-ga", kind: "admission" },
    { id: "vip", name: "VIP", price: 80, quantity: 50, sold: 0, inventoryPoolId: "pool-vip", kind: "admission" },
  ],
  promoCodes: [{ id: "c1", code: "SAVE10", discountType: "percent", value: 10, usageCount: 0 }],
};

const edit = (patch: Partial<ScreenState>, event: Event = base) => ({ ...screenFromEvent(event), ...patch });

describe("event screen", () => {
  it("keeps an event exactly as it was when nothing changes, except transfers are never allowed", () => {
    const saved = eventFromScreen(screenFromEvent(base), base);
    expect(saved.tiers.map((tier) => [tier.id, tier.quantity, tier.inventoryPoolId])).toEqual([
      ["ga", 300, "pool-ga"],
      ["vip", 50, "pool-vip"],
    ]);
    expect(saved.ticketingVersion).toBe(3);
    expect(saved.publicSlug).toBe("spring-clash");
    expect(saved.ticketingPolicy?.transfer).toBe(TRANSFER_POLICY);
    expect(basicsChanged(screenFromEvent(base), base)).toBe(false);
  });

  it("password protected: every ticket needs the password, which is an access code", () => {
    const saved = eventFromScreen(edit({ passwordOn: true, password: "vip-night" }), base);
    expect(saved.tiers.every((tier) => tier.visibility === "code" && tier.accessCode === "VIP-NIGHT")).toBe(true);
    expect(saved.promoCodes).toContainEqual(expect.objectContaining({ code: "VIP-NIGHT", codeKind: "access", active: true }));
    expect(saved.screenSettings).toEqual({ passwordCode: "VIP-NIGHT" });
    // Loaded again, the password isn't listed with the other codes.
    const again = screenFromEvent(saved);
    expect(again.passwordOn).toBe(true);
    expect(again.promoCodes.map((code) => code.code)).toEqual(["SAVE10"]);
  });

  it("limit event capacity: one shared pool, each type's number becomes its maximum", () => {
    const saved = eventFromScreen(edit({ capacityOn: true, capacity: 320 }), base);
    const pools = new Set(saved.tiers.map((tier) => tier.inventoryPoolId));
    expect(pools.size).toBe(1);
    expect([...pools][0]).not.toMatch(/^pool-/);
    expect(saved.tiers.map((tier) => [tier.quantity, tier.releaseLimit])).toEqual([
      [320, 300],
      [320, 50],
    ]);
    // Reopened, each type shows its own maximum; switching the limit off gives each its own tickets.
    const reopened = screenFromEvent(saved);
    expect(reopened.tiers.map((tier) => tier.quantity)).toEqual([300, 50]);
    const off = eventFromScreen({ ...reopened, capacityOn: false }, saved);
    expect(off.tiers.map((tier) => [tier.quantity, tier.inventoryPoolId, tier.releaseLimit])).toEqual([
      [300, undefined, undefined],
      [50, undefined, undefined],
    ]);
  });

  it("VIP tables are one table ticket, and RSVP only makes everything free", () => {
    const vip = eventFromScreen(edit({ vipOn: true, vipDeposit: 500, vipTables: 4, vipNotes: "6 passes" }), base);
    expect(vip.tiers.at(-1)).toMatchObject({ kind: "table", price: 500, quantity: 4, description: "6 passes" });
    expect(screenFromEvent(vip).tiers).toHaveLength(2);
    const rsvp = eventFromScreen(edit({ rsvpOnly: true, vipOn: true, vipDeposit: 500, vipTables: 4 }), base);
    expect(rsvp.tiers.every((tier) => tier.kind === "rsvp" && tier.price === 0)).toBe(true);
    expect(rsvp.isRSVPOnly).toBe(true);
  });

  it("Show on Explore and the event type are saved; the Covert OS details are noticed", () => {
    const state = edit({ listed: false, type: "Concert", venue: "New Hall" });
    const saved = eventFromScreen(state, base);
    expect(saved).toMatchObject({ listed: false, eventType: "Concert", category: "Concert", venue: "New Hall" });
    expect(basicsChanged(state, base)).toBe(true);
  });

  it("says what to fix, on the right tab", () => {
    const problems = screenProblems(
      edit({ name: " ", passwordOn: true, password: "x", capacityOn: true, capacity: 0, vipOn: true, vipDeposit: 0, vipTables: 0 }),
      base,
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        { tab: "details", text: "Give the event a name." },
        { tab: "details", text: expect.stringContaining("password") },
        { tab: "tickets", text: "Set the event capacity (1 or more)." },
        { tab: "tickets", text: "Set the VIP table deposit." },
      ]),
    );
    expect(screenProblems(screenFromEvent(base), base)).toEqual([]);
  });

  it("a new event starts with one ticket type and the buyer policies filled in", () => {
    const fresh = screenFromEvent();
    expect(fresh.tiers).toHaveLength(1);
    expect(Object.values(fresh.policy).every(Boolean)).toBe(true);
    expect(screenProblems(fresh).map((problem) => problem.text)).toEqual(
      expect.arrayContaining(["Give the event a name.", "Add the venue."]),
    );
  });
});
