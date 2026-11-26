// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import { MockTicketingService } from './MockTicketingService';
import { SupabaseTicketingService } from './SupabaseTicketingService';
import type { TicketingService } from './TicketingService';

let singleton: TicketingService | null = null;

export function getTicketingService(): TicketingService {
  if (singleton) return singleton;
  const mode = import.meta.env.VITE_DATA_MODE || 'mock';
  singleton = mode === 'supabase' ? SupabaseTicketingService.create() : new MockTicketingService();
  return singleton;
}

export type { CheckoutResult, ScanOutcome, TicketingService, TicketingSnapshot } from './TicketingService';

