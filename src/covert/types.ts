// @ts-nocheck -- ported prototype code; strict types pending
export type UserRole = "promoter" | "customer" | "door";

export type DataMode = "mock" | "supabase";
export type PaymentProviderState = "not_configured" | "demo" | "test" | "live";

export type EventCategory =
  | "4th Rope Wrestling"
  | "Concert"
  | "Pop-Up"
  | "General"
  // Older demo values.
  | "Westside Gunn"
  | "Afterparty";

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
  /** Optional details shown to buyers (stored in the perk's metadata). */
  description?: string;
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
  /** Sales paused because Covert OS changed the date, time or venue; publish again after review. */
  pausedForReview?: boolean;
  /** People who opened the public ticket page (one per visitor per day); staff only. */
  pageVisits?: number;
  publicSlug?: string;
  /** "HH:mm" in the event's own timezone (from the Covert OS brief). */
  doorsTime?: string;
  showTime?: string;
  timezone?: string;
  salesStartAt?: string;
  salesEndAt?: string;
  ticketingPolicy?: EventPolicy;
  /** The Covert OS event type (4th Rope, Concert, Pop-up, General). */
  eventType?: "4th Rope" | "Concert" | "Pop-up" | "General";
  /** Show on Explore: false leaves it out of the fan store's lists (its own link still works). */
  listed?: boolean;
  /** The event screen's choices kept with the event: capacity limit and the password code. */
  screenSettings?: { capacityLimit?: number; passwordCode?: string };
  /** The team the event belongs to (staff loads). */
  organizationId?: string;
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
  status: "confirmed" | "cancelled" | "refunded" | "partially_refunded";
  paymentStatus:
    | "free"
    | "paid"
    | "demo-paid"
    | "pending"
    | "failed"
    | "refunded"
    | "partially_refunded"
    | "disputed";
  channel: "online" | "door" | "comp";
  subtotal: number;
  discount: number;
  serviceFee: number;
  total: number;
  /** Money returned to the buyer so far, service fee included when it was refunded. */
  refundedAmount?: number;
  /** Part of refundedAmount that was service fee. */
  feeRefunded?: number;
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

/** Where a ticket scanned at an EventLink door was sold. "unknown" is a code on no list (kept as evidence). */
export type DoorPlatform = "eventlink" | "eventbrite" | "posh" | "unknown";
export type ScanResult =
  "accepted" | "duplicate" | "revoked" | "wrong_event" | "invalid" | "reversed";

/** One row of the scan log, as the database keeps it (ticketing_scan_events). */
export interface ScanEvent {
  id: string;
  eventId: string;
  ticketId?: string;
  externalTicketId?: string;
  action: "check_in" | "reversal" | "entitlement";
  result: ScanResult;
  platform: DoorPlatform;
  method: "scan" | "manual";
  deviceId: string;
  timestamp: string;
  offline: boolean;
  scannedCode?: string;
  externalOrderRef?: string;
  staffName?: string;
}

/** A guest imported from Eventbrite or Posh, scanned at the EventLink event's door (read-only import). */
export interface ExternalTicket {
  id: string;
  eventId: string;
  platform: "eventbrite" | "posh";
  orderRef: string;
  barcode?: string;
  holderName: string;
  email: string;
  phone: string;
  ticketType: string;
  /** People this ticket lets in (a Posh order can cover several). */
  admissions: number;
  admitted: number;
  status: "valid" | "cancelled" | "refunded";
  importedAt: string;
}

/** Demo only: an imported guest plus the other platform's attendee id (what re-imports match on). */
export interface MockExternalTicket extends ExternalTicket {
  attendeeRef: string;
  /** Set when a manager merged this guest's fan into another fan. */
  fanId?: string;
  /** What the other platform reported as paid, in cents. */
  amountMinor?: number;
  currency?: string;
}

