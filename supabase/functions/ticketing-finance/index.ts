import { z } from "https://esm.sh/zod@4";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  authenticatedClient,
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  requestedOrg,
  serviceClient,
} from "../_shared/http.ts";
import {
  assertModeMatches,
  connectMode,
  safeAppUrl,
  stripe,
  stripeConfigured,
  stripeErrorResponse,
  stripeKeyMode,
  withQuery,
  type Stripe,
} from "../_shared/stripe.ts";
import {
  accountFields,
  balanceFor,
  fulfillTextPurchase,
  payoutRecord,
  stageEvidence,
} from "../_shared/payments.ts";
import {
  connectAccountParams,
  instantPayoutFeeMinor,
  statementDescriptorSuffixFor,
  textPackCheckoutParams,
} from "../_shared/stripeParams.ts";

const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("overview") }),
  z.object({ action: z.literal("onboard"), returnUrl: z.string().url().max(500) }),
  z.object({ action: z.literal("manage") }),
  z.object({
    action: z.literal("payout"),
    amountMinor: z.number().int().min(100),
    method: z.enum(["standard", "instant"]).default("standard"),
    idempotencyKey: z.string().min(16).max(200),
  }),
  // Finances › Disputes: the promoter submits EventLink's evidence draft (with their note).
  z.object({
    action: z.literal("submit_dispute"),
    disputeId: z.string().uuid(),
    note: z.string().max(5000).default(""),
  }),
  // Campaigns › Buy more texts: pay EventLink by card for the number of texts wanted.
  z.object({
    action: z.literal("buy_texts"),
    segments: z.number().int().min(500).max(1000000),
    returnUrl: z.string().url().max(500),
  }),
  // Back from Stripe: add the texts now if the webhook hasn't yet.
  z.object({ action: z.literal("texts_status"), sessionId: z.string().min(8).max(200) }),
]);

type PayoutAccountRow = {
  organization_id: string;
  stripe_account: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requirements_due: string[];
  disabled_reason: string | null;
  default_currency: string;
  bank_name: string | null;
  bank_last4: string | null;
  instant_eligible: boolean;
  statement_descriptor_suffix: string | null;
  disconnected_at: string | null;
};

const isMissing = (error: unknown) =>
  (error as { code?: string; statusCode?: number })?.code === "resource_missing" ||
  (error as { statusCode?: number })?.statusCode === 404;

async function loadAccount(admin: SupabaseClient, org: string) {
  const { data, error } = await admin
    .from("ticketing_payout_accounts")
    .select("*")
    .eq("organization_id", org)
    .maybeSingle();
  if (error) throw error;
  return data as PayoutAccountRow | null;
}

async function saveAccount(admin: SupabaseClient, org: string, account: Stripe.Account) {
  const { data, error } = await admin.rpc("ticketing_upsert_payout_account", {
    p_org: org,
    p_account: account.id,
    p_fields: accountFields(account),
  });
  if (error) throw error;
  return data as PayoutAccountRow;
}

async function organizationName(admin: SupabaseClient, org: string) {
  const { data, error } = await admin.from("organizations").select("name").eq("id", org).single();
  if (error) throw error;
  return String(data.name);
}

async function syncStatementDescriptor(
  admin: SupabaseClient,
  org: string,
  accountId: string,
  knownSuffix: string | null,
) {
  const name = await organizationName(admin, org);
  const suffix = statementDescriptorSuffixFor(name);
  if (knownSuffix === suffix) return suffix;
  await stripe().accounts.update(accountId, {
    business_profile: { name },
    settings: {
      card_payments: { statement_descriptor_prefix: "EVENTLINK" },
      payments: { statement_descriptor: "EVENTLINK" },
    },
  });
  const { error } = await admin
    .from("ticketing_payout_accounts")
    .update({ statement_descriptor_suffix: suffix })
    .eq("organization_id", org)
    .eq("stripe_account", accountId);
  if (error) throw error;
  return suffix;
}

function canUseStripe(mode: string) {
  return stripeConfigured() && mode !== "off" && stripeKeyMode() === mode;
}

