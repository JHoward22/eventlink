import { z } from "https://esm.sh/zod@4";
import {
  authenticatedClient,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import {
  assertModeMatches,
  safeAppUrl,
  stripe,
  stripeErrorResponse,
  withQuery,
} from "../_shared/stripe.ts";
import { fulfillCheckoutSession } from "../_shared/payments.ts";
import { checkoutSessionParams, type PreparedOrder } from "../_shared/stripeParams.ts";

const customerSchema = z.object({
  name: z.string().min(1).max(200),
  email: z.string().email().max(320),
  phone: z.string().max(50).default(""),
  marketingConsent: z
    .object({ email: z.boolean(), sms: z.boolean() })
    .default({ email: false, sms: false }),
});

const inputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reserve"),
    eventId: z.string().min(1),
    items: z
      .array(
        z.object({
          productId: z.string().uuid(),
          quantity: z.number().int().min(1).max(100),
        }),
      )
      .min(1)
      .max(20),
    idempotencyKey: z.string().min(16).max(200),
    holdMinutes: z.number().int().min(2).max(30).default(12),
    accessCode: z.string().trim().max(40).optional(),
    promoCode: z.string().trim().max(40).optional(),
    // The tracking link (?ref=) the buyer arrived through, if any.
    trackingRef: z.string().trim().max(40).optional(),
  }),
  z.object({
    action: z.literal("unlock"),
    publicSlug: z.string().min(1).max(180),
    accessCode: z.string().trim().min(3).max(40),
  }),
  z.object({
    action: z.literal("finalize-free"),
    holdId: z.string().uuid(),
    idempotencyKey: z.string().min(16).max(200),
    customer: customerSchema,
    buyerTermsVersion: z.string().min(1).max(80),
  }),
  z.object({
    action: z.literal("create-provider-checkout"),
    holdId: z.string().uuid(),
    idempotencyKey: z.string().min(16).max(200),
    customer: customerSchema,
    buyerTermsVersion: z.string().min(1).max(80),
    returnUrl: z.string().url().max(500),
    cancelUrl: z.string().url().max(500),
  }),
  z.object({
    action: z.literal("checkout-status"),
    sessionId: z.string().min(8).max(200),
    idempotencyKey: z.string().min(16).max(200),
  }),
]);

