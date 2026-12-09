/**
 * Temporary deployment-wide demo switch.
 *
 * true  = Supabase Auth is still required, but every ticketing operation uses the
 *         browser-only MockTicketingService.
 * false = normal Supabase-backed ticketing. After the demo, change only this
 *         value and redeploy.
 */
export const GLOBAL_DEMO_ENABLED = true;

export function isGlobalDemoMode() {
  return GLOBAL_DEMO_ENABLED;
}

export function resolveTicketingDataMode(hasSupabaseConfig: boolean): "mock" | "supabase" {
  if (GLOBAL_DEMO_ENABLED) return "mock";
  const requested = import.meta.env.VITE_DATA_MODE?.trim().toLowerCase();
  if (requested === "mock" || requested === "supabase") return requested;
  return hasSupabaseConfig ? "supabase" : "mock";
}

/** Local VITE_DATA_MODE=mock work remains auth-free; only the global demo is authenticated. */
export function usesSupabaseAuthentication(dataMode: "mock" | "supabase") {
  return GLOBAL_DEMO_ENABLED || dataMode === "supabase";
}
