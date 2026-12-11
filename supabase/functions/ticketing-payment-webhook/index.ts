import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, serviceClient } from "../_shared/http.ts";
import { stripe, stripeConfigured, stripeCrypto, type Stripe } from "../_shared/stripe.ts";
import {
  accountFields,
  fulfillCheckoutSession,
  fulfillTextPurchase,
  payoutRecord,
  recordDispute,
} from "../_shared/payments.ts";
import { instantFeeDebitParams, instantPayoutFeeMinor } from "../_shared/stripeParams.ts";

/**
 * Stripe webhooks. Two endpoints in the Stripe dashboard point here: one for the platform's own
 * events (application fees, the owner's payouts) signed with STRIPE_WEBHOOK_SECRET, and one for
 * connected accounts (checkout, refunds and disputes on promoters' direct charges, account updates,
 * promoter payouts) signed with STRIPE_CONNECT_WEBHOOK_SECRET. Every event is recorded once in ticketing_webhook_receipts, and
 * every handler is safe to run twice, so Stripe's retries never double anything.
 */

type Outcome = {
  status: "processed" | "ignored";
  organizationId?: string | null;
  eventId?: string | null;
};

async function verify(body: string, signature: string) {
  const secrets = [
    Deno.env.get("STRIPE_WEBHOOK_SECRET"),
    Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET"),
  ].filter((value): value is string => Boolean(value));
  for (const secret of secrets) {
    try {
      return await stripe().webhooks.constructEventAsync(
        body,
        signature,
        secret,
        undefined,
        stripeCrypto,
      );
    } catch {
      // try the next endpoint's secret
    }
  }
  return null;
}

const id = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

