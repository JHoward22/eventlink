// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import type {
  AuditEvent,
  AutomationRule,
  Campaign,
  Conversation,
  CrewMember,
  Customer,
  Event,
  GHLConfig,
  Message,
  Notification,
  Order,
  Payout,
  ProviderState,
  ScanEvent,
  SecurityConfig,
  TicketRecord
} from '../types';
import type { CheckoutInput, DirectMessageInput, ScanInput, VipInquiryInput } from '../domain/contracts';

export interface TicketingSnapshot {
  version: number;
  events: Event[];
  customers: Customer[];
  tickets: TicketRecord[];
  orders: Order[];
  campaigns: Campaign[];
  automations: AutomationRule[];
  payouts: Payout[];
  crew: CrewMember[];
  messages: Message[];
  conversations: Conversation[];
  notifications: Notification[];
  auditEvents: AuditEvent[];
  scanEvents: ScanEvent[];
  ghlConfig: GHLConfig;
  securityConfig: SecurityConfig;
  providerState: ProviderState;
  availableBalance: number;
}

export interface CheckoutResult {
  snapshot: TicketingSnapshot;
  tickets: TicketRecord[];
  order: Order;
}

export interface ScanOutcome {
  status: 'success' | 'error';
  title: string;
  subtitle: string;
  ticket?: TicketRecord;
  provisional?: boolean;
}

export interface TicketingService {
  readonly mode: 'mock' | 'supabase';
  bootstrap(): Promise<TicketingSnapshot>;
  resetDemo(): Promise<TicketingSnapshot>;
  createEvent(event: Event): Promise<TicketingSnapshot>;
  updateEvent(event: Event): Promise<TicketingSnapshot>;
  deleteEvent(id: string): Promise<TicketingSnapshot>;
  checkout(input: CheckoutInput): Promise<CheckoutResult>;
  submitVipInquiry(input: VipInquiryInput): Promise<TicketingSnapshot>;
  scan(input: ScanInput): Promise<{ snapshot: TicketingSnapshot; outcome: ScanOutcome }>;
  reconcileOfflineScans(): Promise<{ snapshot: TicketingSnapshot; confirmed: number; conflicts: number }>;
  reverseCheckIn(ticketId: string): Promise<TicketingSnapshot>;
  issueWalkUp(input: {
    eventId: string;
    customerName: string;
    customerPhone: string;
    tierName: string;
    quantity: number;
    pricePaid: number;
    isComp: boolean;
  }): Promise<{ snapshot: TicketingSnapshot; ticket: TicketRecord }>;
  addCustomer(customer: Customer): Promise<TicketingSnapshot>;
  updateCustomer(customer: Customer): Promise<TicketingSnapshot>;
  messageCustomer(customerId: string, message: DirectMessageInput): Promise<TicketingSnapshot>;
  bulkCustomers(input: {
    customerIds: string[];
    action: 'add-tag' | 'sync-ghl' | 'set-stage';
    tag?: string;
    lifecycleStage?: Customer['lifecycleStage'];
  }): Promise<TicketingSnapshot>;
  createCampaign(campaign: Campaign): Promise<TicketingSnapshot>;
  dispatchCampaign(id: string): Promise<TicketingSnapshot>;
  deleteCampaign(id: string): Promise<TicketingSnapshot>;
  toggleAutomation(id: string): Promise<TicketingSnapshot>;
  updateAutomation(id: string, patch: Partial<AutomationRule>): Promise<TicketingSnapshot>;
  createAutomation(rule: Omit<AutomationRule, 'id' | 'sentCount'>): Promise<TicketingSnapshot>;
  deleteAutomation(id: string): Promise<TicketingSnapshot>;
  initiatePayout(method: 'Standard' | 'Instant'): Promise<TicketingSnapshot>;
  addCrew(member: { name: string; role: string; phone: string }): Promise<TicketingSnapshot>;
  removeCrew(id: string): Promise<TicketingSnapshot>;
  markNotificationsRead(): Promise<TicketingSnapshot>;
  sendStaffMessage(message: Message): Promise<TicketingSnapshot>;
  updateSecurityConfig(config: Partial<SecurityConfig>): Promise<TicketingSnapshot>;
  updateGhlConfig(config: Partial<GHLConfig>): Promise<TicketingSnapshot>;
  syncContacts(): Promise<TicketingSnapshot>;
}