export interface ScanLogEntry {
  id: string;
  occurredAt: string;
  action: ScanEvent["action"];
  result: ScanResult;
  platform: DoorPlatform;
  method: "scan" | "manual";
  offline: boolean;
  staff: string;
  device: string;
  code: string;
  orderRef: string;
  holderName: string;
  ticketId?: string;
  externalTicketId?: string;
}

/** The printable evidence sheet for one ticket or order. */
export interface OrderEvidence {
  platform: DoorPlatform;
  event: { id: string; name: string; date: string; venue: string } | null;
  orderRef: string;
  purchasedAt?: string;
  holderName: string;
  email: string;
  ticketType: string;
  admissions: number;
  status: string;
  totalMinor?: number;
  scans: {
    occurredAt: string;
    action: ScanEvent["action"];
    result: ScanResult;
    method: "scan" | "manual";
    offline: boolean;
    staff: string;
    device: string;
  }[];
}

export interface ImportSummary {
  added: number;
  updated: number;
  unchanged: number;
  /** Eventbrite: attendees read, and whether every page was read. */
  fetched?: number;
  complete?: boolean;
}

export interface EventbriteStatus {
  /** The platform has an Eventbrite app set up. */
  available: boolean;
  connected: boolean;
  account: string;
  connectedAt?: string;
}

export interface EventbriteEventSummary {
  id: string;
  name: string;
  start: string;
  status: string;
  url: string;
}

export interface WebhookCapture {
  id: string;
  platform: string;
  receivedAt: string;
  payload: unknown;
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
  history: { eventId: string; eventName: string; date: string; tickets: number; amount: number }[];
  commsLog?: CustomerCommsEntry[];
  staffNotes?: string;
  tableNumber?: string;
  lifecycleStage?: "Lead" | "Ticket Buyer" | "Repeat Fan" | "VIP";
  /** Demo only: the fan's word per channel when it isn't a plain yes/no (unsubscribed, STOP...). */
  emailState?: FanConsentState;
  smsState?: FanConsentState;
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
  /** Results: emails sent, texts Twilio confirmed delivered, people who opened (email) or clicked. */
  emailSentCount?: number;
  confirmedCount?: number;
  openCount?: number;
  clickCount?: number;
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
  /** Set on the always-on messages (receipts, cancellation notices). They can't be deleted or switched off. */
  systemKey?: "refund_receipt" | "event_cancelled" | "event_rescheduled" | "event_changed";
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
  feeRefund?: number;
  ticketCount?: number;
  failureMessage?: string;
  requestedBy?: string;
}

/** Audience a message goes to. Mirrors ticketing_resolve_audience on the server. */
export type AudienceDefinition =
  | { kind: "all_subscribers"; label?: string }
  | {
      kind: "event_ticket_holders";
      event_id: string;
      product_ids?: string[];
      checked_in?: boolean | null;
      include_refunded?: boolean;
      label?: string;
    }
  | { kind: "past_attendees"; since?: string; label?: string }
  | { kind: "repeat_buyers"; min_orders?: number; label?: string }
  | { kind: "fan_ids"; fan_ids: string[]; label?: string }
  /** The fan list's filters (every platform), e.g. 3+ events, no-shows, spent over $X. */
  | { kind: "segment"; filter: FanFilter; label?: string };

// --- Unified fan list (Phase 6) ---------------------------------------------------------------

/** A fan's word on one channel. Marketing email goes to opted_in and not_asked; texts only to opted_in. */
export type FanConsentState =
  "opted_in" | "not_asked" | "declined" | "unsubscribed" | "stopped" | "turned_off";
/** Where a fan first came from. */
export type FanSource = "eventlink" | "door" | "eventbrite" | "posh";
export type FanStage = "lead" | "ticket_buyer" | "repeat_fan" | "vip";

