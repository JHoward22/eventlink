// @ts-nocheck -- ported prototype code; strict types pending
export type UserRole = "promoter" | "customer" | "door";

export type DataMode = "mock" | "supabase";
export type PaymentProviderState = "not_configured" | "demo" | "test" | "live";

export type EventCategory = "4th Rope Wrestling" | "Westside Gunn" | "Afterparty" | "Pop-Up";

export type TicketProductKind =
  "admission" | "rsvp" | "table" | "deposit" | "comp" | "walk_up" | "addon" | "bundle";
export type TicketProductVisibility = "public" | "code" | "staff" | "hidden";
export type EntitlementKind =
  | "admission"
  | "early_entry"
  | "skip_line"
  | "meet_greet"
  | "vip_area"
  | "open_bar"
  | "merchandise"
  | "chair"
  | "parking"
  | "accessibility"
  | "other";

export interface TicketEntitlement {
  code: string;
  name: string;
  kind: EntitlementKind;
  quantity: number;
}

export interface ReservedUnit {
  label: string;
  partySize: number;
  status?: "available" | "held" | "sold" | "blocked";
}

export interface TicketTier {
  id: string;
  name: string;
  price: number;
  quantity: number;
  sold: number;
  inventoryPoolId?: string;
  purchaseLimit?: number;
  admissionCount?: number;
  releaseName?: string;
  releaseSequence?: number;
  releaseStartAt?: string;
  releaseEndAt?: string;
  releaseLimit?: number;
  kind?: TicketProductKind;
  visibility?: TicketProductVisibility;
  zone?: string;
  description?: string;
  accessibility?: boolean;
  entitlements?: TicketEntitlement[];
  accessCode?: string;
  reservedUnits?: ReservedUnit[];
}

export interface OperationalStatus {
  eventId: string;
  pendingOutbox: number;
  failedOutbox: number;
  expiringHolds: number;
  inventoryViolations: number;
  scanConflicts: number;
  webhookFailures: number;
  providerMismatches: number;
  unresolvedAlerts: number;
}

export interface CancellationRequest {
  id: string;
  orderId: string;
  eventId: string;
  reason: string;
  status: "requested" | "approved" | "declined" | "cancelled";
  createdAt: string;
}

export interface EventPolicy {
  cancellation: string;
  reschedule: string;
  refund: string;
  transfer: string;
  reentry: string;
  age: string;
  accessibility: string;
  feeTaxDisplay: string;
  delivery: string;
}

export interface PromoCode {
  id: string;
  code: string;
  discountType: "percent" | "fixed";
  value: number;
  usageCount: number;
  maxUsage?: number;
  codeKind?: "discount" | "access";
  validFrom?: string;
  validUntil?: string;
  active?: boolean;
}

export interface Message {
  id: string;
  conversationId?: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  timestamp: string;
}

export interface Event {
  id: string;
  name: string;
  category: EventCategory;
  date: string;
  time: string;
  venue: string;
  city: string;
  image: string;
  status: "Draft" | "Live" | "Ended";
  /** Derived from the canonical Covert OS event date; does not change publication state. */
  isPast?: boolean;
  ticketsSold: number;
  revenue: number;
  tiers: TicketTier[];
  checkedIn: number;
  description?: string;
  tableDeposit?: number;
  tableNotes?: string;
  promoCodes?: PromoCode[];
  isRSVPOnly?: boolean;
  requiredFields?: ("email" | "phone")[];
  isTemplate?: boolean;
  ticketingVersion?: number;
  publicSlug?: string;
  salesStartAt?: string;
  salesEndAt?: string;
  ticketingPolicy?: EventPolicy;
}

export interface TicketRecord {
  id: string;
  code: string;
  qrPayload?: string;
  appleWalletUrl?: string;
  googleWalletUrl?: string;
  eventId: string;
  eventName: string;
  tierName: string;
  quantity: number;
  pricePaid: number;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  purchasedAt: string;
  checkedIn: boolean;
  checkedInAt?: string;
  seatOrTable?: string;
  orderId?: string;
  admissionNumber?: number;
  admissionCount?: number;
  status?: "valid" | "revoked" | "refunded";
  syncStatus?: "confirmed" | "offline-pending" | "conflict";
}

