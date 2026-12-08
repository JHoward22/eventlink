import { describe, expect, it } from "vitest";
import { shiftDate, timingSuggestions, toLocalInput, zonedTime } from "./campaignTiming";
import type { Event } from "./types";

const event = (patch: Partial<Event> = {}) =>
  ({ id: "EV", name: "Show", date: "2027-05-02", time: "20:00", doorsTime: "19:00", timezone: "America/New_York", tiers: [], ...patch }) as Event;

describe("campaign timing suggestions", () => {
  it("reads wall-clock times in the event's own timezone, daylight saving included", () => {
    expect(zonedTime("2027-05-02", "19:00", "America/New_York")!.toISOString()).toBe("2027-05-02T23:00:00.000Z");
    expect(zonedTime("2027-01-15", "19:00", "America/New_York")!.toISOString()).toBe("2027-01-16T00:00:00.000Z");
    expect(zonedTime("2027-05-02", "19:00", "America/Los_Angeles")!.toISOString()).toBe("2027-05-03T02:00:00.000Z");
    expect(zonedTime("bad", "19:00", "America/New_York")).toBeNull();
  });

  it("moves dates across months", () => {
    expect(shiftDate("2027-03-01", -1)).toBe("2027-02-28");
    expect(shiftDate("2027-12-31", 1)).toBe("2028-01-01");
  });

  it("suggests a doors reminder three hours before doors", () => {
    const [first, second] = timingSuggestions("doors", event(), new Date("2027-05-01T12:00:00Z"));
    expect(first!.label).toBe("Noon on show day");
    expect(first!.at.toISOString()).toBe("2027-05-02T16:00:00.000Z");
    expect(second!.label).toBe("3 hours before doors");
    expect(second!.at.toISOString()).toBe("2027-05-02T20:00:00.000Z");
  });

  it("only offers times still ahead", () => {
    const late = timingSuggestions("doors", event(), new Date("2027-05-02T17:00:00Z"));
    expect(late.map((s) => s.label)).toEqual(["3 hours before doors"]);
    expect(timingSuggestions("doors", event(), new Date("2027-05-03T00:00:00Z"))).toEqual([]);
  });

  it("fits each template: day before for last chance, morning after for thank-yous", () => {
    const now = new Date("2027-04-20T12:00:00Z");
    expect(timingSuggestions("last-call", event(), now).map((s) => s.label)).toEqual(["Day before, noon", "Morning of the show"]);
    expect(timingSuggestions("thanks", event(), now)[0]!.at.toISOString()).toBe("2027-05-03T14:00:00.000Z");
    expect(timingSuggestions("", event(), now).length).toBe(3);
  });

  it("falls back to the show time and this device's clock when details are missing", () => {
    const now = new Date(2027, 3, 20, 12, 0);
    const [first] = timingSuggestions("doors", event({ doorsTime: undefined, timezone: undefined }), now);
    expect(first!.label).toBe("Noon on show day");
    expect(toLocalInput(first!.at)).toBe("2027-05-02T12:00");
    expect(timingSuggestions("doors", event({ date: "" }), now)).toEqual([]);
  });
});
