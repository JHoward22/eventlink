import { describe, expect, test } from "vitest";
import { MockTicketingService } from "./MockTicketingService";

async function freshDoor() {
  const service = new MockTicketingService();
  const seed = await service.resetDemo();
  const event = seed.events.find((candidate) => !candidate.isPast)!;
  const guests = await service.listExternalTickets(event.id);
  return { service, seed, event, guests };
}

const scan = (service: MockTicketingService, eventId: string, fields: Record<string, unknown>) =>
  service.scan({ eventId, deviceId: "mock-door-01", offline: false, ...fields });

describe("One door for EventLink, Eventbrite and Posh (demo)", () => {
  test("the demo has Eventbrite and Posh guests imported for the next event", async () => {
    const { guests } = await freshDoor();
    expect(guests.some((g) => g.platform === "eventbrite" && g.barcode)).toBe(true);
    expect(guests.some((g) => g.platform === "posh" && g.admissions > 1)).toBe(true);
    // The other platform's attendee id stays internal.
    expect(guests.every((g) => !("attendeeRef" in g))).toBe(true);
  });

  test("an Eventbrite barcode lets one person in, then it's a duplicate, with the badge and order", async () => {
    const { service, event, guests } = await freshDoor();
    const guest = guests.find((g) => g.platform === "eventbrite" && g.status === "valid")!;
    const first = await scan(service, event.id, { codeOrPayload: guest.barcode });
    expect(first.outcome.status).toBe("success");
    expect(first.outcome.platform).toBe("eventbrite");
    expect(first.outcome.externalOrderRef).toBe(guest.orderRef);
    expect(first.outcome.holderName).toBe(guest.holderName);
    // A QR that wraps the barcode matches the same ticket.
    const again = await scan(service, event.id, { codeOrPayload: `EB:${guest.barcode}:x` });
    expect(again.outcome.title).toBe("Already checked in");
    expect(again.outcome.platform).toBe("eventbrite");
  });

  test("a refunded Eventbrite ticket is refused", async () => {
    const { service, event, guests } = await freshDoor();
    const refunded = guests.find((g) => g.status === "refunded")!;
    const out = await scan(service, event.id, { codeOrPayload: refunded.barcode });
    expect(out.outcome.status).toBe("error");
    expect(out.outcome.title).toBe("Not valid");
  });

  test("a Posh order of 3 lets 3 people in by name, shows how many are in, then refuses the 4th", async () => {
    const { service, event, guests } = await freshDoor();
    const order = guests.find((g) => g.platform === "posh" && g.admissions === 3)!;
    const subtitles: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const out = await scan(service, event.id, { externalTicketId: order.id });
      expect(out.outcome.status).toBe("success");
      subtitles.push(out.outcome.subtitle);
    }
    expect(subtitles[1]).toContain("2 of 3 admitted");
    const fourth = await scan(service, event.id, { externalTicketId: order.id });
    expect(fourth.outcome.title).toBe("Already checked in");
    expect(fourth.outcome.subtitle).toContain("All 3");

    // Undo frees one admission.
    await service.reverseExternalCheckIn(event.id, order.id);
    const list = await service.listExternalTickets(event.id);
    expect(list.find((g) => g.id === order.id)!.admitted).toBe(2);
  });

  test("a code on no list is kept as evidence and tells staff to search", async () => {
    const { service, event } = await freshDoor();
    const out = await scan(service, event.id, { codeOrPayload: "https://posh.vip/t/zzz" });
    expect(out.outcome.unknownCode).toBe(true);
    expect(out.outcome.title).toBe("Not on any list");
    const log = await service.getScanLog(event.id);
    expect(log[0]).toMatchObject({
      platform: "unknown",
      result: "invalid",
      code: "https://posh.vip/t/zzz",
    });
  });

  test("a guest from another event is the wrong event", async () => {
    const { service, seed, guests } = await freshDoor();
    const guest = guests.find((g) => g.platform === "eventbrite" && g.status === "valid")!;
    const other = seed.events.find((e) => e.id !== guest.eventId)!;
    const out = await scan(service, other.id, { codeOrPayload: guest.barcode });
    expect(out.outcome.title).toBe("Wrong event");
  });

  test("importing a Posh list again updates it and never duplicates anyone", async () => {
    const { service, event } = await freshDoor();
    const row = {
      platform: "posh",
      externalEventRef: "posh.csv",
      externalOrderRef: "P-900",
      externalAttendeeRef: "P-900",
      barcode: null,
      holderName: "New Guest",
      email: "new@example.com",
      phone: "",
      ticketType: "",
      admissions: 2,
      status: "valid",
    } as const;
    expect(await service.importExternalTickets(event.id, "posh", [row], "posh.csv")).toEqual({
      added: 1,
      updated: 0,
      unchanged: 0,
    });
    expect(await service.importExternalTickets(event.id, "posh", [row], "posh.csv")).toEqual({
      added: 0,
      updated: 0,
      unchanged: 1,
    });
    expect(
      await service.importExternalTickets(
        event.id,
        "posh",
        [{ ...row, admissions: 4 }],
        "posh.csv",
      ),
    ).toEqual({ added: 0, updated: 1, unchanged: 0 });
    const list = await service.listExternalTickets(event.id);
    expect(list.filter((g) => g.orderRef === "P-900")).toHaveLength(1);
    expect(list.find((g) => g.orderRef === "P-900")!.admissions).toBe(4);
  });

  test("an EventLink ticket can be checked in by name and its evidence lists the scan", async () => {
    const { service, seed, event } = await freshDoor();
    const ticket = seed.tickets.find(
      (t) => t.eventId === event.id && !t.checkedIn && t.status === "valid",
    )!;
    const out = await scan(service, event.id, { ticketId: ticket.id });
    expect(out.outcome.status).toBe("success");
    expect(out.outcome.platform).toBe("eventlink");
    const evidence = await service.getOrderEvidence({ ticketId: ticket.id });
    expect(evidence.platform).toBe("eventlink");
    expect(evidence.scans).toHaveLength(1);
    expect(evidence.scans[0]).toMatchObject({ result: "accepted", method: "manual" });
  });

  test("the past event's scan log shows every platform, filterable, with staff and device", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const past = seed.events.find((e) => e.isPast)!;
    const log = await service.getScanLog(past.id);
    expect(new Set(log.map((entry) => entry.platform))).toEqual(
      new Set(["eventlink", "eventbrite", "posh", "unknown"]),
    );
    expect(log.every((entry) => entry.staff && entry.device)).toBe(true);
    const posh = await service.getScanLog(past.id, { platform: "posh" });
    expect(posh.length).toBe(3);
    expect(posh.every((entry) => entry.method === "manual")).toBe(true);
  });
});