/** One person per organization, across EventLink, the door, Eventbrite and Posh. */
export interface FanRow {
  id: string;
  name: string;
  city: string;
  stage: FanStage;
  tags: string[];
  notes: string;
  version: number;
  tableNumber?: string | undefined;
  email?: string | undefined;
  phone?: string | undefined;
  emailState: FanConsentState;
  smsState: FanConsentState;
  eventsCount: number;
  tickets: number;
  /** Cents. EventLink orders (net of refunds) and what Eventbrite/Posh reported. */
  eventLinkSpentMinor: number;
  otherSpentMinor: number;
  attendedCount: number;
  noShowCount: number;
  platforms: Exclude<DoorPlatform, "unknown">[];
  firstSource?: FanSource | undefined;
  firstLinkName?: string | undefined;
  firstLinkCode?: string | undefined;
  lastEventDate?: string | undefined;
  createdAt: string;
}

/** The same filter drives the list, saved segments and campaign audiences (snake_case = the server's). */
export interface FanFilter {
  search?: string | undefined;
  min_events?: number | undefined;
  no_show?: boolean | undefined;
  attended?: boolean | undefined;
  min_spent_minor?: number | undefined;
  max_spent_minor?: number | undefined;
  tags_any?: string[] | undefined;
  stage?: FanStage | undefined;
  platforms?: Exclude<DoorPlatform, "unknown">[] | undefined;
  source?: FanSource | undefined;
  link_code?: string | undefined;
  textable?: boolean | undefined;
  emailable?: boolean | undefined;
  unsubscribed?: boolean | undefined;
}
export type FanSort = "spent" | "events" | "name" | "recent" | "newest";
export interface FanPage {
  total: number;
  rows: FanRow[];
}
export interface FanSegment {
  id: string;
  name: string;
  filter: FanFilter;
  updatedAt: string;
}
export interface FanProfile extends FanRow {
  identifiers: { kind: "email" | "phone"; value: string; verified: boolean }[];
  consents: {
    channel: "email" | "sms";
    state: "granted" | "denied" | "revoked";
    source: string;
    occurredAt: string;
  }[];
  events: {
    eventId: string;
    name: string;
    date: string;
    platforms: Exclude<DoorPlatform, "unknown">[];
    tickets: number;
    spentMinor: number;
    attended: boolean;
  }[];
  orders: {
    id: string;
    eventId: string;
    eventName: string;
    createdAt: string;
    status: string;
    channel: string;
    totalMinor: number;
    refundedMinor: number;
    linkName?: string | undefined;
  }[];
  imported: {
    id: string;
    platform: "eventbrite" | "posh";
    eventId: string;
    eventName: string;
    orderRef: string;
    ticketType: string;
    admissions: number;
    admitted: number;
    amountMinor?: number | undefined;
    currency?: string | undefined;
    status: string;
  }[];
  /** Possibly the same person (same phone in any format, or same name). Merging is a manager's call. */
  suggestions: {
    fanId: string;
    name: string;
    email?: string | undefined;
    phone?: string | undefined;
    reason: "same_phone" | "same_name";
  }[];
}

export interface AudiencePreview {
  email: number;
  sms: number;
  unique: number;
  matched: number;
}

export interface PayoutAccount {
  status: "not_connected" | "onboarding" | "restricted" | "ready";
  stripeAccount?: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  requirementsDue: string[];
  disabledReason?: string;
  bankName?: string;
  bankLast4?: string;
  instantEligible: boolean;
  currency: string;
}

export interface PayoutRecord {
  id: string;
  amount: number;
  currency: string;
  method: "standard" | "instant";
  status: "pending" | "in_transit" | "paid" | "failed" | "canceled";
  arrivalDate?: string;
  failureMessage?: string;
  createdAt: string;
}

