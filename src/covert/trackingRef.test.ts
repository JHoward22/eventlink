import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureTrackingRef, trackingLinkUrl, trackingRefFor } from "./trackingRef";

beforeEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe("tracking links on the fan side", () => {
  it("remembers ?ref= for the event the link points at", () => {
    expect(captureTrackingRef({ pathname: "/events/spring-clash", search: "?ref=Instagram-Bio&utm_source=ig" })).toBe("instagram-bio");
    expect(trackingRefFor({ id: "EV-1", publicSlug: "spring-clash" })).toBe("instagram-bio");
    expect(trackingRefFor({ id: "EV-2", publicSlug: "other-show" })).toBeUndefined();
  });

  it("works with the event id in the address too", () => {
    captureTrackingRef({ pathname: "/events/EV-1", search: "?ref=flyer-qr" });
    expect(trackingRefFor({ id: "EV-1", publicSlug: "spring-clash" })).toBe("flyer-qr");
  });

  it("ignores pages that aren't event pages and codes that aren't valid", () => {
    expect(captureTrackingRef({ pathname: "/tickets", search: "?ref=abc" })).toBeNull();
    expect(captureTrackingRef({ pathname: "/events/show", search: "?ref=<script>" })).toBeNull();
    expect(captureTrackingRef({ pathname: "/events/show", search: "" })).toBeNull();
    expect(trackingRefFor({ id: "show" })).toBeUndefined();
  });

  it("forgets the link after 7 days", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    captureTrackingRef({ pathname: "/events/show", search: "?ref=promo-mike" });
    vi.setSystemTime(new Date("2027-01-07T23:00:00Z"));
    expect(trackingRefFor({ id: "x", publicSlug: "show" })).toBe("promo-mike");
    vi.setSystemTime(new Date("2027-01-08T01:00:00Z"));
    expect(trackingRefFor({ id: "x", publicSlug: "show" })).toBeUndefined();
  });

  it("builds the link address from the public page", () => {
    expect(trackingLinkUrl("https://tix.example/", { id: "EV-1", publicSlug: "spring clash" }, "mike")).toBe(
      "https://tix.example/events/spring%20clash?ref=mike",
    );
  });
});
