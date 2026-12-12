import { describe, expect, it } from "vitest";
import {
  checkoutSessionParams,
  connectAccountParams,
  connectModeFrom,
  disputeEvidence,
  instantFeeDebitParams,
  instantPayoutFeeMinor,
  orderFailedRefundParams,
  refundParams,
  statementDescriptorSuffixFor,
  textPackCheckoutParams,
  type PreparedOrder,
} from "../../supabase/functions/_shared/stripeParams";
import { instantPayoutFeeMinor as appInstantFee } from "./fees";

const order: PreparedOrder = {
  holdId: "hold-1",
  organizationId: "org-1",
  organizationName: "Café @ Midtown!",
  eventId: "ev-1",
  eventName: "Summer Slam",
  currency: "USD",
  subtotalMinor: 3000,
  discountMinor: 0,
  feeMinor: 399,
  taxMinor: 240,
  totalMinor: 3639,
  applicationFeeMinor: 158,
  email: "fan@example.com",
  items: [{ name: "GA", quantity: 1, unitPriceMinor: 3000 }],
};
const urls = { successUrl: "https://app.test/ok", cancelUrl: "https://app.test/no" };

describe("checkout session on the promoter's account", () => {
  it("is a direct charge with EventLink's fee as the application fee", () => {
    const params = checkoutSessionParams(order, urls, 1_000_000);
    expect(params.payment_intent_data).toMatchObject({ application_fee_amount: 158 });
    expect(params.payment_intent_data.statement_descriptor_suffix).toBe("CAFE MIDTOW");
    expect(params.payment_intent_data).not.toHaveProperty("transfer_data");
    expect(params.payment_intent_data).not.toHaveProperty("on_behalf_of");
    expect(params).not.toHaveProperty("customer"); // saved cards come from Stripe Link
    expect(params.customer_email).toBe("fan@example.com");
    const amounts = params.line_items.map((line) => line.price_data.unit_amount);
    expect(amounts).toEqual([3000, 399, 240]);
    expect(amounts.reduce((a, b) => a + b, 0)).toBe(order.totalMinor);
    expect(params.metadata).toEqual({
      hold_id: "hold-1",
      organization_id: "org-1",
      event_id: "ev-1",
    });
    expect(params.expires_at).toBe(1_000_000 + 30 * 60 + 15);
  });

  it("leaves the application fee out when it's zero", () => {
    const params = checkoutSessionParams({ ...order, applicationFeeMinor: 0 }, urls, 0);
    expect(params.payment_intent_data).not.toHaveProperty("application_fee_amount");
  });

  it("refuses a fee that would reach the charge, or totals that don't add up", () => {
    expect(() => checkoutSessionParams({ ...order, applicationFeeMinor: 3639 }, urls, 0)).toThrow(
      /less than the charge/,
    );
    expect(() => checkoutSessionParams({ ...order, totalMinor: 3640 }, urls, 0)).toThrow(
      /doesn't add up/,
    );
  });

  it("puts a promo code into the tickets line", () => {
    const promo = {
      ...order,
      subtotalMinor: 10000,
      discountMinor: 2000,
      feeMinor: 998,
      taxMinor: 0,
      totalMinor: 8998,
      applicationFeeMinor: 424,
    };
    const params = checkoutSessionParams(promo, urls, 0);
    expect(params.line_items.map((line) => line.price_data.unit_amount)).toEqual([8000, 998]);
  });
});

describe("buying extra texts", () => {
  it("is a card payment to EventLink's own account, no application fee", () => {
    const params = textPackCheckoutParams(
      {
        purchaseId: "p1",
        organizationId: "org-1",
        segments: 5000,
        amountMinor: 7500,
        currency: "USD",
        email: "o@x.test",
      },
      urls,
      0,
    );
    expect(params.line_items).toEqual([
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: 7500,
          product_data: {
            name: "EventLink texts × 5,000",
            description: "Extra blast texts, used after your monthly texts. They don't expire.",
          },
        },
      },
    ]);
    expect(params.metadata).toEqual({
      kind: "sms_credits",
      purchase_id: "p1",
      organization_id: "org-1",
    });
    expect(params.payment_intent_data).not.toHaveProperty("application_fee_amount");
    expect(params.payment_intent_data).not.toHaveProperty("transfer_data");
    expect(params.customer_email).toBe("o@x.test");
  });

  it("refuses an amount below Stripe's smallest card payment", () => {
    expect(() =>
      textPackCheckoutParams(
        { purchaseId: "p1", organizationId: "o", segments: 10, amountMinor: 15, currency: "USD" },
        urls,
        0,
      ),
    ).toThrow(/smallest card payment/);
  });
});

describe("refunds", () => {
  it("a promoter refund keeps EventLink's fee", () => {
    expect(refundParams({ paymentIntent: "pi_1", amountMinor: 1500, refundId: "r1" })).toEqual({
      payment_intent: "pi_1",
      amount: 1500,
      refund_application_fee: false,
      metadata: { refund_id: "r1" },
    });
    expect(() => refundParams({ paymentIntent: "pi_1", amountMinor: 0, refundId: "r1" })).toThrow();
  });

  it("an order that couldn't be created refunds everything, fee included", () => {
    expect(orderFailedRefundParams({ paymentIntent: "pi_1", holdId: "h1" })).toMatchObject({
      payment_intent: "pi_1",
      refund_application_fee: true,
    });
  });
});

