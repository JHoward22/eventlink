// @ts-nocheck -- ported prototype code; strict types pending
import { describe, expect, test } from "vitest";
import { isPastEventDate } from "./eventLifecycle";

describe("isPastEventDate", () => {
  const now = new Date("2026-12-06T15:00:00.000Z");

  test("classifies an earlier canonical date as past", () => {
    expect(isPastEventDate("2026-12-05", "America/New_York", now)).toBe(true);
  });

  test("keeps an event current for its entire local calendar date", () => {
    expect(isPastEventDate("2026-12-06", "America/New_York", now)).toBe(false);
  });

  test("uses the event timezone at date boundaries", () => {
    const boundary = new Date("2026-12-06T01:00:00.000Z");
    expect(isPastEventDate("2026-12-05", "America/New_York", boundary)).toBe(false);
    expect(isPastEventDate("2026-12-05", "Europe/London", boundary)).toBe(true);
  });

  test("fails open for missing or malformed dates", () => {
    expect(isPastEventDate(null, "America/New_York", now)).toBe(false);
    expect(isPastEventDate("TBD", "America/New_York", now)).toBe(false);
  });
});
