import { describe, expect, it } from "vitest";
import {
  inboundKeyword,
  isBlastTrigger,
  OPT_OUT_LINE,
  smsSegments,
  withOptOut,
} from "../../supabase/functions/_shared/smsSegments";

describe("SMS segments (how Twilio bills)", () => {
  it("GSM-7: 160 fit in one, then 153 per segment", () => {
    expect(smsSegments("a".repeat(160))).toEqual({ encoding: "GSM-7", units: 160, segments: 1 });
    expect(smsSegments("a".repeat(161)).segments).toBe(2);
    expect(smsSegments("a".repeat(306)).segments).toBe(2);
    expect(smsSegments("a".repeat(307)).segments).toBe(3);
  });

  it("GSM-7 extension characters take two", () => {
    expect(smsSegments("€").units).toBe(2);
    expect(smsSegments("{[x]}").units).toBe(9);
    // 159 letters + one € = 161 units: two segments.
    expect(smsSegments(`${"a".repeat(159)}€`)).toEqual({
      encoding: "GSM-7",
      units: 161,
      segments: 2,
    });
  });

  it("accented letters in the GSM alphabet stay GSM-7", () => {
    expect(smsSegments("Café à Zürich, ¿qué?").encoding).toBe("GSM-7");
  });

  it("UCS-2: anything else, 70 in one, then 67 per segment", () => {
    expect(smsSegments("ç".repeat(70))).toEqual({ encoding: "UCS-2", units: 70, segments: 1 });
    expect(smsSegments("ç".repeat(71)).segments).toBe(2);
    expect(smsSegments("ç".repeat(134)).segments).toBe(2);
    expect(smsSegments("ç".repeat(135)).segments).toBe(3);
  });

  it("an emoji switches the whole text to UCS-2 and counts as two", () => {
    expect(smsSegments("Doors at 8 🎉")).toEqual({ encoding: "UCS-2", units: 13, segments: 1 });
    // 69 letters + an emoji = 71 units: two segments.
    expect(smsSegments(`${"a".repeat(69)}🎉`).segments).toBe(2);
  });

  it("an empty text is nothing to send", () => {
    expect(smsSegments("").segments).toBe(0);
  });
});

describe("opt-out line", () => {
  it("adds the STOP line once", () => {
    expect(withOptOut("Tickets on sale now!")).toBe(`Tickets on sale now!\n${OPT_OUT_LINE}`);
    expect(withOptOut(withOptOut("Hi"))).toBe(`Hi\n${OPT_OUT_LINE}`);
    expect(withOptOut("Text STOP to quit")).toBe("Text STOP to quit");
    expect(withOptOut("   ")).toBe(OPT_OUT_LINE);
  });

  it("counts toward the segments", () => {
    const text = "a".repeat(150);
    expect(smsSegments(text).segments).toBe(1);
    expect(smsSegments(withOptOut(text)).segments).toBe(2);
  });
});

describe("which texts count toward the monthly texts", () => {
  it("marketing automations count; service messages don't", () => {
    for (const trigger of ["event_published", "inventory_threshold", "after_event"]) {
      expect(isBlastTrigger(trigger)).toBe(true);
    }
    for (const trigger of [
      "order_confirmed",
      "refund_updated",
      "before_doors",
      "event_changed",
      "event_rescheduled",
      "event_cancelled",
    ]) {
      expect(isBlastTrigger(trigger)).toBe(false);
    }
  });
});

describe("STOP and START replies", () => {
  it("recognises the carrier keywords", () => {
    for (const word of [
      "STOP",
      "stop",
      " Stop. ",
      "UNSUBSCRIBE",
      "cancel",
      "END",
      "QUIT",
      "STOPALL",
    ]) {
      expect(inboundKeyword(word)).toBe("stop");
    }
    for (const word of ["START", "unstop", "Yes"]) expect(inboundKeyword(word)).toBe("start");
    expect(inboundKeyword("stop texting me about the after party")).toBeNull();
    expect(inboundKeyword("anything", "STOP")).toBe("stop");
  });
});
