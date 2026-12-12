/**
 * Every Stripe request body EventLink sends, built by plain functions with no imports, so the edge
 * functions use them as is and the app's test suite checks them (src/covert/stripeParams.test.ts).
 *
 * Money model (direct charges): each payment is made on the promoter's own connected account.
 * Stripe's fees and chargebacks land there; EventLink's share arrives as the application fee.
 */

/** How connected accounts are created. One setting: the STRIPE_CONNECT_MODE secret. */
export type ConnectMode = "express_stripe_liability" | "standard";

export function connectModeFrom(value: string | null | undefined): ConnectMode {
  const mode = (value || "").trim();
  if (!mode || mode === "express_stripe_liability") return "express_stripe_liability";
  if (mode === "standard") return "standard";
  throw new Error(
    `STRIPE_CONNECT_MODE must be express_stripe_liability or standard (got "${mode}").`,
  );
}

/**
 * The account to create for a promoter. Both modes: the account pays Stripe's fees and Stripe is
 * responsible for losses it can't recover, and Stripe collects the identity details.
 *   express_stripe_liability  Express dashboard; payouts wait for Withdraw in EventLink
 *   standard                  the full Stripe dashboard; the promoter runs their own payouts
 */
export function connectAccountParams(
  mode: ConnectMode,
  input: { email?: string | null; organizationName?: string | null; organizationId: string },
) {
  return {
    controller: {
      fees: { payer: "account" as const },
      losses: { payments: "stripe" as const },
      requirement_collection: "stripe" as const,
      stripe_dashboard: { type: mode === "standard" ? ("full" as const) : ("express" as const) },
    },
    ...(input.email ? { email: input.email } : {}),
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    ...(input.organizationName ? { business_profile: { name: input.organizationName } } : {}),
    // Money stays in the balance until the promoter presses Withdraw (Express only; Standard
    // owners manage payouts in their own Stripe dashboard).
    settings: {
      card_payments: { statement_descriptor_prefix: "EVENTLINK" },
      payments: { statement_descriptor: "EVENTLINK" },
      ...(mode === "express_stripe_liability"
        ? { payouts: { schedule: { interval: "manual" as const } } }
        : {}),
    },
    metadata: { organization_id: input.organizationId },
  };
}

/** Stripe adds this suffix to EVENTLINK using its `* ` separator. */
export function statementDescriptorSuffixFor(organizationName: string | null | undefined) {
  const suffix = (organizationName || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 11)
    .trim();
  return /[A-Z]/.test(suffix) ? suffix : "TICKETS";
}

/** What ticketing_prepare_paid_checkout returns for one order. */
export type PreparedOrder = {
  holdId: string;
  organizationId: string;
  organizationName: string;
  eventId: string;
  eventName: string;
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  feeMinor: number;
  taxMinor: number;
  totalMinor: number;
  applicationFeeMinor: number;
  email: string;
  items: { name: string; quantity: number; unitPriceMinor: number }[];
};

/**
 * The Checkout Session, created on the promoter's account (pass stripeAccount with it). No
 * transfer_data / on_behalf_of: it's a direct charge. EventLink's share is the application fee,
 * left out when it's zero; it can never reach the charge amount. Saved cards come from Stripe Link
 * (the buyer's email lets Link recognise them), so no Customer is attached.
 */
export function checkoutSessionParams(
  order: PreparedOrder,
  urls: { successUrl: string; cancelUrl: string },
  nowSeconds: number,
) {
  const ticketsMinor = order.subtotalMinor - order.discountMinor;
  if (order.subtotalMinor < 0 || order.discountMinor < 0 || ticketsMinor < 0)
    throw new Error("Invalid order amounts");
  if (ticketsMinor + order.feeMinor + order.taxMinor !== order.totalMinor) {
    throw new Error("The order total doesn't add up; start again.");
  }
  const applicationFee = Math.floor(order.applicationFeeMinor || 0);
  if (applicationFee < 0 || (applicationFee > 0 && applicationFee >= order.totalMinor)) {
    throw new Error("EventLink's fee must be less than the charge.");
  }
  const currency = order.currency.toLowerCase();
  const description = order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ");
  const line = (name: string, amount: number, detail?: string) => ({
    quantity: 1,
    price_data: {
      currency,
      unit_amount: amount,
      product_data: { name, ...(detail ? { description: detail.slice(0, 500) } : {}) },
    },
  });
  const metadata = {
    hold_id: order.holdId,
    organization_id: order.organizationId,
    event_id: order.eventId,
  };
  return {
    mode: "payment" as const,
    customer_email: order.email,
    client_reference_id: order.holdId,
    // One line for the tickets (after any promo code) keeps Stripe's total equal to the hold's.
    line_items: [
      line(`${order.eventName} tickets`, ticketsMinor, description),
      ...(order.feeMinor > 0 ? [line("Service fee", order.feeMinor)] : []),
      ...(order.taxMinor > 0 ? [line("Tax", order.taxMinor)] : []),
    ],
    payment_intent_data: {
      ...(applicationFee > 0 ? { application_fee_amount: applicationFee } : {}),
      statement_descriptor_suffix: statementDescriptorSuffixFor(order.organizationName),
      description: `${order.eventName}: ${description}`.slice(0, 1000),
      metadata,
    },
    metadata,
    success_url: urls.successUrl,
    cancel_url: urls.cancelUrl,
    // Stripe's shortest allowed window; the hold was extended to outlast it.
    expires_at: nowSeconds + 30 * 60 + 15,
  };
}

