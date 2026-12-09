// @ts-nocheck -- ported prototype code; strict types pending
import { createClient } from "@supabase/supabase-js";
import { isGlobalDemoMode } from "../../demo/demoMode";

// The ticketing app and Covert OS intentionally share this Supabase project.
// These are public browser credentials (not the service-role secret), so the
// app can still connect when Lovable does not inject environment variables for
// a Supabase project already attached to the OS Lovable project.
const SHARED_SUPABASE_URL = "https://dmutcdvqcmchoqqvaftg.supabase.co";
const SHARED_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_g1CwOqH6s9wkT6ukjKDURQ_bSohj1Uq";

const url = import.meta.env.VITE_SUPABASE_URL?.trim() || SHARED_SUPABASE_URL;
const publishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || SHARED_SUPABASE_PUBLISHABLE_KEY;

export const hasSupabaseConfig = Boolean(url && publishableKey);

export function isAllowedDemoSupabaseRequest(input: RequestInfo | URL) {
  const target =
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(target, url).pathname.startsWith("/auth/v1");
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