describe("connected accounts (STRIPE_CONNECT_MODE)", () => {
  it("defaults to Express with Stripe liable for losses", () => {
    expect(connectModeFrom(undefined)).toBe("express_stripe_liability");
    const params = connectAccountParams("express_stripe_liability", {
      organizationId: "org-1",
      email: "o@x.test",
      organizationName: "Alpha",
    });
    expect(params.controller).toEqual({
      fees: { payer: "account" },
      losses: { payments: "stripe" },
      requirement_collection: "stripe",
      stripe_dashboard: { type: "express" },
    });
    expect(params).not.toHaveProperty("type");
    expect(params.settings).toEqual({
      card_payments: { statement_descriptor_prefix: "EVENTLINK" },
      payments: { statement_descriptor: "EVENTLINK" },
      payouts: { schedule: { interval: "manual" } },
    });
    expect(params.capabilities).toEqual({
      card_payments: { requested: true },
      transfers: { requested: true },
    });
    expect(params.metadata).toEqual({ organization_id: "org-1" });
  });

  it("standard uses the full Stripe dashboard and leaves payouts to the promoter", () => {
    expect(connectModeFrom("standard")).toBe("standard");
    const params = connectAccountParams("standard", { organizationId: "org-1" });
    expect(params.controller.stripe_dashboard).toEqual({ type: "full" });
    expect(params.settings).toEqual({
      card_payments: { statement_descriptor_prefix: "EVENTLINK" },
      payments: { statement_descriptor: "EVENTLINK" },
    });
  });

  it("rejects an unknown mode instead of guessing", () => {
    expect(() => connectModeFrom("custom")).toThrow(/STRIPE_CONNECT_MODE/);
  });
});

describe("statement descriptor suffix", () => {
  it("normalizes to Stripe's eleven-character Latin suffix", () => {
    expect(statementDescriptorSuffixFor("  Café & Sons, LLC ")).toBe("CAFE SONS L");
    expect(statementDescriptorSuffixFor("12345")).toBe("TICKETS");
    expect(statementDescriptorSuffixFor("東京")).toBe("TICKETS");
  });
});

describe("instant payout cost", () => {
  it("is the same in the edge functions and the app", () => {
    const settings = { instantBps: 100, instantMinMinor: 50 };
    for (const amount of [0, 1, 2000, 5000, 10000, 12345, 999999]) {
      expect(instantPayoutFeeMinor(settings, amount)).toBe(appInstantFee(settings, amount));
    }
  });

  it("is recovered at cost from the promoter's balance", () => {
    expect(
      instantFeeDebitParams({
        account: "acct_1",
        amountMinor: 100,
        currency: "USD",
        payoutId: "po_1",
      }),
    ).toEqual({
      amount: 100,
      currency: "usd",
      source: "acct_1",
      description: "Stripe's instant payout fee (passed on at cost)",
      metadata: { payout_id: "po_1", reason: "instant_payout_fee" },
    });
  });
});

describe("dispute evidence draft", () => {
  it("uses Stripe's evidence fields and includes the scan log", () => {
    const evidence = disputeEvidence({
      orderId: "o-1",
      purchasedAt: "2027-03-01T18:00:00Z",
      customerName: "Fay Fan",
      customerEmail: "fay@example.com",
      eventName: "Summer Slam",
      eventDate: "2027-03-02",
      venue: "The Hall",
      tickets: [{ admissionNumber: 1, tierName: "GA", status: "valid" }],
      scans: [
        {
          occurredAt: "2027-03-02T20:01:00Z",
          admissionNumber: 1,
          result: "accepted",
          device: "Door 1",
          staff: "Dre",
        },
      ],
      refundPolicy: "No refunds within 24 hours of the event.",
    });
    expect(Object.keys(evidence).sort()).toEqual([
      "access_activity_log",
      "customer_email_address",
      "customer_name",
      "product_description",
      "refund_policy_disclosure",
      "service_date",
    ]);
    expect(evidence.access_activity_log).toContain(
      "2027-03-02T20:01:00Z  ticket #1  accepted  device: Door 1  staff: Dre",
    );
    expect(evidence.product_description).toContain("Summer Slam on 2027-03-02 at The Hall");
  });

  it("says so when nobody scanned in, and keeps fields inside Stripe's limits", () => {
    const evidence = disputeEvidence({
      orderId: "o-2",
      purchasedAt: "",
      customerName: "",
      customerEmail: "",
      eventName: "E",
      eventDate: "",
      venue: "",
      tickets: [],
      scans: [],
      refundPolicy: "x".repeat(50000),
      note: "Promoter note",
    });
    expect(evidence.access_activity_log).toContain("No entry scans");
    expect(evidence.refund_policy_disclosure.length).toBeLessThanOrEqual(19000);
    expect(evidence.uncategorized_text).toBe("Promoter note");
  });
});
