import { describe, expect, it } from "vitest";
import { eventTabFromSwipe } from "./PromoterViews";

describe("event profile swipe navigation", () => {
  it("moves left and right through the primary tabs", () => {
    expect(eventTabFromSwipe("overview", -90, 4)).toBe("analytics");
    expect(eventTabFromSwipe("orders", 90, 3)).toBe("analytics");
  });

  it("stops at the ends and ignores short or mostly vertical gestures", () => {
    expect(eventTabFromSwipe("overview", 90, 0)).toBeNull();
    expect(eventTabFromSwipe("marketing", -90, 0)).toBeNull();
    expect(eventTabFromSwipe("analytics", -40, 0)).toBeNull();
    expect(eventTabFromSwipe("analytics", -70, 90)).toBeNull();
  });
});
