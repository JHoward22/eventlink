import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { stripe, type Stripe } from "./stripe.ts";

/** Errors that will never succeed on retry; the buyer paid, so their money goes back automatically. */
const PERMANENT = [
  "Hold not found",
  "Hold expired",
  "does not match",
  "Checkout was not prepared",
  "Email is already linked",
  "Checkout email must match",
];

/**
 * Turns a paid Checkout Session into an order. Safe to call any number of times (the webhook
 * and the buyer's return page both may): ticketing_finalize_paid_order is idempotent per payment.
 */
export async function fulfillCheckoutSession(
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
) {
  const holdId = session.metadata?.hold_id || session.client_reference_id;
  if (!holdId) return { status: "ignored" as const, reason: "No hold on this session" };
  if (session.payment_status !== "paid") return { status: "pending" as const };
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!paymentIntentId) return { status: "pending" as const };
  const intent = await stripe().paymentIntents.retrieve(paymentIntentId, {
    expand: ["latest_charge"],
  });
  const charge =
    intent.latest_charge && typeof intent.latest_charge !== "string" ? intent.latest_charge : null;
  const destination =
    typeof intent.transfer_data?.destination === "string"
      ? intent.transfer_data.destination
      : (intent.transfer_data?.destination?.id ?? null);
  const result = await admin.rpc("ticketing_finalize_paid_order", {
    p_hold: holdId,
    p_provider: "stripe",
    p_provider_reference: intent.id,
    p_charge_ref: charge?.id ?? null,
    p_amount_minor: session.amount_total ?? intent.amount_received,
    p_currency: (session.currency || intent.currency).toUpperCase(),
    p_application_fee_minor: intent.application_fee_amount ?? 0,
    p_destination: destination,
  });
  if (!result.error) return { status: "confirmed" as const, order: result.data };
  const message = result.error.message || "";
  if (!PERMANENT.some((fragment) => message.includes(fragment))) throw new Error(message);
  // The order can't be created (for example the hold was released). Give the money back in full.
  await stripe().refunds.create(
    {
      payment_intent: intent.id,
      reverse_transfer: true,
      refund_application_fee: true,
      metadata: { hold_id: holdId, reason: "order_not_created" },
    },
    { idempotencyKey: `autorefund-${intent.id}` },
  );
  console.error(`Refunded ${intent.id}: order could not be created (${message})`);
  return { status: "refunded" as const, reason: message };
}

/** Payout account fields as ticketing_upsert_payout_account expects them. */
export function accountFields(account: Stripe.Account) {
  const bank = account.external_accounts?.data?.find((item) => item.object === "bank_account") as
    Stripe.BankAccount | undefined;
  const card = account.external_accounts?.data?.find((item) => item.object === "card") as
    Stripe.Card | undefined;
  return {
    chargesEnabled: account.charges_enabled,
    payoutsEnabled: account.payouts_enabled,
    detailsSubmitted: account.details_submitted,
    requirementsDue: [
      ...(account.requirements?.past_due || []),
      ...(account.requirements?.currently_due || []),
    ].filter((value, index, all) => all.indexOf(value) === index),
    disabledReason: account.requirements?.disabled_reason || "",
    defaultCurrency: (account.default_currency || "usd").toUpperCase(),
    bankName: bank?.bank_name || (card ? `${card.brand} debit` : ""),
    bankLast4: bank?.last4 || card?.last4 || "",
    instantEligible: Boolean(
      card?.available_payout_methods?.includes("instant") ||
      bank?.available_payout_methods?.includes("instant"),
    ),
  };
}

export function balanceFor(balance: Stripe.Balance, currency: string) {
  const sum = (items?: { amount: number; currency: string }[]) =>
    (items || [])
      .filter((item) => item.currency.toUpperCase() === currency.toUpperCase())
      .reduce((total, item) => total + item.amount, 0);
  return {
    availableMinor: Math.max(sum(balance.available), 0),
    pendingMinor: sum(balance.pending),
    instantAvailableMinor: Math.max(sum(balance.instant_available), 0),
    currency: currency.toUpperCase(),
  };
}

export function payoutRecord(payout: Stripe.Payout) {
  return {
    providerPayoutRef: payout.id,
    amountMinor: payout.amount,
    currency: payout.currency.toUpperCase(),
    method: payout.method === "instant" ? "instant" : "standard",
    status: payout.status,
    arrivalDate: payout.arrival_date
      ? new Date(payout.arrival_date * 1000).toISOString().slice(0, 10)
      : "",
    failureMessage: payout.failure_message || "",
  };
}
