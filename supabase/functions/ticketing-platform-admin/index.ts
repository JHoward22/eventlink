import { z } from "https://esm.sh/zod@4";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  authenticatedClient,
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import { stripe, stripeConfigured, stripeErrorResponse, stripeKeyMode } from "../_shared/stripe.ts";
import { balanceFor, payoutRecord } from "../_shared/payments.ts";

const range = { from: z.string().datetime().optional(), to: z.string().datetime().optional() };

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("overview"), ...range }),
  z.object({
    action: z.literal("update-fees"),
    bps: z.number().int().min(0).max(3000),
    fixedMinor: z.number().int().min(0).max(10000),
    capMinor: z.number().int().min(0).nullable(),
    stripeMode: z.enum(["off", "test", "live"]),
    // EventLink's share of the service fee after the estimated Stripe fee, and Stripe's instant
    // payout price (same limits as the database checks).
    shareBps: z.number().int().min(0).max(10000),
    stripeBps: z.number().int().min(0).max(2000),
    stripeFixedMinor: z.number().int().min(0).max(1000),
    instantBps: z.number().int().min(0).max(1000),
    instantMinMinor: z.number().int().min(0).max(10000),
    instantPassThrough: z.boolean(),
    // Blast texts included each month, and the overage price (hundredths of a cent; not billed yet).
    smsIncluded: z.number().int().min(0).max(10000000),
    smsOverageCenticents: z.number().int().min(0).max(100000),
    version: z.number().int().min(0),
    ...range,
  }),
  z.object({
    action: z.literal("org-sms-cap"),
    organizationId: z.string().uuid(),
    segments: z.number().int().min(0).max(10000000).nullable(),
    ...range,
  }),
  z.object({
    action: z.literal("org-fee"),
    organizationId: z.string().uuid(),
    bps: z.number().int().min(0).max(3000).nullable(),
    ...range,
  }),
  z.object({
    action: z.literal("payout"),
    amountMinor: z.number().int().min(100),
    method: z.enum(["standard", "instant"]).default("standard"),
    idempotencyKey: z.string().min(16).max(200),
    ...range,
  }),
]);

type Overview = { settings: { currency: string; stripe_mode: string } };

/**
 * The platform owner's console. Every RPC runs as the signed-in user and checks
 * ticketing_is_platform_admin() itself, so this function never decides who the owner is.
 */
async function snapshot(user: SupabaseClient, from?: string, to?: string) {
  const [overviewResult, feesResult, disputesResult] = await Promise.all([
    user.rpc("ticketing_platform_overview"),
    user.rpc("ticketing_platform_fee_summary", { p_from: from ?? null, p_to: to ?? null }),
    user.rpc("ticketing_platform_disputes", { p_from: from ?? null, p_to: to ?? null }),
  ]);
  if (overviewResult.error) throw overviewResult.error;
  if (feesResult.error) throw feesResult.error;
  if (disputesResult.error) throw disputesResult.error;
  const overview = overviewResult.data as Overview;
  const mode = overview.settings.stripe_mode;
  const configured = stripeConfigured() && mode !== "off" && stripeKeyMode() === mode;
  const balance = configured
    ? balanceFor(await stripe().balance.retrieve(), overview.settings.currency)
    : {
        availableMinor: 0,
        pendingMinor: 0,
        instantAvailableMinor: 0,
        currency: overview.settings.currency,
      };
  return {
    configured,
    balance,
    overview,
    fees: feesResult.data,
    disputes: disputesResult.data,
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const actor = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const user = authenticatedClient(request);
    const isAdmin = await user.rpc("ticketing_is_platform_admin");
    if (isAdmin.error) throw isAdmin.error;
    if (isAdmin.data !== true) throw new Error("Access denied");

    if (input.action === "update-fees") {
      if (input.stripeMode !== "off") {
        const keyMode = stripeKeyMode();
        if (!keyMode)
          throw new Error(
            "Add STRIPE_SECRET_KEY to the Supabase secrets before turning payments on.",
          );
        if (keyMode !== input.stripeMode) {
          throw new Error(
            `The Stripe key is a ${keyMode} key. Switch the key before choosing ${input.stripeMode} mode.`,
          );
        }
      }
      // One save for every money setting, so the buyer fee and EventLink's share never drift.
      const saved = await user.rpc("ticketing_update_platform_settings", {
        p_bps: input.bps,
        p_fixed_minor: input.fixedMinor,
        p_cap_minor: input.capMinor,
        p_stripe_mode: input.stripeMode,
        p_share_bps: input.shareBps,
        p_stripe_bps: input.stripeBps,
        p_stripe_fixed_minor: input.stripeFixedMinor,
        p_instant_bps: input.instantBps,
        p_instant_min_minor: input.instantMinMinor,
        p_instant_pass_through: input.instantPassThrough,
        p_sms_included: input.smsIncluded,
        p_sms_overage_centicents: input.smsOverageCenticents,
        p_version: input.version,
      });
      if (saved.error) throw saved.error;
    }

    if (input.action === "org-fee") {
      const saved = await user.rpc("ticketing_set_org_fee_override", {
        p_org: input.organizationId,
        p_bps: input.bps,
      });
      if (saved.error) throw saved.error;
    }

    if (input.action === "org-sms-cap") {
      const saved = await user.rpc("ticketing_set_org_sms_cap", {
        p_org: input.organizationId,
        p_segments: input.segments,
      });
      if (saved.error) throw saved.error;
    }

    if (input.action === "payout") {
      const current = await snapshot(user);
      if (!current.configured) throw new Error("Stripe isn't connected in this mode yet.");
      const available =
        input.method === "instant"
          ? current.balance.instantAvailableMinor
          : current.balance.availableMinor;
      if (input.amountMinor > available) {
        throw new Error(
          `You can withdraw up to ${(available / 100).toFixed(2)} ${current.balance.currency} right now.`,
        );
      }
      // Goes to the bank account on the platform's own Stripe account.
      const payout = await stripe().payouts.create(
        {
          amount: input.amountMinor,
          currency: current.balance.currency.toLowerCase(),
          method: input.method,
          metadata: { scope: "platform", requested_by: actor.id },
        },
        { idempotencyKey: `platform-payout-${input.idempotencyKey}` },
      );
      const recorded = await serviceClient().rpc("ticketing_record_payout", {
        p_payout: {
          ...payoutRecord(payout),
          scope: "platform",
          requestedBy: actor.id,
          idempotencyKey: input.idempotencyKey,
        },
      });
      if (recorded.error) throw recorded.error;
    }

    return json(await snapshot(user, input.from, input.to));
  } catch (error) {
    return stripeErrorResponse(error) ?? errorResponse(error);
  }
});
