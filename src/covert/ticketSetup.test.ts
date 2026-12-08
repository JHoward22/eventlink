import { describe, expect, it } from "vitest";

import { friendlySaveError, fromLocalInput, setupProblems, toLocalInput } from "./ticketSetup";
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
});
