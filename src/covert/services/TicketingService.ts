// @ts-nocheck -- ported prototype code; strict types pending
import type {
  AuditEvent,
  AutomationRule,
  Campaign,
  CancellationRequest,
  Conversation,
  CrewMember,
  Customer,
  Event,
  GHLConfig,
  Message,
  Notification,
  Order,
  OperationalStatus,
  Payout,
  ProviderState,
  RefundRecord,
  ScanEvent,
  ScannerDevice,
  ScannerAssignment,
  SecurityConfig,
  TicketRecord,
} from "../types";
import type {
  CheckoutInput,
  DirectMessageInput,
  ScanInput,
  VipInquiryInput,
} from "../domain/contracts";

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
  scannerDevices: ScannerDevice[];
  scannerAssignments: ScannerAssignment[];
  operationalStatus: OperationalStatus[];
  cancellationRequests: CancellationRequest[];
  refunds: RefundRecord[];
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
  status: "success" | "error";
  title: string;
  subtitle: string;
  ticket?: TicketRecord;
  provisional?: boolean;
}

export interface TicketingService {
  readonly mode: "mock" | "supabase";
  bootstrap(): Promise<TicketingSnapshot>;
  refreshEventData(): Promise<TicketingSnapshot>;
  subscribeEventSignals(eventIds: string[], onSignal: (eventId: string) => void): () => void;
  resetDemo(): Promise<TicketingSnapshot>;
  createEvent(event: Event): Promise<TicketingSnapshot>;
  updateEvent(event: Event): Promise<TicketingSnapshot>;
  deleteEvent(id: string): Promise<TicketingSnapshot>;
  checkout(input: CheckoutInput): Promise<CheckoutResult>;
  unlockEvent(eventId: string, accessCode: string): Promise<TicketingSnapshot>;
  claimOrder(token: string): Promise<TicketingSnapshot>;
  requestCancellation(input: {
    orderId: string;
    reason: string;
  }): Promise<{ snapshot: TicketingSnapshot; requestId: string }>;
  resolveCancellation(input: {
    requestId: string;
    approve: boolean;
    note?: string;
  }): Promise<TicketingSnapshot>;
  requestRefund(input: {
    orderId: string;
    amount: number;
    reason: string;
  }): Promise<{ snapshot: TicketingSnapshot; refundId: string }>;
  submitVipInquiry(input: VipInquiryInput): Promise<TicketingSnapshot>;
  scan(input: ScanInput): Promise<{ snapshot: TicketingSnapshot; outcome: ScanOutcome }>;
  reconcileOfflineScans(): Promise<{
    snapshot: TicketingSnapshot;
    confirmed: number;
    conflicts: number;
  }>;
  reverseCheckIn(ticketId: string): Promise<TicketingSnapshot>;
  revokeScannerDevice(deviceId: string): Promise<TicketingSnapshot>;
  setScannerAssignment(input: {
    eventId: string;
    userId: string;
    active: boolean;
    validFrom?: string;
    validUntil?: string;
  }): Promise<TicketingSnapshot>;
  issueWalkUp(input: {
    eventId: string;
    productId: string;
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
    action: "add-tag" | "sync-ghl" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }): Promise<TicketingSnapshot>;
  createCampaign(campaign: Campaign): Promise<TicketingSnapshot>;
  dispatchCampaign(id: string): Promise<TicketingSnapshot>;
  deleteCampaign(id: string): Promise<TicketingSnapshot>;
  toggleAutomation(id: string): Promise<TicketingSnapshot>;
  updateAutomation(id: string, patch: Partial<AutomationRule>): Promise<TicketingSnapshot>;
  createAutomation(rule: Omit<AutomationRule, "id" | "sentCount">): Promise<TicketingSnapshot>;
  deleteAutomation(id: string): Promise<TicketingSnapshot>;
  initiatePayout(method: "Standard" | "Instant"): Promise<TicketingSnapshot>;
  addCrew(member: { name: string; role: string; phone: string }): Promise<TicketingSnapshot>;
  removeCrew(id: string): Promise<TicketingSnapshot>;
  markNotificationsRead(): Promise<TicketingSnapshot>;
  sendStaffMessage(message: Message): Promise<TicketingSnapshot>;
  updateSecurityConfig(config: Partial<SecurityConfig>): Promise<TicketingSnapshot>;
  updateGhlConfig(config: Partial<GHLConfig>): Promise<TicketingSnapshot>;
  syncContacts(): Promise<TicketingSnapshot>;
}