/**
 * A promoter buying extra texts: a card payment to EventLink's own account (no stripeAccount, no
 * application fee). The amount is the one ticketing_create_sms_purchase worked out.
 */
export function textPackCheckoutParams(
  purchase: {
    purchaseId: string;
    organizationId: string;
    segments: number;
    amountMinor: number;
    currency: string;
    email?: string | null;
  },
  urls: { successUrl: string; cancelUrl: string },
  nowSeconds: number,
) {
  if (!Number.isInteger(purchase.amountMinor) || purchase.amountMinor < 50) {
    throw new Error("That's below the smallest card payment.");
  }
  const metadata = {
    kind: "sms_credits",
    purchase_id: purchase.purchaseId,
    organization_id: purchase.organizationId,
  };
  return {
    mode: "payment" as const,
    ...(purchase.email ? { customer_email: purchase.email } : {}),
    client_reference_id: purchase.purchaseId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: purchase.currency.toLowerCase(),
          unit_amount: purchase.amountMinor,
          product_data: {
            name: `EventLink texts × ${purchase.segments.toLocaleString("en-US")}`,
            description: "Extra blast texts, used after your monthly texts. They don't expire.",
          },
        },
      },
    ],
    payment_intent_data: { metadata },
    metadata,
    success_url: urls.successUrl,
    cancel_url: urls.cancelUrl,
    expires_at: nowSeconds + 30 * 60 + 15,
  };
}

/** A promoter's refund to a buyer (on the promoter's account). EventLink keeps its fee. */
export function refundParams(input: {
  paymentIntent: string;
  amountMinor: number;
  refundId: string;
}) {
  if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0)
    throw new Error("Refund amount must be positive");
  return {
    payment_intent: input.paymentIntent,
    amount: input.amountMinor,
    refund_application_fee: false,
    metadata: { refund_id: input.refundId },
  };
}

/** The order couldn't be created after payment: the buyer gets every cent back, fee included. */
export function orderFailedRefundParams(input: { paymentIntent: string; holdId: string }) {
  return {
    payment_intent: input.paymentIntent,
    refund_application_fee: true,
    metadata: { hold_id: input.holdId, reason: "order_not_created" },
  };
}

/** Stripe's cost for an instant payout: a percent with a minimum (same as fees.ts). */
export function instantPayoutFeeMinor(
  settings: { instantBps: number; instantMinMinor: number },
  amountMinor: number,
) {
  if (amountMinor <= 0) return 0;
  return Math.max(
    Math.floor((amountMinor * settings.instantBps + 5000) / 10000),
    settings.instantMinMinor,
  );
}

/** Recovers exactly Stripe's instant payout cost from the promoter's balance (an account debit). */
export function instantFeeDebitParams(input: {
  account: string;
  amountMinor: number;
  currency: string;
  payoutId: string;
}) {
  return {
    amount: input.amountMinor,
    currency: input.currency.toLowerCase(),
    source: input.account,
    description: "Stripe's instant payout fee (passed on at cost)",
    metadata: { payout_id: input.payoutId, reason: "instant_payout_fee" },
  };
}

/** What EventLink knows about a disputed order, for the evidence draft. */
export type DisputeFacts = {
  orderId: string;
  purchasedAt: string;
  customerName: string;
  customerEmail: string;
  eventName: string;
  eventDate: string;
  venue: string;
  tickets: { admissionNumber: number; tierName: string; status: string }[];
  scans: {
    occurredAt: string;
    admissionNumber: number;
    result: string;
    device: string;
    staff: string;
  }[];
  refundPolicy: string;
  note?: string;
};

// Stripe limits each text evidence field; stay well inside it.
const clip = (text: string, max = 19000) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Dispute evidence fields (Stripe's names), drafted from the order and EventLink's scan log. */
export function disputeEvidence(facts: DisputeFacts) {
  const tickets = facts.tickets
    .map((t) => `#${t.admissionNumber} ${t.tierName} (${t.status})`)
    .join(", ");
  const scanLines = facts.scans.length
    ? facts.scans.map(
        (s) =>
          `${s.occurredAt}  ticket #${s.admissionNumber}  ${s.result}  device: ${s.device}  staff: ${s.staff}`,
      )
    : ["No entry scans were recorded for this order's tickets."];
  return {
    customer_name: clip(facts.customerName, 5000),
    customer_email_address: clip(facts.customerEmail, 5000),
    product_description: clip(
      `Tickets to ${facts.eventName} on ${facts.eventDate}${facts.venue ? ` at ${facts.venue}` : ""}. Order ${facts.orderId}, bought ${facts.purchasedAt}. Tickets: ${tickets || "none"}.`,
    ),
    service_date: clip(facts.eventDate, 5000),
    access_activity_log: clip(
      `EventLink door scan log for order ${facts.orderId}:\n${scanLines.join("\n")}`,
    ),
    refund_policy_disclosure: clip(
      facts.refundPolicy || "See the event's refund policy shown at checkout.",
    ),
    ...(facts.note ? { uncategorized_text: clip(facts.note) } : {}),
  };
}
