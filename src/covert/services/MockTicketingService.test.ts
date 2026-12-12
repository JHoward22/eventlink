// @ts-nocheck -- ported prototype code; strict types pending
import { describe, expect, test } from "vitest";
import { MockTicketingService } from "./MockTicketingService";

function checkoutFor(eventId: string, tierId: string, overrides: Record<string, unknown> = {}) {
  return {
    eventId,
    tierId,
    quantity: 2,
    customerInfo: { name: "Contract Test Fan", email: "contract@example.com", phone: "7165550199" },
    marketingConsent: { email: true, sms: false },
    demoPaymentResult: "success" as const,
    buyerTermsVersion: "2026-12-placeholder-v1",
    ...overrides,
  };
}

describe("MockTicketingService contract", () => {
  test("issues one credential per admission and preserves consent", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const event = seed.events.find(
      (candidate) =>
        candidate.status === "Live" &&
        candidate.tiers.some((tier) => tier.quantity - tier.sold >= 2),
    );
    expect(event).toBeDefined();
    const tier = event!.tiers.find((candidate) => candidate.quantity - candidate.sold >= 2)!;

    const result = await service.checkout(checkoutFor(event!.id, tier.id));
    expect(result.tickets).toHaveLength(2);
    expect(new Set(result.tickets.map((ticket) => ticket.code)).size).toBe(2);
    expect(result.tickets.every((ticket) => ticket.quantity === 1)).toBe(true);
    expect(result.tickets.every((ticket) => ticket.orderId === result.order.id)).toBe(true);
    expect(
      result.snapshot.customers.find((fan) => fan.email === "contract@example.com")?.emailOptIn,
    ).toBe(true);
    expect(
      result.snapshot.customers.find((fan) => fan.email === "contract@example.com")?.smsOptIn,
    ).toBe(false);
  });

  test("simulates failed payment without changing inventory", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const event = seed.events.find((candidate) => candidate.status === "Live")!;
    const tier = event.tiers[0];
    const before = tier.sold;

    await expect(
      service.checkout(
        checkoutFor(event.id, tier.id, { quantity: 1, demoPaymentResult: "failed" }),
      ),
    ).rejects.toThrow("Demo payment failed");
    const after = await service.bootstrap();
    expect(
      after.events
        .find((candidate) => candidate.id === event.id)
        ?.tiers.find((candidate) => candidate.id === tier.id)?.sold,
    ).toBe(before);
  });

  test("rejects wrong-event and duplicate scans while supporting offline status and reversal", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const ticket = seed.tickets.find((candidate) => !candidate.checkedIn)!;
    const otherEvent = seed.events.find((candidate) => candidate.id !== ticket.eventId)!;

    const wrong = await service.scan({
      eventId: otherEvent.id,
      codeOrPayload: ticket.qrPayload,
      deviceId: "device-b",
      offline: false,
    });
    expect(wrong.outcome.title).toBe("Wrong event");

    const first = await service.scan({
      eventId: ticket.eventId,
      codeOrPayload: ticket.qrPayload,
      deviceId: "device-a",
      offline: true,
    });
    expect(first.outcome.status).toBe("success");
    expect(first.outcome.provisional).toBe(true);
    expect(first.outcome.ticket?.syncStatus).toBe("offline-pending");

    const duplicate = await service.scan({
      eventId: ticket.eventId,
      codeOrPayload: ticket.qrPayload,
      deviceId: "device-b",
      offline: false,
    });
    expect(duplicate.outcome.title).toBe("Already scanned");

    const reversed = await service.reverseCheckIn(ticket.id);
    expect(reversed.tickets.find((candidate) => candidate.id === ticket.id)?.checkedIn).toBe(false);
    expect(reversed.auditEvents.some((event) => event.action === "ticket.check_in_reversed")).toBe(
      true,
    );
  });

  test("exposes cancellation and live-refresh methods through the shared adapter contract", async () => {
    const service = new MockTicketingService();
    const seed = await service.resetDemo();
    const order = seed.orders[0]!;
    const requested = await service.requestCancellation({
      orderId: order.id,
      reason: "Cannot attend",
    });
    expect(requested.requestId).toMatch(/^cancel-/);
    expect(requested.snapshot.auditEvents[0]?.action).toBe("cancellation.requested");
    const resolved = await service.resolveCancellation({
      requestId: requested.requestId,
      approve: false,
    });
    expect(resolved.auditEvents[0]?.action).toBe("cancellation.declined");
    expect((await service.refreshEventData()).events.length).toBeGreaterThan(0);
    expect(typeof service.subscribeEventSignals([], () => undefined)).toBe("function");
  });

  test("invites a team member by email (no password) as pending until they accept", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const team = await service.addTeamMember({
      displayName: "Kai Door",
      email: "kai@example.com",
      level: "door",
      eventIds: [],
    });
    const kai = team.find((member) => member.name === "Kai Door");
    expect(kai).toMatchObject({ pending: true, level: "door", orgRole: "crew" });
    await expect(
      service.addTeamMember({
        displayName: "Kai Door",
        email: "kai@example.com",
        level: "door",
        eventIds: [],
      }),
    ).rejects.toThrow(/open invitation/);
    await expect(
      service.addTeamMember({
        displayName: "Nobody",
        email: "not-an-email",
        level: "door",
        eventIds: [],
      }),
    ).rejects.toThrow(/valid email/);
  });

  test("platform money settings round-trip and Finances follows them", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    const before = await service.getPlatformOverview({});
    expect(before.settings).toMatchObject({
      bps: 1000,
      fixed: 0.99,
      shareBps: 6000,
      stripeBps: 290,
      stripeFixed: 0.3,
    });
    const saved = await service.updatePlatformFees({
      ...before.settings,
      shareBps: 5000,
      instantMin: 0.75,
      instantPassThrough: false,
    });
    expect(saved.settings).toMatchObject({
      shareBps: 5000,
      instantMin: 0.75,
      instantPassThrough: false,
    });
    const finance = await service.getFinanceOverview();
    expect(finance.fee).toMatchObject({
      shareBps: 5000,
      instantMinMinor: 75,
      instantPassThrough: false,
    });
    await expect(
      service.updatePlatformFees({ ...saved.settings, shareBps: 10001 }),
    ).rejects.toThrow(/share/);
  });

  test("texts this month follow the platform allowance and a per-organization one", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    expect(await service.getSmsUsage()).toMatchObject({
      used: 1240,
      included: 4000,
      remaining: 2760,
      capped: true,
      overCap: false,
    });
    const overview = await service.setOrganizationSmsCap("demo-org", 1000);
    expect(overview.organizations[0]).toMatchObject({
      smsCapOverride: 1000,
      smsUsedThisMonth: 1240,
    });
    expect(await service.getSmsUsage()).toMatchObject({
      included: 1000,
      remaining: 0,
      overCap: true,
    });
    await service.setOrganizationSmsCap("demo-org", null);
    expect((await service.getSmsUsage()).included).toBe(4000);
    await expect(service.buyTexts(100)).rejects.toThrow(/500/);
    await service.buyTexts(2500);
    expect(await service.getSmsUsage()).toMatchObject({
      credits: 2500,
      pricePerTextCenticents: 150,
    });
  });

  test("the demo owner has no invitations to answer", async () => {
    const service = new MockTicketingService();
    await service.resetDemo();
    expect(await service.listMyInvitations()).toEqual([]);
    await expect(service.acceptInvitation("org-x")).rejects.toThrow(/no longer open/);
    await expect(service.declineInvitation("org-x")).rejects.toThrow(/no longer open/);
  });
});
