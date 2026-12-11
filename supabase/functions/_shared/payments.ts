import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { stripe, type Stripe } from "./stripe.ts";
import { disputeEvidence, orderFailedRefundParams, type DisputeFacts } from "./stripeParams.ts";

/** Errors that will never succeed on retry; the buyer paid, so their money goes back automatically. */
const PERMANENT = [
  "Hold not found",
  "Hold expired",
  "does not match",
  "Checkout was not prepared",
  "Email is already linked",
  "Checkout email must match",
  "different Stripe account",
];

const id = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

/**
 * Turns a paid Checkout Session into an order. The session is a direct charge on the promoter's
 * connected account (`account`). Safe to call any number of times (the webhook and the buyer's
 * return page both may): ticketing_finalize_paid_order is idempotent per payment, and refuses money
 * that landed in a different account or with a different EventLink fee than the order's.
 */
export async function fulfillCheckoutSession(
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
  account: string,
) {
  const holdId = session.metadata?.hold_id || session.client_reference_id;
  if (!holdId) return { status: "ignored" as const, reason: "No hold on this session" };
  if (session.payment_status !== "paid") return { status: "pending" as const };
  const paymentIntentId = id(session.payment_intent);
  if (!paymentIntentId) return { status: "pending" as const };
  const intent = await stripe().paymentIntents.retrieve(
    paymentIntentId,
    { expand: ["latest_charge.balance_transaction"] },
    { stripeAccount: account },
  );
  const charge =
    intent.latest_charge && typeof intent.latest_charge !== "string" ? intent.latest_charge : null;
  const balance =
    charge?.balance_transaction && typeof charge.balance_transaction !== "string"
      ? charge.balance_transaction
      : null;
  const result = await admin.rpc("ticketing_finalize_paid_order", {
    p_hold: holdId,
    p_provider: "stripe",
    p_provider_reference: intent.id,
    p_charge_ref: charge?.id ?? null,
    p_amount_minor: session.amount_total ?? intent.amount_received,
    p_currency: (session.currency || intent.currency).toUpperCase(),
    p_application_fee_minor: intent.application_fee_amount ?? 0,
    p_destination: account,
    // Stripe's own fee on the promoter's account (the application fee is listed separately).
    p_stripe_fee_minor: balance
      ? balance.fee_details
          .filter((detail) => detail.type === "stripe_fee")
          .reduce((sum, detail) => sum + detail.amount, 0)
      : null,
  });
  if (!result.error) return { status: "confirmed" as const, order: result.data };
  const message = result.error.message || "";
  if (!PERMANENT.some((fragment) => message.includes(fragment))) throw new Error(message);
  // The order can't be created (for example the hold was released). Give the money back in full,
  // EventLink's fee included, from the account it was paid into.
  await stripe().refunds.create(orderFailedRefundParams({ paymentIntent: intent.id, holdId }), {
    stripeAccount: account,
    idempotencyKey: `autorefund-${intent.id}`,
  });
  console.error(`Refunded ${intent.id} on ${account}: order could not be created (${message})`);
  return { status: "refunded" as const, reason: message };
}

/**
 * Records a dispute on a promoter's account and, the first time, attaches EventLink's evidence
 * draft (order, tickets, scan log, refund policy) without submitting it: the promoter reviews it
 * and presses Submit in Finances › Disputes.
 */
export async function recordDispute(
  admin: SupabaseClient,
  dispute: Stripe.Dispute,
  account: string,
) {
  let paymentIntent = id(dispute.payment_intent);
  if (!paymentIntent) {
    const charge = await stripe().charges.retrieve(
      id(dispute.charge)!,
      {},
      { stripeAccount: account },
    );
    paymentIntent = id(charge.payment_intent);
  }
  if (!paymentIntent) return { status: "ignored" as const };
  const { data, error } = await admin.rpc("ticketing_record_dispute", {
    p_account: account,
    p_dispute: {
      id: dispute.id,
      paymentIntent,
      amount: dispute.amount,
      currency: dispute.currency,
      reason: dispute.reason,
      status: dispute.status,
      evidenceDueBy: dispute.evidence_details?.due_by
        ? new Date(dispute.evidence_details.due_by * 1000).toISOString()
        : null,
    },
  });
  if (error) throw new Error(`ticketing_record_dispute: ${error.message}`);
  const recorded = data as {
    status: string;
    disputeId?: string;
    organizationId?: string;
    evidenceStaged?: boolean;
  };
  if (recorded.status !== "recorded" || !recorded.disputeId) return { status: "ignored" as const };
  if (!recorded.evidenceStaged && dispute.status === "needs_response") {
    await stageEvidence(admin, recorded.disputeId, dispute.id, account, false);
  }
  return { status: "processed" as const, organizationId: recorded.organizationId, paymentIntent };
}

/** Sends EventLink's evidence to Stripe; `submit` makes it final (only when the promoter says so). */
export async function stageEvidence(
  admin: SupabaseClient,
  disputeId: string,
  providerDisputeRef: string,
  account: string,
  submit: boolean,
  actor: string | null = null,
  note: string | null = null,
) {
  if (note !== null) {
    const saved = await admin.rpc("ticketing_mark_dispute_evidence", {
      p_dispute: disputeId,
      p_submitted: false,
      p_actor: actor,
      p_note: note,
    });
    if (saved.error) throw new Error(saved.error.message);
  }
  const facts = await admin.rpc("ticketing_dispute_facts", { p_dispute: disputeId });
  if (facts.error || !facts.data) throw new Error(facts.error?.message || "Dispute not found");
  await stripe().disputes.update(
    providerDisputeRef,
    { evidence: disputeEvidence(facts.data as DisputeFacts), submit },
    { stripeAccount: account },
  );
  const marked = await admin.rpc("ticketing_mark_dispute_evidence", {
    p_dispute: disputeId,
    p_submitted: submit,
    p_actor: actor,
    p_note: null,
  });
  if (marked.error) throw new Error(marked.error.message);
}

/**
 * A paid text purchase (a Checkout Session on EventLink's own account) adds the texts to the
 * organization's balance. Safe to call any number of times: the webhook and the return page both may.
 */
export async function fulfillTextPurchase(admin: SupabaseClient, session: Stripe.Checkout.Session) {
  const purchaseId = session.metadata?.purchase_id;
  if (session.metadata?.kind !== "sms_credits" || !purchaseId)
    return { status: "ignored" as const };
  if (session.payment_status !== "paid") return { status: "pending" as const };
  const { data, error } = await admin.rpc("ticketing_fulfill_sms_purchase", {
    p_purchase: purchaseId,
    p_session: session.id,
    p_amount_minor: session.amount_total ?? 0,
    p_currency: session.currency || "usd",
  });
  if (error) throw new Error(error.message);
  return {
    status: "confirmed" as const,
    organizationId: session.metadata?.organization_id ?? null,
    segments: Number((data as { segments?: number } | null)?.segments || 0),
  };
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
