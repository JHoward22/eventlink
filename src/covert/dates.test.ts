import { describe, expect, it } from "vitest";
import {
  formatDateTime,
  formatDay,
  formatEventDate,
  formatEventTime,
  formatEventWhen,
  formatTime12,
} from "./dates";

describe("dates", () => {
  it("writes the month out with the day and year", () => {
    expect(formatEventDate("2026-12-12")).toBe("December 12, 2026");
    expect(formatEventDate("2027-01-05")).toBe("January 5, 2027");
    expect(formatEventDate("")).toBe("");
    expect(formatEventDate("Soon")).toBe("Soon");
  });

  it("shows times on a 12-hour clock", () => {
    expect(formatTime12("20:00")).toBe("8:00 PM");
    expect(formatTime12("00:30")).toBe("12:30 AM");
    expect(formatTime12("12:05")).toBe("12:05 PM");
    expect(formatTime12("late")).toBe("late");
  });

  it("puts an event's date and time together", () => {
    expect(formatEventWhen({ date: "2026-12-12", time: "21:00" })).toBe("December 12, 2026 · 9:00 PM");
    expect(formatEventWhen({ date: "2026-12-12", showTime: "22:00", time: "21:00" })).toBe("December 12, 2026 · 10:00 PM");
    expect(formatEventWhen({ date: "2026-12-12", doorsTime: "19:00" })).toBe("December 12, 2026 · Doors 7:00 PM");
    expect(formatEventWhen({ date: "2026-12-12" })).toBe("December 12, 2026");
    expect(formatEventWhen({})).toBe("Date to be announced");
  });

  it("formats an event time separately for compact cards", () => {
    expect(formatEventTime({ showTime: "20:00", time: "19:00" })).toBe("8:00 PM");
    expect(formatEventTime({ doorsTime: "18:30" })).toBe("Doors 6:30 PM");
    expect(formatEventTime({})).toBe("");
  });

  it("formats moments on this device's clock", () => {
    const at = new Date(2026, 11, 12, 20, 4);
    expect(formatDateTime(at)).toBe("December 12, 2026 · 8:04 PM");
    expect(formatDay(at)).toBe("December 12, 2026");
    expect(formatDateTime("")).toBe("");
  });
});
