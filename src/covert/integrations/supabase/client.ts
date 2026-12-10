// @ts-nocheck -- ported prototype code; strict types pending
import { createClient } from "@supabase/supabase-js";
import { isGlobalDemoMode } from "../../demo/demoMode";

// EventLink has its own Supabase project. Its public browser values come only
// from the build environment (Vercel project settings or a local .env); there is
// deliberately no hardcoded fallback, so a missing value fails loudly instead of
// connecting to some other project.
const url = import.meta.env.VITE_SUPABASE_URL?.trim() || "";
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || "";

export const hasSupabaseConfig = Boolean(url && publishableKey);

export function isAllowedDemoSupabaseRequest(input: RequestInfo | URL) {
  const target =
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(target, url || undefined).pathname.startsWith("/auth/v1");
  } catch {
    return false;
  }
}

const authOnlyFetch: typeof fetch = (input, init) => {
  if (!isAllowedDemoSupabaseRequest(input)) {
    return Promise.reject(
      new Error("Blocked non-auth Supabase request while Covert Tickets global demo mode is enabled."),
    );
  }
  return fetch(input, init);
};

export const supabase = hasSupabaseConfig
  ? createClient(url!, publishableKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: "covert-tickets-auth",
      },
      ...(isGlobalDemoMode() ? { global: { fetch: authOnlyFetch } } : {}),
    })
  : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error("Supabase mode requires VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
  }
  return supabase;
}
