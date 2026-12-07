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

/**
 * Chargebacks on destination charges are taken from the platform's balance. Like refunds, the
 * organization is responsible, so recover the disputed amount from its Stripe account: first by
 * reversing the original transfer, then by debiting the rest (the service fee part). The amount
 * recovered is saved on the dispute so it can be returned exactly if the dispute is won.
 */
export async function recoverDispute(dispute: Stripe.Dispute) {
  const client = stripe();
  if (dispute.metadata?.recovered_minor) return Number(dispute.metadata.recovered_minor);
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id;
  const charge = await client.charges.retrieve(chargeId, { expand: ["transfer"] });
  const transfer = charge.transfer && typeof charge.transfer !== "string" ? charge.transfer : null;
  const target = charge.transfer_data?.destination;
  const destination = typeof target === "string" ? target : target?.id;
  if (!transfer || !destination) return 0;
  const reversible = Math.max(transfer.amount - transfer.amount_reversed, 0);
  const reversal = Math.min(dispute.amount, reversible);
  const debit = dispute.amount - reversal;
  const metadata = { dispute_id: dispute.id };
  if (reversal > 0) {
    await client.transfers.createReversal(
      transfer.id,
      { amount: reversal, metadata },
      { idempotencyKey: `dispute-reversal-${dispute.id}` },
    );
  }
  let debited = 0;
  if (debit > 0) {
    try {
      await client.charges.create(
        {
          amount: debit,
          currency: charge.currency,
          source: destination,
          description: "Chargeback on a ticket order",
          metadata: { ...metadata, reason: "dispute" },
        },
        { idempotencyKey: `dispute-debit-${dispute.id}` },
      );
      debited = debit;
    } catch (error) {
      // Not enough balance: the transfer reversal still recovered the ticket money.
      console.error(
        `Could not debit ${debit} from ${destination} for dispute ${dispute.id}`,
        error,
      );
    }
  }
  const recovered = reversal + debited;
  await client.disputes.update(dispute.id, {
    metadata: { ...dispute.metadata, recovered_minor: String(recovered), destination },
  });
  return recovered;
}

/** A won dispute returns the money to the platform; pass back what was recovered from the organization. */
export async function returnDispute(dispute: Stripe.Dispute) {
  const recovered = Number(dispute.metadata?.recovered_minor || 0);
  const destination = dispute.metadata?.destination;
  if (!recovered || !destination || dispute.metadata?.returned === "true") return 0;
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id;
  await stripe().transfers.create(
    {
      amount: recovered,
      currency: dispute.currency,
      destination,
      metadata: { dispute_id: dispute.id, reason: "dispute_won" },
      transfer_group: `dispute-${chargeId}`,
    },
    { idempotencyKey: `dispute-return-${dispute.id}` },
  );
  await stripe().disputes.update(dispute.id, {
    metadata: { ...dispute.metadata, returned: "true" },
  });
  return recovered;
}
