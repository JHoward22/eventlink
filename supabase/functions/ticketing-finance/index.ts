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
  safeAppUrl,
  stripe,
  stripeConfigured,
  stripeErrorResponse,
  stripeKeyMode,
  withQuery,
  type Stripe,
} from "../_shared/stripe.ts";
import { accountFields, balanceFor, payoutRecord } from "../_shared/payments.ts";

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
  };
  let account = await loadAccount(admin, org);
  let missing = false;
  let balance = {
    availableMinor: 0,
    pendingMinor: 0,
    instantAvailableMinor: 0,
    currency: account?.default_currency || settings.currency,
  };

  if (account && canUseStripe(settings.stripe_mode)) {
    try {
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
    },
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
    const existing = await loadAccount(admin, org);

    if (input.action === "onboard") {
      const returnUrl = safeAppUrl(input.returnUrl, request);
      let account: Stripe.Account | null = null;
      if (existing) {
        try {
          account = await stripe().accounts.retrieve(existing.stripe_account);
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
      }
      if (!account) {
        const { data: organization } = await admin
          .from("organizations")
          .select("name")
          .eq("id", org)
          .maybeSingle();
        account = await stripe().accounts.create(
          {
            type: "express",
            email: user.email || undefined,
            capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
            business_profile: organization?.name ? { name: organization.name } : undefined,
            // Money stays in the balance until the promoter presses Withdraw.
            settings: { payouts: { schedule: { interval: "manual" } } },
            metadata: { organization_id: org },
          },
          { idempotencyKey: `acct-${org}-${stripeKeyMode()}` },
        );
      }
      await saveAccount(admin, org, account);
      const link = await stripe().accountLinks.create({
        account: account.id,
        type: "account_onboarding",
        refresh_url: withQuery(returnUrl, "onboarding=refresh"),
        return_url: withQuery(returnUrl, "onboarding=return"),
      });
      return json({ url: link.url });
    }

    if (!existing) throw new Error("Connect a Stripe account first.");

    if (input.action === "manage") {
      if (!existing.details_submitted)
        throw new Error("Finish setting up your Stripe account first.");
      const link = await stripe().accounts.createLoginLink(existing.stripe_account);
      return json({ url: link.url });
    }

    // Withdraw.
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