export interface OrderLineItem {
  id: string;
  tierId: string;
  tierName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Order {
  id: string;
  eventId: string;
  eventName: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  status: "confirmed" | "cancelled" | "refunded";
  paymentStatus: "free" | "paid" | "demo-paid" | "pending" | "failed" | "refunded";
  channel: "online" | "door" | "comp";
  subtotal: number;
  discount: number;
  serviceFee: number;
  total: number;
  createdAt: string;
  lineItems: OrderLineItem[];
  ticketIds: string[];
}

export interface AuditEvent {
  id: string;
  action: string;
  actor: string;
  subject: string;
  timestamp: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface ScanEvent {
  id: string;
  eventId: string;
  ticketId: string;
  action: "check-in" | "reversal" | "conflict";
  deviceId: string;
  timestamp: string;
  offline: boolean;
}

export interface ProviderState {
  dataMode: DataMode;
  payment: PaymentProviderState;
  email: "mock" | "resend";
  sms: "mock" | "twilio";
  offline: boolean;
}

export interface ScannerDevice {
  id: string;
  userId: string;
  name: string;
  status: "active" | "revoked";
  lastSeenAt?: string;
  revokedAt?: string;
  createdAt: string;
}

export interface ScannerAssignment {
  eventId: string;
  userId: string;
  validFrom?: string;
  validUntil?: string;
}

export interface CustomerCommsEntry {
  id: string;
  channel: "sms" | "email";
  subject?: string;
  message: string;
  sentAt: string;
}

export interface Customer {
  id: string;
  version?: number;
  name: string;
  phone: string;
  email: string;
  city?: string;
  lastEvent: string;
  totalTickets: number;
  tags: string[];
  ltv: number;
  smsOptIn: boolean;
  emailOptIn: boolean;
  ghlSynced: boolean;
  history: { eventId: string; eventName: string; date: string; tickets: number; amount: number }[];
  commsLog?: CustomerCommsEntry[];
  staffNotes?: string;
  tableNumber?: string;
  lifecycleStage?: "Lead" | "Ticket Buyer" | "Repeat Fan" | "VIP";
}

export interface Campaign {
  id: string;
  name: string;
  channel: "sms" | "email" | "both";
  segment: string;
  eventId?: string;
  audienceDefinition?: Record<string, unknown>;
  subject?: string;
  message: string;
  recipientCount: number;
  sentAt: string;
  deliveryRate: string;
  engagementRate: string;
  status: "draft" | "scheduled" | "queued" | "sending" | "sent" | "cancelled" | "failed";
  scheduledFor?: string;
  deliveredCount?: number;
  failedCount?: number;
  version?: number;
  lastError?: string;
}

export type AutomationTrigger =
  | "order_confirmed"
  | "event_published"
  | "inventory_threshold"
  | "before_doors"
  | "event_changed"
  | "event_rescheduled"
  | "event_cancelled"
  | "refund_updated"
  | "after_event";

export interface AutomationRule {
  id: string;
  name: string;
  trigger: string;
  triggerKind: AutomationTrigger;
  delayLabel?: string;
  delaySeconds: number;
  channel: "sms" | "email" | "both";
  enabled: boolean;
  sentCount: number;
  template: string;
  subject?: string;
  eventId?: string;
  conditions?: Record<string, unknown>;
  version?: number;
}

export interface RefundRecord {
  id: string;
  orderId: string;
  eventId: string;
  amount: number;
  reason: string;
  status: "requested" | "processing" | "succeeded" | "failed" | "cancelled";
  providerReference?: string;
  purchaserName: string;
  orderTotal: number;
  orderRefunded: number;
  createdAt: string;
  updatedAt: string;
}

export interface Payout {
  id: string;
  date: string;
  amount: number;
  method: string;
  status: "Pending" | "Paid";
}

export interface CrewMember {
  id: string;
  name: string;
  role: string;
  phone: string;
}

export interface GHLConfig {
  connected: boolean;
  locationId: string;
  autoSyncContacts: boolean;
  syncPurchaseTags: boolean;
  webhookUrl: string;
  liveApiConfigured?: boolean;
}

export interface SecurityConfig {
  requirePin: boolean;
  promoterPin: string;
  doorPin: string;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  isRead: boolean;
  type: "alert" | "info" | "success";
}

export interface Conversation {
  id: string;
  name: string;
  type: "group" | "dm";
  lastMessage?: string;
  timestamp?: string;
  unreadCount: number;
  participants: string[];
}