async function overview(admin: SupabaseClient, org: string) {
  const [settingsResult, overrideResult, payoutsResult] = await Promise.all([
    admin.from("ticketing_platform_settings").select("*").eq("id", true).single(),
    admin
      .from("ticketing_settings")
      .select("service_fee_bps_override")
      .eq("organization_id", org)
      .maybeSingle(),
    admin
      .from("ticketing_payouts")
      .select("id,amount_minor,currency,method,status,arrival_date,failure_message,created_at")
      .eq("organization_id", org)
      .order("created_at", { ascending: false })
      .limit(25),
  ]);
  if (settingsResult.error) throw settingsResult.error;
  if (payoutsResult.error) throw payoutsResult.error;
  const settings = settingsResult.data as {
    service_fee_bps: number;
    service_fee_fixed_minor: number;
    service_fee_cap_minor: number | null;
    currency: string;
    stripe_mode: "off" | "test" | "live";
    platform_fee_share_bps: number;
    stripe_fee_estimate_bps: number;
    stripe_fee_estimate_fixed_minor: number;
    instant_payout_fee_bps: number;
    instant_payout_fee_min_minor: number;
    instant_payout_pass_through: boolean;
  };
  let account = await loadAccount(admin, org);
  if (account?.disconnected_at) account = null;
  let missing = false;
  let balance = {
    availableMinor: 0,
    pendingMinor: 0,
    instantAvailableMinor: 0,
    currency: account?.default_currency || settings.currency,
  };

  if (account && canUseStripe(settings.stripe_mode)) {
    try {
      await syncStatementDescriptor(
        admin,
        org,
        account.stripe_account,
        account.statement_descriptor_suffix,
      );
      // Webhooks keep this current, but reading it here means the page is right even if one was missed.
      account = await saveAccount(
        admin,
        org,
        await stripe().accounts.retrieve(account.stripe_account),
      );
      balance = balanceFor(
        await stripe().balance.retrieve({}, { stripeAccount: account.stripe_account }),
        account.default_currency || settings.currency,
      );
    } catch (error) {
      // An account made with test keys does not exist in live mode (or the reverse).
      if (!isMissing(error)) throw error;
      missing = true;
    }
  }

  const status =
    !account || missing
      ? "not_connected"
      : !account.details_submitted
        ? "onboarding"
        : !account.charges_enabled || !account.payouts_enabled
          ? "restricted"
          : "ready";

  return {
    stripeMode: settings.stripe_mode,
    configured: canUseStripe(settings.stripe_mode),
    account: {
      status,
      stripeAccount: missing ? null : (account?.stripe_account ?? null),
      chargesEnabled: !missing && Boolean(account?.charges_enabled),
      payoutsEnabled: !missing && Boolean(account?.payouts_enabled),
      detailsSubmitted: !missing && Boolean(account?.details_submitted),
      requirementsDue: missing ? [] : (account?.requirements_due || []).map(String),
      disabledReason: missing ? null : (account?.disabled_reason ?? null),
      bankName: missing ? null : (account?.bank_name ?? null),
      bankLast4: missing ? null : (account?.bank_last4 ?? null),
      instantEligible: !missing && Boolean(account?.instant_eligible),
      currency: account?.default_currency || settings.currency,
    },
    balance,
    payouts: payoutsResult.data || [],
    fee: {
      bps: overrideResult.data?.service_fee_bps_override ?? settings.service_fee_bps,
      fixedMinor: settings.service_fee_fixed_minor,
      capMinor: settings.service_fee_cap_minor,
      // How each order's money splits (direct charges on the promoter's own account).
      shareBps: settings.platform_fee_share_bps,
      stripeBps: settings.stripe_fee_estimate_bps,
      stripeFixedMinor: Number(settings.stripe_fee_estimate_fixed_minor),
      instantBps: settings.instant_payout_fee_bps,
      instantMinMinor: Number(settings.instant_payout_fee_min_minor),
      instantPassThrough: settings.instant_payout_pass_through,
    },
    // Standard accounts manage payouts in their own Stripe dashboard.
    payoutsInEventLink: connectMode() === "express_stripe_liability",
  };
}