export interface FinanceOverview {
  /** Payments are switched off until the platform owner sets the Stripe mode and keys. */
  stripeMode: "off" | "test" | "live";
  configured: boolean;
  account: PayoutAccount;
  balance: { available: number; pending: number; instantAvailable: number; currency: string };
  payouts: PayoutRecord[];
  fee: {
    bps: number;
    fixed: number;
    cap?: number;
    /** EventLink keeps this share (basis points) of the service fee left after Stripe's estimated fee. */
    shareBps: number;
    /** Estimated Stripe card fee: basis points of the charge plus a fixed amount in cents. */
    stripeBps: number;
    stripeFixedMinor: number;
    /** Stripe's instant payout price (passed on at cost when instantPassThrough). */
    instantBps: number;
    instantMinMinor: number;
    instantPassThrough: boolean;
  };
  /** Withdraw happens here (Express accounts); Standard accounts use their own Stripe dashboard. */
  payoutsInEventLink: boolean;
}

/** A buyer's chargeback on a promoter's payment (amounts in cents). */
export interface Dispute {
  id: string;
  orderId: string | null;
  amountMinor: number;
  currency: string;
  reason: string;
  status: string;
  evidenceDueBy: string | null;
  evidenceStaged: boolean;
  evidenceSubmittedAt: string | null;
  note: string;
  outcome: "won" | "lost" | null;
  buyer: string;
  eventName: string;
  createdAt: string;
}

export interface FinanceSummary {
  gross: number;
  fees: number;
  refunds: number;
  net: number;
  card: number;
  cash: number;
  orders: number;
  disputed: number;
  /** EventLink's fees and Stripe's fees on these orders (dollars; Stripe's is estimated until known). */
  eventLinkFees: number;
  stripeFees: number;
  /** The latest card orders and how each one's money split (dollars). */
  recentOrders: {
    orderId: string;
    eventId: string;
    at: string;
    buyer: string;
    total: number;
    serviceFee: number;
    eventLinkFee: number;
    stripeFee: number;
    stripeFeeEstimated: boolean;
    youReceive: number;
    refunded: number;
  }[];
  daily: { date: string; gross: number; refunds: number }[];
  events: { eventId: string; name: string; gross: number; refunds: number; orders: number }[];
}

export interface RefundOrderInput {
  orderId: string;
  /** Leave out to refund the ticket prices of ticketIds (or the whole order when both are empty). */
  amount?: number;
  ticketIds?: string[];
  reason: string;
  requestId?: string;
}

export interface PlatformFeeSettings {
  bps: number;
  fixed: number;
  cap?: number;
  currency: string;
  stripeMode: "off" | "test" | "live";
  version: number;
  /** EventLink's share (basis points) of the service fee left after the estimated Stripe fee. */
  shareBps: number;
  /** Estimated Stripe card fee: basis points of the charge plus a fixed amount (dollars). */
  stripeBps: number;
  stripeFixed: number;
  /** Stripe's instant payout price: basis points with a minimum (dollars); passed on when set. */
  instantBps: number;
  instantMin: number;
  instantPassThrough: boolean;
  /** Blast texts each organization gets per month, and the price of an extra text in cents. */
  smsIncluded: number;
  smsOverageCents: number;
  /** The postal address every marketing email footer carries (CAN-SPAM). */
  postalAddress?: string;
}

/** This month's blast texts for the organization (segments, America/New_York calendar month). */
export interface SmsUsage {
  month: string;
  used: number;
  messages: number;
  paused: number;
  included: number;
  /** The month's included texts still unused. */
  remaining: number;
  /** Extra texts bought and not used yet (they don't expire), and how many were used this month. */
  credits: number;
  creditsUsed: number;
  /** Price of one extra text, in hundredths of a cent (150 = 1.5¢). */
  pricePerTextCenticents: number;
  /** False when the team sends through its own Twilio (counted, never capped). */
  capped: boolean;
  /** The month's texts are used up and there are no bought texts left. */
  overCap: boolean;
}