async function rpc(admin: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function orgForAccount(admin: SupabaseClient, account: string) {
  const { data, error } = await admin
    .from("ticketing_payout_accounts")
    .select("organization_id")
    .eq("stripe_account", account)
    .maybeSingle();
  if (error) throw error;
  return (data?.organization_id as string | undefined) ?? null;
}

async function applyRefund(admin: SupabaseClient, refund: Stripe.Refund): Promise<Outcome> {
  const refundId = refund.metadata?.refund_id;
  // Refunds made outside the app (or the automatic refund for an order that could not be created).
  if (!refundId) return { status: "ignored" };
  const status =
    refund.status === "succeeded"
      ? "succeeded"
      : refund.status === "failed"
        ? "failed"
        : refund.status === "canceled"
          ? "cancelled"
          : null;
  if (!status) {
    await rpc(admin, "ticketing_mark_refund_processing", {
      p_refund: refundId,
      p_provider_reference: refund.id,
    });
    return { status: "processed" };
  }
  await rpc(admin, "ticketing_apply_refund_result", {
    p_refund: refundId,
    p_status: status,
    p_provider_reference: refund.id,
    p_failure: refund.failure_reason ?? null,
  });
  return { status: "processed" };
}

/** Stripe's instant payout cost, passed on at cost when the platform setting says so. */
async function recoverInstantPayoutFee(
  admin: SupabaseClient,
  payout: Stripe.Payout,
  account: string,
) {
  if (payout.method !== "instant" || payout.status !== "paid") return;
  const { data: settings, error } = await admin
    .from("ticketing_platform_settings")
    .select("instant_payout_fee_bps,instant_payout_fee_min_minor,instant_payout_pass_through")
    .eq("id", true)
    .single();
  if (error) throw error;
  if (!settings.instant_payout_pass_through) return;
  const fee = instantPayoutFeeMinor(
    {
      instantBps: settings.instant_payout_fee_bps,
      instantMinMinor: Number(settings.instant_payout_fee_min_minor),
    },
    payout.amount,
  );
  if (fee <= 0) return;
  await stripe().charges.create(
    instantFeeDebitParams({
      account,
      amountMinor: fee,
      currency: payout.currency,
      payoutId: payout.id,
    }),
    { idempotencyKey: `instantfee-${payout.id}` },
  );
  await rpc(admin, "ticketing_note_payout_fee", { p_payout_ref: payout.id, p_fee_minor: fee });
}

async function handle(admin: SupabaseClient, event: Stripe.Event): Promise<Outcome> {
  // Payments, refunds and disputes happen on promoters' connected accounts (direct charges); those
  // events arrive through the Connect endpoint with event.account set.
  const account = event.account ?? null;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      const scope = {
        organizationId: session.metadata?.organization_id,
        eventId: session.metadata?.event_id,
      };
      // Extra texts are bought from EventLink itself (a session on the platform's own account).
      if (!account) {
        if (session.metadata?.kind !== "sms_credits") return { status: "ignored", ...scope };
        const bought = await fulfillTextPurchase(admin, session);
        return {
          status: bought.status === "confirmed" ? "processed" : "ignored",
          organizationId: session.metadata?.organization_id,
        };
      }
      // Bank debits and similar finish later with async_payment_succeeded.
      if (session.payment_status !== "paid") return { status: "ignored", ...scope };
      const result = await fulfillCheckoutSession(admin, session, account);
      return { status: result.status === "ignored" ? "ignored" : "processed", ...scope };
    }
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const session = event.data.object;
      // An unpaid text purchase just stays unpaid; there's no ticket hold to release.
      if (session.metadata?.kind === "sms_credits") return { status: "ignored" };
      const holdId = session.metadata?.hold_id || session.client_reference_id;
      if (!holdId) return { status: "ignored" };
      await rpc(admin, "ticketing_release_checkout", { p_hold: holdId, p_session: session.id });
      return {
        status: "processed",
        organizationId: session.metadata?.organization_id,
        eventId: session.metadata?.event_id,
      };
    }
    case "refund.created":
    case "refund.updated":
    case "refund.failed":
      return applyRefund(admin, event.data.object);
    case "charge.refunded": {
      const charge = event.data.object;
      if (!account) return { status: "ignored" };
      const refunds = await stripe().refunds.list(
        { charge: charge.id, limit: 100 },
        { stripeAccount: account },
      );
      let outcome: Outcome = { status: "ignored" };
      for (const refund of refunds.data) {
        if ((await applyRefund(admin, refund)).status === "processed")
          outcome = { status: "processed" };
      }
      return outcome;
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      if (!account) return { status: "ignored" };
      const dispute = event.data.object;
      // Records it (and drafts the evidence the promoter submits) on the account it belongs to.
      const recorded = await recordDispute(admin, dispute, account);
      if (recorded.status === "ignored" || !recorded.paymentIntent) return { status: "ignored" };
      if (event.type !== "charge.dispute.updated") {
        await rpc(admin, "ticketing_apply_dispute", {
          p_provider: "stripe",
          p_payment_ref: recorded.paymentIntent,
          p_outcome:
            event.type === "charge.dispute.created"
              ? "open"
              : dispute.status === "lost"
                ? "lost"
                : "won",
        });
      }
      return { status: "processed", organizationId: recorded.organizationId };
    }
    case "account.updated": {
      const updated = event.data.object;
      // The database mapping decides which organization an account belongs to; the metadata
      // EventLink set at creation is only used before the first save.
      const org = (await orgForAccount(admin, updated.id)) || updated.metadata?.organization_id;
      if (!org) return { status: "ignored" };
      await rpc(admin, "ticketing_upsert_payout_account", {
        p_org: org,
        p_account: updated.id,
        p_fields: accountFields(updated),
      });
      return { status: "processed", organizationId: org };
    }
    case "account.application.deauthorized": {
      if (!account) return { status: "ignored" };
      const org = await rpc(admin, "ticketing_disconnect_payout_account", { p_account: account });
      return {
        status: org ? "processed" : "ignored",
        organizationId: (org as string | null) ?? null,
      };
    }
    case "application_fee.created": {
      const fee = event.data.object;
      const chargeRef = id(fee.charge);
      if (!chargeRef) return { status: "ignored" };
      await rpc(admin, "ticketing_note_application_fee", {
        p_charge_ref: chargeRef,
        p_fee_ref: fee.id,
        p_amount_minor: fee.amount,
      });
      return { status: "processed" };
    }
    case "payout.created":
    case "payout.updated":
    case "payout.paid":
    case "payout.failed":
    case "payout.canceled": {
      const payout = event.data.object;
      if (account) {
        const org = await orgForAccount(admin, account);
        if (!org) return { status: "ignored" };
        await rpc(admin, "ticketing_record_payout", {
          p_payout: { ...payoutRecord(payout), scope: "organization", organizationId: org },
        });
        if (event.type === "payout.paid") await recoverInstantPayoutFee(admin, payout, account);
        return { status: "processed", organizationId: org };
      }
      await rpc(admin, "ticketing_record_payout", {
        p_payout: { ...payoutRecord(payout), scope: "platform" },
      });
      return { status: "processed" };
    }
    default:
      return { status: "ignored" };
  }
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!stripeConfigured()) return json({ error: "Stripe isn't set up yet." }, 503);
  const signature = request.headers.get("stripe-signature");
  if (!signature) return json({ error: "Missing signature" }, 400);
  // The signature covers the exact bytes, so read the raw body before anything parses it.
  const body = await request.text();
  const event = await verify(body, signature);
  if (!event) return json({ error: "Invalid signature" }, 400);

  const admin = serviceClient();
  const inserted = await admin
    .from("ticketing_webhook_receipts")
    .upsert(
      { provider: "stripe", provider_event_ref: event.id, signature_valid: true },
      { onConflict: "provider,provider_event_ref", ignoreDuplicates: true },
    );
  if (inserted.error) return json({ error: "Could not record the event" }, 500);
  const { data: receipt, error: receiptError } = await admin
    .from("ticketing_webhook_receipts")
    .select("id,status,attempts")
    .eq("provider", "stripe")
    .eq("provider_event_ref", event.id)
    .single();
  if (receiptError || !receipt) return json({ error: "Could not record the event" }, 500);
  if (receipt.status === "processed" || receipt.status === "ignored")
    return json({ received: true, duplicate: true });
  await admin
    .from("ticketing_webhook_receipts")
    .update({ attempts: (receipt.attempts || 0) + 1 })
    .eq("id", receipt.id);

  try {
    const outcome = await handle(admin, event);
    await admin
      .from("ticketing_webhook_receipts")
      .update({
        status: outcome.status,
        error_message: null,
        processed_at: new Date().toISOString(),
      })
      .eq("id", receipt.id);
    if (outcome.organizationId) {
      // Best effort: links the receipt to the organization for the owner's webhook health view.
      await admin
        .from("ticketing_webhook_receipts")
        .update({ organization_id: outcome.organizationId, event_id: outcome.eventId ?? null })
        .eq("id", receipt.id);
    }
    return json({ received: true, status: outcome.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook processing failed";
    console.error(`Stripe event ${event.id} (${event.type}) failed: ${message}`);
    await admin
      .from("ticketing_webhook_receipts")
      .update({ status: "failed", error_message: message.slice(0, 1000) })
      .eq("id", receipt.id);
    // A 5xx makes Stripe retry with backoff for up to three days.
    return json({ error: "Processing failed" }, 500);
  }
});
