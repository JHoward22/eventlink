// @ts-nocheck -- ported prototype code; strict types pending
import { MockTicketingService } from "./MockTicketingService";
import { SupabaseTicketingService } from "./SupabaseTicketingService";
import type { TicketingService } from "./TicketingService";
import { hasSupabaseConfig } from "../integrations/supabase/client";

let singleton: TicketingService | null = null;

export function getTicketingService(): TicketingService {
  if (singleton) return singleton;
  const mode = import.meta.env.VITE_DATA_MODE || (hasSupabaseConfig ? "supabase" : "mock");
  singleton = mode === "supabase" ? SupabaseTicketingService.create() : new MockTicketingService();
  return singleton;
}

export type {
  CheckoutResult,
  ScanOutcome,
  TicketingService,
  TicketingSnapshot,
} from "./TicketingService";