export interface PlatformOverview {
  settings: PlatformFeeSettings;
  configured: boolean;
  balance: { available: number; pending: number; instantAvailable: number; currency: string };
  fees: {
    fees: number;
    feesRefunded: number;
    netFees: number;
    byOrganization: { organizationId: string; name: string; fees: number; orders: number }[];
    byEvent: { eventId: string; name: string; fees: number; orders: number }[];
  };
  organizations: {
    organizationId: string;
    name: string;
    status: PayoutAccount["status"];
    feeOverrideBps?: number;
    /** A different monthly text allowance for this organization (otherwise the platform's). */
    smsCapOverride?: number;
    smsUsedThisMonth: number;
    smsPausedThisMonth: number;
    smsOwnAccount: boolean;
    smsCredits: number;
  }[];
  webhookFailures: number;
  payouts: PayoutRecord[];
  disputes: PlatformDisputeSummary[];
}

export interface PlatformDisputeSummary {
  organizationId: string;
  name: string;
  paidOrders: number;
  disputes: number;
  open: number;
  won: number;
  lost: number;
  disputedAmount: number;
  /** Percentage, so 0.75 means 0.75%. Null when there were no paid orders. */
  disputeRate: number | null;
  lastDisputeAt?: string;
}

/**
 * Who someone is in Covert Tickets. owner = the platform owner (above every organization, the only
 * one who sees the platform's Stripe balance or sets fees); manager = organization owner/admin or
 * manager, full access to their organization; full / door = staff access a manager grants.
 */
export type AccessLevel = "owner" | "manager" | "full" | "door" | "none";

export interface AccessInfo {
  level: AccessLevel;
  finance: boolean;
  platformAdmin: boolean;
  canManageTeam: boolean;
  doorOnly: boolean;
  /** Door staff: every event ("all") or only the events a manager chose ("events"). */
  doorScope?: "all" | "events" | null;
}

export interface TeamMember {
  userId: string;
  name: string;
  orgRole: string;
  isSelf: boolean;
  /** "event_door": the door scanner at the events in doorEventIds only. */
  level: "manager" | "full" | "door" | "event_door" | "none";
  doorEventIds?: string[];
  /** Invited but hasn't accepted yet; their access starts when they accept. */
  pending?: boolean;
}

/** An invitation waiting for the signed-in person to accept or decline. */
export interface TeamInvitation {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  logoUrl: string | null;
  invitedBy: string;
  invitedAt: string;
  expiresAt: string;
}

/** Team & access › Add team member (Owner/Admin). */
/** Where a public event is and how fans reach the organizer (fan event page). */
export type PublicEventDetails = {
  venue: string;
  /** Street address from the Covert OS venue; empty when the venue has none. */
  address: string;
  city: string;
  region: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  organizerName: string;
  /** The team's public contact email (Settings), or null when they haven't set one. */
  contactEmail: string | null;
};

export type NewTeamMemberInput = {
  displayName: string;
  /** Where the invitation goes; they set up their own login from it. */
  email: string;
  level: "full" | "door" | "events" | "none";
  eventIds: string[];
};

/** A team's own messaging account (Settings › Integrations). Secrets never reach the browser. */
export interface IntegrationConnection {
  channel: "email" | "sms";
  provider: "resend" | "sendgrid" | "twilio";
  /** Sender address or number, display name, masked account id, notes. */
  config: Record<string, string>;
  status: "connected" | "error";
  verifiedAt?: string | null;
  lastTestAt?: string | null;
  lastError?: string | null;
  connectedBy?: string;
  updatedAt?: string;
}

export interface IntegrationsStatus {
  integrations: IntegrationConnection[];
  /** Is the every-minute delivery run set up, and how did it last go? */
  delivery: {
    scheduled: boolean;
    lastRunAt: string | null;
    lastFailed: number;
    lastError: string | null;
    pendingJobs: number;
  } | null;
  /** The platform's defaults for teams that haven't connected their own. */
  platform: {
    email: { provider: string; fromEmail: string } | null;
    sms: { provider: string; from: string } | null;
    stripe: { ready: boolean; mode: string };
  };
  stripeAccount: {
    charges_enabled: boolean;
    payouts_enabled: boolean;
    details_submitted: boolean;
    requirements_due: string[];
    disabled_reason: string | null;
    bank_name: string | null;
    bank_last4: string | null;
  } | null;
  /** Platform owner only: what the platform still needs. */
  checklist: { key: string; label: string; done: boolean; detail: string }[] | null;
}

