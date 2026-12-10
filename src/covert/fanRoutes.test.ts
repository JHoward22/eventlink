import { describe, expect, it } from "vitest";
import { eventLinkFromPath, isFanRoute, isValidOrgSlug, isWalletPath, RESERVED_SLUGS, storefrontSlug } from "./fanRoutes";

describe("fan addresses", () => {
  it("a promoter's page is /<promoter>", () => {
    expect(storefrontSlug("/alpha-events")).toBe("alpha-events");
    expect(storefrontSlug("/alpha-events/")).toBe("alpha-events");
    expect(storefrontSlug("/Alpha-Events")).toBe("alpha-events");
  });

  it("app routes and reserved words are never promoter pages", () => {
    for (const path of ["/", "/app", "/scan", "/tickets", "/passes", "/events", "/start", "/signin", "/ab"]) {
      expect(storefrontSlug(path)).toBeNull();
    }
    expect(storefrontSlug("/alpha/events")).toBeNull();
    expect(storefrontSlug("/bad_slug")).toBeNull();
  });

  it("event links and the wallet", () => {
    expect(eventLinkFromPath("/events/big-night")).toBe("big-night");
    expect(eventLinkFromPath("/alpha")).toBeNull();
    expect(isWalletPath("/tickets")).toBe(true);
    expect(isWalletPath("/passes/abc")).toBe(true);
  });

  it("fan pages vs staff pages", () => {
    for (const path of ["/", "/tickets", "/events/x", "/passes", "/alpha-events"]) expect(isFanRoute(path)).toBe(true);
    for (const path of ["/app", "/app/events", "/scan", "/start"]) expect(isFanRoute(path)).toBe(false);
  });

  it("slug rules match the database (3-48 chars, lowercase, dashes, not reserved)", () => {
    expect(isValidOrgSlug("abc")).toBe(true);
    expect(isValidOrgSlug("ab")).toBe(false);
    expect(isValidOrgSlug("a".repeat(49))).toBe(false);
    expect(isValidOrgSlug("-abc")).toBe(false);
    for (const word of RESERVED_SLUGS) expect(isValidOrgSlug(word)).toBe(false);
  });
});
