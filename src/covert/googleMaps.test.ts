import { describe, expect, it } from "vitest";
import { googleMapsEmbedUrl } from "./googleMaps";

describe("Google Maps embed URL", () => {
  it("uses the supported iframe Embed API", () => {
    expect(googleMapsEmbedUrl("Test Hall, Atlanta", "public-key")).toBe(
      "https://www.google.com/maps/embed/v1/place?key=public-key&q=Test+Hall%2C+Atlanta&zoom=15&maptype=roadmap",
    );
  });

  it("does not render a broken Google error frame without a key or location", () => {
    expect(googleMapsEmbedUrl("Test Hall", "")).toBeNull();
    expect(googleMapsEmbedUrl("", "public-key")).toBeNull();
  });
});