const hex = (bytes: Uint8Array) =>
  Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const input = inputSchema.parse(await request.json());
    const admin = serviceClient();
    const salt = Deno.env.get("TICKETING_RATE_LIMIT_SALT") || "";
    if (salt.length < 32) throw new Error("Checkout rate limiting is not configured");
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const address = request.headers.get("cf-connecting-ip") || forwarded || "unknown";
    const scope = `${input.action}:${address}:${salt}`;
    const scopeHash = hex(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope))),
    );
    const limit = await admin.rpc("ticketing_consume_rate_limit", {
      p_scope_hash: scopeHash,
      p_max_requests:
        input.action === "reserve" ? 30 : input.action === "checkout-status" ? 60 : 20,
      p_window_seconds: 60,
    });
    if (limit.error) throw limit.error;
    if (!limit.data) return json({ error: "Too many checkout requests. Try again shortly." }, 429);
    const userResult = await authenticatedClient(request).auth.getUser();
    const actor = userResult.data.user || null;
    const actorId = actor?.id || null;
    if (input.action === "unlock") {
      const result = await admin.rpc("ticketing_public_catalog_with_access", {
        p_slug: input.publicSlug,
        p_access_code: input.accessCode,
      });
      if (result.error) throw result.error;
      return json(result.data || []);
    }
    if (input.action === "reserve") {
      const result = await admin.rpc("ticketing_reserve_inventory", {
        p_event_id: input.eventId,
        p_items: input.items,
        p_idempotency_key: input.idempotencyKey,
        p_hold_minutes: input.holdMinutes,
        p_auth_user_id: actorId,
        p_access_code: input.accessCode || null,
        p_promo_code: input.promoCode || null,
      });
      if (result.error) throw result.error;
      const holdId = (result.data as { holdId?: string } | null)?.holdId;
      if (input.trackingRef && holdId) {
        // Attribution never blocks a purchase: an unknown or archived code is simply ignored.
        await admin.rpc("ticketing_attach_hold_link", { p_hold: holdId, p_ref: input.trackingRef });
      }
      return json(result.data);
    }
    if (input.action === "create-provider-checkout") {
      const returnUrl = safeAppUrl(input.returnUrl, request);
      const cancelUrl = safeAppUrl(input.cancelUrl, request);
      const prepared = await admin.rpc("ticketing_prepare_paid_checkout", {
        p_hold: input.holdId,
        p_customer: { ...input.customer, buyerTermsVersion: input.buyerTermsVersion },
        p_idempotency_key: input.idempotencyKey,
        p_auth_user_id: actorId,
      });
      if (prepared.error) throw prepared.error;
      const order = prepared.data as PreparedOrder & {
        expiresAt: string;
        stripeAccount: string;
        stripeMode: string;
        existingSession: string | null;
      };
      assertModeMatches(order.stripeMode);
      // A direct charge: the session (and the payment) lives on the promoter's own account.
      const onAccount = { stripeAccount: order.stripeAccount };
      if (order.existingSession) {
        const existing = await stripe().checkout.sessions.retrieve(
          order.existingSession,
          {},
          onAccount,
        );
        if (existing.status === "open" && existing.url) {
          return json({ redirectUrl: existing.url, sessionId: existing.id });
        }
        throw new Error("This checkout already finished. Start again to buy more tickets.");
      }
      const session = await stripe().checkout.sessions.create(
        checkoutSessionParams(
          order,
          {
            successUrl: withQuery(returnUrl, "checkout=success&session_id={CHECKOUT_SESSION_ID}"),
            cancelUrl: withQuery(cancelUrl, "checkout=cancelled"),
          },
          Math.floor(Date.now() / 1000),
        ),
        { ...onAccount, idempotencyKey: `checkout-${order.holdId}-${input.idempotencyKey}` },
      );
      const attached = await admin.rpc("ticketing_attach_checkout_session", {
        p_hold: order.holdId,
        p_session: session.id,
      });
      if (attached.error) throw attached.error;
      return json({ redirectUrl: session.url, sessionId: session.id });
    }
    if (input.action === "checkout-status") {
      const status = await admin.rpc("ticketing_paid_checkout_status", {
        p_session: input.sessionId,
        p_idempotency_key: input.idempotencyKey,
      });
      if (status.error) throw status.error;
      if ((status.data as { status: string }).status !== "pending") return json(status.data);
      // The webhook may be slow or misconfigured; Stripe's own record is just as trustworthy.
      // The session lives on the account of the organization whose hold it paid for.
      const hold = await admin
        .from("ticketing_inventory_holds")
        .select("id")
        .eq("provider_checkout_ref", input.sessionId)
        .maybeSingle();
      if (hold.error || !hold.data) return json(status.data);
      const account = await admin.rpc("ticketing_hold_account", { p_hold: hold.data.id });
      if (account.error || !account.data) return json(status.data);
      const session = await stripe().checkout.sessions.retrieve(
        input.sessionId,
        {},
        { stripeAccount: String(account.data) },
      );
      if (session.status === "complete" && session.payment_status === "paid") {
        await fulfillCheckoutSession(admin, session, String(account.data));
        const again = await admin.rpc("ticketing_paid_checkout_status", {
          p_session: input.sessionId,
          p_idempotency_key: input.idempotencyKey,
        });
        if (again.error) throw again.error;
        return json(again.data);
      }
      return json(status.data);
    }
    const result = await admin.rpc("ticketing_finalize_free_order", {
      p_hold: input.holdId,
      p_customer: { ...input.customer, buyerTermsVersion: input.buyerTermsVersion },
      p_idempotency_key: input.idempotencyKey,
      p_auth_user_id: actorId,
    });
    if (result.error) throw result.error;
    return json(result.data);
  } catch (error) {
    return stripeErrorResponse(error) ?? errorResponse(error);
  }
});