async function stripeMode(admin: SupabaseClient) {
  const { data, error } = await admin
    .from("ticketing_platform_settings")
    .select("stripe_mode")
    .eq("id", true)
    .single();
  if (error) throw error;
  return data.stripe_mode as string;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    // Only someone with the finance capability (organization owner/admin) gets an organization back.
    const orgResult = await authenticatedClient(request).rpc("ticketing_finance_org", {
      p_org: requestedOrg(request),
    });
    if (orgResult.error) throw orgResult.error;
    const org = orgResult.data as string | null;
    if (!org) throw new Error("Access denied");
    const admin = serviceClient();

    if (input.action === "overview") return json(await overview(admin, org));

    assertModeMatches(await stripeMode(admin));

    if (input.action === "buy_texts") {
      // A card payment to EventLink's own Stripe account; the texts are added once it's paid.
      const created = await admin.rpc("ticketing_create_sms_purchase", {
        p_org: org,
        p_segments: input.segments,
        p_requested_by: user.id,
      });
      if (created.error) throw new Error(created.error.message);
      const purchase = created.data as {
        purchaseId: string;
        segments: number;
        amountMinor: number;
        currency: string;
      };
      const returnUrl = safeAppUrl(input.returnUrl, request);
      const session = await stripe().checkout.sessions.create(
        textPackCheckoutParams(
          { ...purchase, organizationId: org, email: user.email },
          {
            successUrl: withQuery(returnUrl, "texts=success&session_id={CHECKOUT_SESSION_ID}"),
            cancelUrl: withQuery(returnUrl, "texts=cancelled"),
          },
          Math.floor(Date.now() / 1000),
        ),
        { idempotencyKey: `texts-${purchase.purchaseId}` },
      );
      const attached = await admin.rpc("ticketing_attach_sms_purchase_session", {
        p_purchase: purchase.purchaseId,
        p_session: session.id,
      });
      if (attached.error) throw new Error(attached.error.message);
      return json({ redirectUrl: session.url });
    }

    if (input.action === "texts_status") {
      // Only this organization's purchases.
      const { data: purchase, error } = await admin
        .from("ticketing_sms_purchases")
        .select("id,status,segments")
        .eq("provider_session", input.sessionId)
        .eq("organization_id", org)
        .maybeSingle();
      if (error) throw error;
      if (!purchase) throw new Error("Access denied");
      if (purchase.status === "paid") return json({ status: "paid", segments: purchase.segments });
      const session = await stripe().checkout.sessions.retrieve(input.sessionId);
      const result = await fulfillTextPurchase(admin, session);
      return json({
        status: result.status === "confirmed" ? "paid" : "pending",
        segments: purchase.segments,
      });
    }

    if (input.action === "submit_dispute") {
      // Only this organization's disputes, and only once.
      const { data: dispute, error } = await admin
        .from("ticketing_disputes")
        .select(
          "id,provider_dispute_ref,stripe_account,evidence_submitted_at,evidence_due_by,status",
        )
        .eq("id", input.disputeId)
        .eq("organization_id", org)
        .maybeSingle();
      if (error) throw error;
      if (!dispute) throw new Error("Access denied");
      if (dispute.evidence_submitted_at) throw new Error("This evidence was already submitted.");
      if (dispute.evidence_due_by && new Date(dispute.evidence_due_by).getTime() < Date.now()) {
        throw new Error("The deadline for this dispute has passed.");
      }
      await stageEvidence(
        admin,
        dispute.id,
        dispute.provider_dispute_ref,
        dispute.stripe_account,
        true,
        user.id,
        input.note.trim(),
      );
      return json({ submitted: true });
    }

    const loaded = await loadAccount(admin, org);
    // A promoter who disconnected their account starts again with a new one.
    const existing = loaded?.disconnected_at ? null : loaded;
    const mode = connectMode();

    if (input.action === "onboard") {
      const returnUrl = safeAppUrl(input.returnUrl, request);
      const name = await organizationName(admin, org);
      let account: Stripe.Account | null = null;
      if (existing) {
        try {
          account = await stripe().accounts.retrieve(existing.stripe_account);
          await syncStatementDescriptor(
            admin,
            org,
            existing.stripe_account,
            existing.statement_descriptor_suffix,
          );
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
      }
      if (!account) {
        account = await stripe().accounts.create(
          connectAccountParams(mode, {
            email: user.email,
            organizationName: name,
            organizationId: org,
          }),
          {
            idempotencyKey: `acct-${org}-${stripeKeyMode()}-${mode}-${loaded?.disconnected_at ?? "first"}`,
          },
        );
      }
      await saveAccount(admin, org, account);
      await syncStatementDescriptor(
        admin,
        org,
        account.id,
        existing ? existing.statement_descriptor_suffix : null,
      );
      const link = await stripe().accountLinks.create({
        account: account.id,
        type: "account_onboarding",
        refresh_url: withQuery(returnUrl, "onboarding=refresh"),
        return_url: withQuery(returnUrl, "onboarding=return"),
      });
      return json({ url: link.url });
    }

    if (!existing) throw new Error("Connect a Stripe account first.");

    await syncStatementDescriptor(
      admin,
      org,
      existing.stripe_account,
      existing.statement_descriptor_suffix,
    );

    if (input.action === "manage") {
      if (!existing.details_submitted)
        throw new Error("Finish setting up your Stripe account first.");
      // Standard accounts use the full Stripe dashboard; Express accounts get a login link.
      if (mode === "standard") return json({ url: "https://dashboard.stripe.com/" });
      const link = await stripe().accounts.createLoginLink(existing.stripe_account);
      return json({ url: link.url });
    }

    // Withdraw.
    if (mode === "standard") {
      throw new Error("Withdraw from your own Stripe dashboard (Manage opens it).");
    }
    const account = await saveAccount(
      admin,
      org,
      await stripe().accounts.retrieve(existing.stripe_account),
    );
    if (!account.payouts_enabled)
      throw new Error("Payouts are paused on your Stripe account. Open Manage to fix it.");
    if (input.method === "instant" && !account.instant_eligible) {
      throw new Error("Instant payouts need a debit card or eligible bank on your Stripe account.");
    }
    const currency = account.default_currency || "USD";
    const balance = balanceFor(
      await stripe().balance.retrieve({}, { stripeAccount: account.stripe_account }),
      currency,
    );
    const available =
      input.method === "instant" ? balance.instantAvailableMinor : balance.availableMinor;
    if (input.amountMinor > available) {
      throw new Error(
        `You can withdraw up to ${(available / 100).toFixed(2)} ${currency} right now.`,
      );
    }
    if (input.method === "instant") {
      // Stripe's instant payout cost is passed on at cost from the balance once the payout lands.
      const { data: fees, error: feesError } = await admin
        .from("ticketing_platform_settings")
        .select("instant_payout_fee_bps,instant_payout_fee_min_minor,instant_payout_pass_through")
        .eq("id", true)
        .single();
      if (feesError) throw feesError;
      const cost = fees.instant_payout_pass_through
        ? instantPayoutFeeMinor(
            {
              instantBps: fees.instant_payout_fee_bps,
              instantMinMinor: Number(fees.instant_payout_fee_min_minor),
            },
            input.amountMinor,
          )
        : 0;
      if (input.amountMinor + cost > balance.availableMinor) {
        throw new Error(
          `Leave ${(cost / 100).toFixed(2)} ${currency} in your balance for Stripe's instant payout fee.`,
        );
      }
    }
    const payout = await stripe().payouts.create(
      {
        amount: input.amountMinor,
        currency: currency.toLowerCase(),
        method: input.method,
        metadata: { organization_id: org, requested_by: user.id },
      },
      {
        stripeAccount: account.stripe_account,
        idempotencyKey: `payout-${org}-${input.idempotencyKey}`,
      },
    );
    const recorded = await admin.rpc("ticketing_record_payout", {
      p_payout: {
        ...payoutRecord(payout),
        scope: "organization",
        organizationId: org,
        requestedBy: user.id,
        idempotencyKey: input.idempotencyKey,
      },
    });
    if (recorded.error) throw recorded.error;
    return json(await overview(admin, org));
  } catch (error) {
    return stripeErrorResponse(error) ?? errorResponse(error);
  }
});
