// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import type { TicketingService } from './TicketingService';

/**
 * Deliberately unimplemented until an isolated Supabase sandbox is approved.
 * UI code depends on TicketingService, never this concrete adapter.
 */
export class SupabaseTicketingService {
  static create(): TicketingService {
    throw new Error(
      'Supabase mode is not connected. Set VITE_DATA_MODE=mock or complete the approved sandbox integration.'
    );
  }
}