export type ConnectEmailInput = {
  provider: "resend" | "sendgrid";
  apiKey: string;
  fromEmail: string;
  fromName: string;
};
export type ConnectSmsInput = { accountSid: string; authToken: string; from: string };

/** A tracking link for an event's ticket page (?ref=code), with what it brought in. */
export interface EventLink {
  id: string;
  code: string;
  name: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  createdAt: string;
  archivedAt: string | null;
  visits: number;
  orders: number;
  tickets: number;
  /** Ticket sales after discounts and refunds, in dollars (fees not included). */
  sales: number;
}

export type EventLinkInput = {
  id?: string;
  name: string;
  code?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  archived?: boolean;
};

/** Where an order came from (promo code, tracking link). */
export interface OrderSource {
  promoCode: string | null;
  linkName: string | null;
  linkCode: string | null;
}

/** One order's history for the order desk. */
export interface OrderDetails {
  createdAt: string;
  confirmedAt: string | null;
  source: OrderSource | null;
  deliveries: {
    status: string;
    attempts: number;
    lastError: string | null;
    createdAt: string;
    updatedAt: string;
    resend: boolean;
  }[];
  refunds: { amount: number; status: string; reason: string; createdAt: string }[];
  /** Card orders: how the money split, in dollars (Stripe's fee is estimated until Stripe reports it). */
  fees?: {
    serviceFee: number;
    eventLinkFee: number;
    stripeFee: number;
    stripeFeeEstimated: boolean;
    youReceive: number;
  } | null;
}

export type ResendResult = { queued: number; skipped: { orderId: string; reason: string }[] };

/** What a manager can set in Team & access ("events" = the door at chosen events). */
export type StaffAccessChoice = "full" | "door" | "events" | "none";

export interface CrewMember {
  id: string;
  name: string;
  role: string;
  phone: string;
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

// --- Promoter page (Phase 7) ------------------------------------------------------------------

export type ProfileLinkKind = "instagram" | "tiktok" | "x" | "youtube" | "spotify" | "website";
export interface ProfileLink {
  kind: ProfileLinkKind;
  url: string;
}

/** A promoter's public page header: /<slug>. */
export interface PublicOrganization {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | undefined;
  bio: string;
  links: ProfileLink[];
  contactEmail?: string | undefined;
}

/** The organization a staff member is working in, and whether they may change its public page. */
export interface MyOrganization extends PublicOrganization {
  /** Owners change the profile and address; managers manage events from other platforms. */
  canEditProfile: boolean;
  canManageListings: boolean;
}

// --- Trust and compliance (Phase 8) -----------------------------------------------------------

export type LegalDocumentKey = "promoter_agreement" | "platform_terms" | "buyer_terms";
export interface LegalDocumentVersion {
  document: LegalDocumentKey;
  version: string;
  title: string;
  publishedAt: string;
}

export interface LegalStatus {
  organizationId: string;
  required: boolean;
  missing: Pick<LegalDocumentVersion, "document" | "version" | "title">[];
}

export interface OrganizationSignupInput {
  name: string;
  slug: string;
  logoUrl?: string;
  documents: Record<"promoter_agreement" | "platform_terms", string>;
}

/** An event sold on another platform, shown on the promoter's page and linking out. */
export interface ExternalListing {
  id: string;
  platform: "posh" | "eventbrite" | "other";
  title: string;
  startsAt: string;
  venue: string;
  city: string;
  imageUrl?: string | undefined;
  ticketUrl: string;
  externalRef?: string | undefined;
  hidden: boolean;
}
export type ExternalListingInput = Omit<ExternalListing, "id" | "hidden"> & {
  id?: string | undefined;
  hidden?: boolean | undefined;
};
