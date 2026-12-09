// @ts-nocheck -- ported prototype code; strict types pending
import { MockTicketingService } from "./MockTicketingService";
import { SupabaseTicketingService } from "./SupabaseTicketingService";
import type { TicketingService } from "./TicketingService";
import { hasSupabaseConfig } from "../integrations/supabase/client";
import { resolveTicketingDataMode } from "../demo/demoMode";
import { clearMockSnapshot } from "./mockStore";

let singleton: TicketingService | null = null;

export function getTicketingService(): TicketingService {
  if (singleton) return singleton;
  const mode = resolveTicketingDataMode(hasSupabaseConfig);
  // Once the global demo is switched off, its fake browser data is ignored and removed on
  // the next visit. This never touches Supabase.
  if (mode === "supabase") void clearMockSnapshot().catch(() => undefined);
  singleton = mode === "supabase" ? SupabaseTicketingService.create() : new MockTicketingService();
  return singleton;
}

export type {
  CheckoutResult,
  ScanOutcome,
  TicketingService,
  TicketingSnapshot,
} from "./TicketingService";
