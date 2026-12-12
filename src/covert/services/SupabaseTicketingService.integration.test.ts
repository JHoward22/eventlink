// @ts-nocheck -- ported prototype code; strict types pending
import { beforeAll, describe, expect, test } from "vitest";
import { SupabaseTicketingService } from "./SupabaseTicketingService";

const enabled = process.env.TICKETING_INTEGRATION_TEST === "1";
const eventId = process.env.TICKETING_TEST_EVENT_ID || "";
const productId = process.env.TICKETING_TEST_FREE_PRODUCT_ID || "";

describe.skipIf(!enabled)("SupabaseTicketingService contract", () => {
  beforeAll(() => {
    if (!eventId || !productId)
      throw new Error("Set the unpublished canary event and free product test IDs.");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { location: { pathname: "/app" } },
    });
  });

  test("uses the same snapshot and mutation contract as the mock adapter", async () => {
    const service = SupabaseTicketingService.create();
    const initial = await service.bootstrap();
    expect(initial.version).toBe(2);
    expect(Array.isArray(initial.events)).toBe(true);
    expect(Array.isArray(initial.orders)).toBe(true);
    expect(Array.isArray(initial.operationalStatus)).toBe(true);

    const checkout = await service.checkout({
      eventId,
      tierId: productId,
      quantity: 1,
      customerInfo: {
        name: "Supabase Contract Fan",
        email: `ticket-contract+${crypto.randomUUID()}@example.test`,
        phone: "+15555550199",
      },
      marketingConsent: { email: false, sms: false },
      demoPaymentResult: "success",
      buyerTermsVersion: "2026-12-placeholder-v1",
    });
    expect(checkout.order.status).toBe("confirmed");
    expect(checkout.order.paymentStatus).toBe("free");
    expect(checkout.tickets).toHaveLength(1);
    expect(checkout.tickets[0]?.orderId).toBe(checkout.order.id);
  });
});
