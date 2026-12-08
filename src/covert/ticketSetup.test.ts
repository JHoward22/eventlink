import { describe, expect, it } from "vitest";

import {
  friendlySaveError,
  fromLocalInput,
  normalizeSetup,
  setupProblems,
  toLocalInput,
} from "./ticketSetup";
import type { Event } from "./types";

const policy = {
  cancellation: "a",
  reschedule: "b",
  refund: "c",
  transfer: "d",
  reentry: "e",
  age: "f",
  accessibility: "g",
  feeTaxDisplay: "h",
  delivery: "i",
};
const event = (patch: Partial<Event> = {}): Event =>
  ({
    id: "EV-1",
    name: "Show",
    publicSlug: "show",
    status: "Draft",
    tiers: [{ id: "t1", name: "General Admission", price: 25, quantity: 100, sold: 0 }],
    promoCodes: [],
    ticketingPolicy: policy,
    ...patch,
  }) as Event;

describe("ticket setup helpers", () => {
  it("date pickers show and save local time without drifting", () => {
    const iso = "2026-12-12T23:30:00.000Z";
    // Round trip: what the picker shows saves back to the same moment.
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput("")).toBe("");
    expect(fromLocalInput("")).toBeUndefined();
  });

  it("a complete setup has no problems", () => {
    expect(setupProblems(event())).toEqual([]);
  });

  it("explains what's missing in plain words", () => {
    const problems = setupProblems(
      event({
        tiers: [{ id: "t1", name: "", price: 10, quantity: 5, sold: 8 }],
        ticketingPolicy: { ...policy, refund: "" },
        salesStartAt: "2026-12-12T20:00:00.000Z",
        salesEndAt: "2026-12-12T10:00:00.000Z",
      }),
    );
    expect(problems).toContain("Ticket 1 needs a name.");
    expect(problems.some((p) => p.includes("8 are already sold"))).toBe(true);
    expect(problems.some((p) => p.includes("Fill in the buyer policies (Refunds)"))).toBe(true);
    expect(problems).toContain("Sales must close after they open.");
    expect(setupProblems(event({ tiers: [] }))).toContain("Add at least one ticket type.");
  });

  it("turns database errors into plain words", () => {
    expect(friendlySaveError("Event setup changed; refresh before saving")).toMatch(
      /changed somewhere else/,
    );
    expect(friendlySaveError("Policy refund is required")).toMatch(/buyer policy/);
    expect(friendlySaveError("Access denied")).toMatch(/permission/);
  });

  it("RSVPs are always free, so they never carry a fee", () => {
    const saved = normalizeSetup(
      event({ tiers: [{ id: "r", name: "RSVP", price: 40, quantity: 50, sold: 0, kind: "rsvp" }] }),
    );
    expect(saved.tiers[0]!.price).toBe(0);
  });

  it("two tickets whose perks shared a code no longer share one perk", () => {
    const saved = normalizeSetup(
      event({
        tiers: [
          {
            id: "a",
            name: "GA",
            price: 10,
            quantity: 5,
            sold: 0,
            entitlements: [
              { code: "perk-1", name: "Early entry", kind: "early_entry", quantity: 1 },
            ],
          },
          {
            id: "b",
            name: "VIP",
            price: 50,
            quantity: 5,
            sold: 0,
            entitlements: [
              { code: "perk-1", name: "Meet & greet", kind: "meet_greet", quantity: 1 },
            ],
          },
        ],
      }),
    );
    const [a, b] = saved.tiers.map((tier) => tier.entitlements![0]!.code);
    expect(a).toBe("perk-1");
    expect(b).not.toBe("perk-1");
    // The same perk on two tickets keeps one code.
    const same = normalizeSetup(
      event({
        tiers: [
          {
            id: "a",
            name: "GA",
            price: 10,
            quantity: 5,
            sold: 0,
            entitlements: [{ code: "merch", name: "Merch", kind: "merchandise", quantity: 1 }],
          },
          {
            id: "b",
            name: "VIP",
            price: 50,
            quantity: 5,
            sold: 0,
            entitlements: [{ code: "merch", name: "Merch", kind: "merchandise", quantity: 1 }],
          },
        ],
      }),
    );
    expect(same.tiers.map((tier) => tier.entitlements![0]!.code)).toEqual(["merch", "merch"]);
  });
});
