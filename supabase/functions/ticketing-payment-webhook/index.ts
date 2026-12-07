import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, serviceClient } from "../_shared/http.ts";
import { stripe, stripeConfigured, stripeCrypto, type Stripe } from "../_shared/stripe.ts";
import {
  accountFields,
  fulfillCheckoutSession,
  payoutRecord,
  recoverDispute,
  returnDispute,
} from "../_shared/payments.ts";

/**
 * Stripe webhooks. Two endpoints in the Stripe dashboard point here: one for the platform's own
 * events (checkout, refunds, disputes, the owner's payouts) signed with STRIPE_WEBHOOK_SECRET, and
 * one for connected accounts (account.updated, promoter payouts) signed with
 * STRIPE_CONNECT_WEBHOOK_SECRET. Every event is recorded once in ticketing_webhook_receipts, and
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

async function handle(admin: SupabaseClient, event: Stripe.Event): Promise<Outcome> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      const scope = {
        organizationId: session.metadata?.organization_id,
        eventId: session.metadata?.event_id,
      };
      // Bank debits and similar finish later with async_payment_succeeded.
      if (session.payment_status !== "paid") return { status: "ignored", ...scope };
      const result = await fulfillCheckoutSession(admin, session);
      return { status: result.status === "ignored" ? "ignored" : "processed", ...scope };
    }
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired": {
      const session = event.data.object;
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
      const refunds = await stripe().refunds.list({ charge: charge.id, limit: 100 });
      let outcome: Outcome = { status: "ignored" };
      for (const refund of refunds.data) {
        if ((await applyRefund(admin, refund)).status === "processed")
          outcome = { status: "processed" };
      }
      return outcome;
    }
    case "charge.dispute.created":
    case "charge.dispute.closed": {
      const dispute = event.data.object;
      let paymentIntent = id(dispute.payment_intent);
      if (!paymentIntent)
        paymentIntent = id((await stripe().charges.retrieve(id(dispute.charge)!)).payment_intent);
      if (!paymentIntent) return { status: "ignored" };
      const outcome =
        event.type === "charge.dispute.created"
          ? "open"
          : dispute.status === "lost"
            ? "lost"
            : "won";
      const result = await rpc(admin, "ticketing_apply_dispute", {
        p_provider: "stripe",
        p_payment_ref: paymentIntent,
        p_outcome: outcome,
      });
      if ((result as { status?: string })?.status !== "ignored") {
        // The organization covers chargebacks, the same as refunds; a won dispute gives it back.
        const current = await stripe().disputes.retrieve(dispute.id);
        if (outcome === "open") await recoverDispute(current);
        if (outcome === "won") await returnDispute(current);
      }
      return {
        status: (result as { status?: string })?.status === "ignored" ? "ignored" : "processed",
      };
    }
    case "account.updated": {
      const account = event.data.object;
      const org = account.metadata?.organization_id || (await orgForAccount(admin, account.id));
      if (!org) return { status: "ignored" };
      await rpc(admin, "ticketing_upsert_payout_account", {
        p_org: org,
        p_account: account.id,
        p_fields: accountFields(account),
      });
      return { status: "processed", organizationId: org };
    }
    case "payout.created":
    case "payout.updated":
    case "payout.paid":
    case "payout.failed":
    case "payout.canceled": {
      const payout = event.data.object;
      if (event.account) {
        const org = await orgForAccount(admin, event.account);
        if (!org) return { status: "ignored" };
        await rpc(admin, "ticketing_record_payout", {
          p_payout: { ...payoutRecord(payout), scope: "organization", organizationId: org },
        });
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
