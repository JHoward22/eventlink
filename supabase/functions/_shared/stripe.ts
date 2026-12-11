import Stripe from "npm:stripe@17.7.0";
import { json } from "./http.ts";
import { connectModeFrom, type ConnectMode } from "./stripeParams.ts";

/** How connected accounts are made (the STRIPE_CONNECT_MODE secret; see stripeParams.ts). */
export function connectMode(): ConnectMode {
  return connectModeFrom(Deno.env.get("STRIPE_CONNECT_MODE"));
}

/** Pinned so a Stripe dashboard upgrade never changes payloads under us. Matches stripe@17.7.0. */
export const STRIPE_API_VERSION = "2025-02-24.acacia";

export class StripeNotConfiguredError extends Error {
  constructor() {
    super("Stripe isn't set up yet. Add STRIPE_SECRET_KEY to the Supabase secrets.");
  }
}

let cached: Stripe | null = null;

export function stripeConfigured() {
  return Boolean(Deno.env.get("STRIPE_SECRET_KEY"));
}

export function stripe(): Stripe {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new StripeNotConfiguredError();
  cached ??= new Stripe(key, {
    apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion,
    httpClient: Stripe.createFetchHttpClient(),
    maxNetworkRetries: 2,
    appInfo: { name: "eventlink" },
  });
  return cached;
}

export const stripeCrypto = Stripe.createSubtleCryptoProvider();

/** "test" or "live" from the key itself, so a test key can never run in live mode (or the reverse). */
export function stripeKeyMode(): "test" | "live" | null {
  const key = Deno.env.get("STRIPE_SECRET_KEY") || "";
  if (/^(sk|rk)_test_/.test(key)) return "test";
  if (/^(sk|rk)_live_/.test(key)) return "live";
  return null;
}

export function assertModeMatches(mode: string) {
  if (mode === "off") throw new Error("Card payments are switched off.");
  const keyMode = stripeKeyMode();
  if (!keyMode) throw new StripeNotConfiguredError();
  if (keyMode !== mode) {
    throw new Error(
      `The Stripe key is a ${keyMode} key but payments are set to ${mode} mode. Change one so they match.`,
    );
  }
}

/** Stripe and setup errors become clear JSON; anything else falls through to errorResponse. */
export function stripeErrorResponse(error: unknown): Response | null {
  if (error instanceof StripeNotConfiguredError) return json({ error: error.message }, 503);
  if (error instanceof Stripe.errors.StripeError) {
    const status =
      error.type === "StripeCardError"
        ? 402
        : error.statusCode && error.statusCode < 500
          ? 400
          : 502;
    return json({ error: error.message || "Stripe declined the request." }, status);
  }
  return null;
}

/** Only redirect buyers back to our own app. */
export function safeAppUrl(candidate: string, request: Request) {
  const allowed = new Set<string>();
  for (const value of (Deno.env.get("TICKETING_PUBLIC_APP_URL") || "").split(",")) {
    try {
      if (value.trim()) allowed.add(new URL(value.trim()).origin);
    } catch {
      // ignore malformed entries
    }
  }
  const origin = request.headers.get("origin");
  if (!allowed.size && origin) allowed.add(origin);
  const url = new URL(candidate);
  if (!allowed.has(url.origin)) throw new Error("Return address is not allowed");
  return url.toString();
}

export const withQuery = (url: string, query: string) =>
  `${url}${url.includes("?") ? "&" : "?"}${query}`;

export type { Stripe };
