import { describe, expect, it } from "vitest";
import type { FanRow } from "./types";
import {
  fanExportTable,
  fanMatches,
  filterLabel,
  isEmailable,
  isTextable,
  normalizePhone,
} from "./fanFilter";
import { MockTicketingService } from "./services/MockTicketingService";

const row = (patch: Partial<FanRow> = {}): FanRow => ({
  id: "f1",
  name: "Fay Fan",
  city: "Buffalo",
  stage: "ticket_buyer",
  tags: [],
  notes: "",
  version: 0,
  email: "fay@example.com",
  phone: "+17165550101",
  emailState: "opted_in",
  smsState: "opted_in",
  eventsCount: 3,
  tickets: 4,
  eventLinkSpentMinor: 4500,
  otherSpentMinor: 6000,
  attendedCount: 2,
  noShowCount: 1,
  platforms: ["eventlink", "posh"],
  firstSource: "eventlink",
  createdAt: "2026-01-01T00:00:00Z",
  ...patch,
});

describe("fan rules (same as the database)", () => {
  it("writes phones one way", () => {
    expect(normalizePhone("(716) 555-0101")).toBe("+17165550101");
    expect(normalizePhone("1-716-555-0101")).toBe("+17165550101");
    expect(normalizePhone("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone("555-0101")).toBeNull();
  });

  it("emails anyone who hasn't said no; texts only people who opted in", () => {
    expect(isEmailable(row({ emailState: "not_asked" }))).toBe(true);
    expect(isEmailable(row({ emailState: "unsubscribed" }))).toBe(false);
    expect(isEmailable(row({ emailState: "declined" }))).toBe(false);
    expect(isTextable(row({ smsState: "not_asked" }))).toBe(false);
    expect(isTextable(row({ smsState: "stopped" }))).toBe(false);
    expect(isTextable(row())).toBe(true);
  });

  it("filters like the server", () => {
    expect(fanMatches(row(), { min_events: 3 })).toBe(true);
    expect(fanMatches(row(), { min_events: 4 })).toBe(false);
    expect(fanMatches(row(), { no_show: true })).toBe(true);
    expect(fanMatches(row(), { min_spent_minor: 10500 })).toBe(true);
    expect(fanMatches(row(), { min_spent_minor: 10501 })).toBe(false);
    expect(fanMatches(row(), { platforms: ["eventbrite"] })).toBe(false);
    expect(fanMatches(row(), { platforms: ["posh"] })).toBe(true);
    expect(fanMatches(row(), { search: "716 555" })).toBe(true);
    expect(fanMatches(row(), { tags_any: ["VIP"] })).toBe(false);
    expect(fanMatches(row({ tags: ["vip"] }), { tags_any: ["VIP"] })).toBe(true);
  });

  it("names segments in plain words", () => {
    expect(filterLabel({})).toBe("Everyone");
    expect(filterLabel({ min_events: 3, no_show: true, min_spent_minor: 5000 })).toBe(
      "3+ events · No-shows · Spent $50+",
    );
    expect(filterLabel({ platforms: ["eventbrite", "posh"] })).toBe("Eventbrite or Posh");
  });

  it("exports every column, spend in dollars", () => {
    const [header, first] = fanExportTable([row({ firstLinkName: "Instagram" })]);
    expect(header).toContain("Total spent");
    expect(first).toEqual([
      "Fay Fan",
      "fay@example.com",
      "+17165550101",
      "Buffalo",
      "EventLink, Posh",
      "EventLink",
      "Instagram",
      3,
      4,
      2,
      1,
      45,
      60,
      105,
      "",
      "Opted in",
      "Opted in",
      "Ticket buyer",
      "",
    ]);
  });
});

describe("demo fan list", () => {
  it("joins an EventLink buyer and their Posh order (same email) into one person", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const crossBuyer = seed.customers[5]!;
    const { rows } = await service.queryFans({ search: crossBuyer.email });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.platforms).toContain("posh");
    expect(rows[0]!.otherSpentMinor).toBeGreaterThanOrEqual(6000);
  });

  it("joins a phone-only Eventbrite guest by the phone, however it was typed", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const fan = (await service.getFanProfile(seed.customers[8]!.id))!;
    expect(fan.platforms).toContain("eventbrite");
    expect(fan.imported.some((x) => x.platform === "eventbrite" && x.amountMinor === 3500)).toBe(
      true,
    );
  });

  it("imported-only guests are fans too, emailable but not textable", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const { rows } = await service.queryFans({ search: "Tasha Greene" });
    expect(rows[0]).toMatchObject({
      emailState: "not_asked",
      smsState: "not_asked",
      platforms: ["posh"],
    });
    expect((await service.queryFans({ textable: true, search: "Tasha Greene" })).total).toBe(0);
  });

  it("segments: no-shows, spend, platform, unsubscribed", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const all = (await service.queryFans({}, { limit: 1000 })).rows;
    expect((await service.queryFans({ no_show: true })).total).toBe(
      all.filter((r) => r.noShowCount > 0).length,
    );
    expect((await service.queryFans({ platforms: ["eventbrite"] })).total).toBeGreaterThan(0);
    expect((await service.queryFans({ unsubscribed: true })).total).toBeGreaterThanOrEqual(1);
    const big = await service.queryFans({ min_spent_minor: 10000 });
    expect(big.rows.every((r) => r.eventLinkSpentMinor + r.otherSpentMinor >= 10000)).toBe(true);
    expect((await service.exportFans({})).length).toBe(all.length);
  });

  it("staff can't opt anyone into texts; turning email off sticks", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const id = seed.customers[1]!.id;
    await expect(service.setFanConsent(id, "sms", "granted")).rejects.toThrow(/opt in to texts/);
    const after = await service.setFanConsent(id, "email", "revoked");
    expect(after.emailState).toBe("turned_off");
    expect(
      (await service.queryFans({ search: seed.customers[1]!.email })).rows[0]!.emailState,
    ).toBe("turned_off");
  });

  it("suggests the duplicate and merges it, orders and all", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const twin = seed.customers[6]!;
    const profile = await service.getFanProfile(twin.id);
    const suggestion = profile.suggestions.find((s) => s.fanId === "fan-demo-duplicate");
    expect(suggestion?.reason).toBe("same_phone");
    const merged = await service.mergeFans(twin.id, "fan-demo-duplicate");
    expect(merged.suggestions.some((s) => s.fanId === "fan-demo-duplicate")).toBe(false);
    await expect(service.getFanProfile("fan-demo-duplicate")).rejects.toThrow(/not found/i);
  });

  it("saved segments: unique names, listed, deleted", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const saved = await service.saveSegment("Big spenders", { min_spent_minor: 10000 });
    await expect(service.saveSegment("big spenders", {})).rejects.toThrow(/already exists/);
    expect((await service.listSegments()).map((s) => s.name)).toEqual(["Big spenders"]);
    await service.deleteSegment(saved.id);
    expect(await service.listSegments()).toEqual([]);
  });

  it("tags and notes save, and a stale edit is refused", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const fan = await service.getFanProfile(seed.customers[2]!.id);
    const saved = await service.saveFanDetails({
      id: fan.id,
      version: fan.version,
      stage: "vip",
      tags: ["Front row"],
      notes: "Birthday in May",
      tableNumber: "T4",
    });
    expect(saved).toMatchObject({
      stage: "vip",
      tags: ["Front row"],
      notes: "Birthday in May",
      tableNumber: "T4",
    });
    await expect(
      service.saveFanDetails({
        id: fan.id,
        version: fan.version,
        stage: "lead",
        tags: [],
        notes: "",
      }),
    ).rejects.toThrow(/changed elsewhere/);
  });
});
