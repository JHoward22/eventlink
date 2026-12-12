// @ts-nocheck -- ported prototype code; strict types pending
import type {
  AccessInfo,
  AuditEvent,
  AutomationRule,
  Campaign,
  CancellationRequest,
  CrewMember,
  Customer,
  Event,
  Notification,
  Order,
  OperationalStatus,
  AudienceDefinition,
  AudiencePreview,
  FinanceOverview,
  FinanceSummary,
  PlatformFeeSettings,
  PlatformOverview,
  ProviderState,
  RefundOrderInput,
  RefundRecord,
  ScanEvent,
  ScannerDevice,
  ScannerAssignment,
  SecurityConfig,
  StaffAccessChoice,
  TeamMember,
  TeamInvitation,
  SmsUsage,
  Dispute,
  ConnectEmailInput,
  ConnectSmsInput,
  IntegrationsStatus,
  EventLink,
  EventLinkInput,
  NewTeamMemberInput,
  PublicEventDetails,
  OrderDetails,
  OrderSource,
  ResendResult,
  TicketRecord,
  PayoutRecord,
  DoorPlatform,
  EventbriteEventSummary,
  EventbriteStatus,
  ExternalTicket,
  ImportSummary,
  OrderEvidence,
  ScanLogEntry,
  WebhookCapture,
  MockExternalTicket,
  FanFilter,
  FanPage,
  FanProfile,
  FanRow,
  FanSegment,
  FanSort,
  FanStage,
  ExternalListing,
  ExternalListingInput,
  MyOrganization,
  ProfileLink,
  PublicOrganization,
  LegalDocumentVersion,
  LegalStatus,
  OrganizationSignupInput,
} from "../types";
import type { ExternalTicketInput } from "../../../supabase/functions/_shared/externalTickets";
import type { EventWizardOptions, NewEventDraft } from "../eventWizard";
import type {
  CheckoutInput,
  DirectMessageInput,
  ScanInput,
  VipInquiryInput,
} from "../domain/contracts";

export interface TicketingSnapshot {
  version: number;
  /** Browser demo seed identity. A mismatch intentionally discards an old local demo. */
  seedVersion?: number;
  /** YYYY-MM-DD anchor used for relative demo dates. A new day gets a fresh, current demo. */
  seededForDate?: string;
  /** Version of the shared database; features newer than it stay hidden. */
  schemaVersion: number;
  /** finance: may see balances, withdraw and refund (owner/admin). platformAdmin: the platform owner only. */
  access: AccessInfo;
  events: Event[];
  customers: Customer[];
  tickets: TicketRecord[];
  orders: Order[];
  campaigns: Campaign[];
  automations: AutomationRule[];
  crew: CrewMember[];
  notifications: Notification[];
  auditEvents: AuditEvent[];
  scanEvents: ScanEvent[];
  scannerDevices: ScannerDevice[];
  scannerAssignments: ScannerAssignment[];
  operationalStatus: OperationalStatus[];
  cancellationRequests: CancellationRequest[];
  refunds: RefundRecord[];
  securityConfig: SecurityConfig;
  providerState: ProviderState;
  legalStatus?: LegalStatus;
  /** Mock-only state. Supabase snapshots intentionally omit these fields. */
  mockTeam?: TeamMember[];
  mockFinance?: MockFinanceState;
  mockLinks?: Record<string, EventLink[]>;
  mockOrderSources?: Record<string, OrderSource>;
  mockPublicDetails?: Record<string, PublicEventDetails>;
  mockDisputes?: Dispute[];
  mockExternalTickets?: MockExternalTicket[];
  mockPoshCaptures?: WebhookCapture[];
  mockSegments?: FanSegment[];
  /** Demo: the one organization and its events on other platforms. */
  mockOrganization?: PublicOrganization;
  mockExternalListings?: ExternalListing[];
  /** Demo: the postal address marketing email footers carry. */
  mockPostalAddress?: string;
}

export interface MockFinanceState {
  platform: PlatformFeeSettings;
  feeOverrides: Record<string, number>;
  payouts: PayoutRecord[];
  platformPayouts: PayoutRecord[];
  /** Per-organization monthly text allowances the platform owner set. */
  smsCaps?: Record<string, number>;
  /** This month's blast texts in the demo. */
  smsUsed?: number;
  smsPaused?: number;
  /** Extra texts bought in the demo. */
  smsCredits?: number;
}

export interface CheckoutResult {
  snapshot: TicketingSnapshot;
  tickets: TicketRecord[];
  order: Order;
  /** Paid checkout: send the buyer here (Stripe Checkout). tickets/order are empty until they return. */
  redirectUrl?: string;
}

export interface FeeConfig {
  bps: number;
  fixed: number;
  cap?: number;
  /** False until the platform turns Stripe on and this organization can take card payments. */
  paidCheckout: boolean;
}

export interface FinanceRange {
  from?: string | undefined;
  to?: string | undefined;
  eventId?: string | undefined;
}

export interface ScanOutcome {
  status: "success" | "error";
  title: string;
  subtitle: string;
  ticket?: TicketRecord;
  provisional?: boolean;
  /** Where the ticket was sold (shown as a badge), and the other platform's order number. */
  platform?: DoorPlatform;
  externalOrderRef?: string;
  /** An imported guest: who, and how many of their admissions are used ("2 of 3 admitted"). */
  externalTicketId?: string;
  holderName?: string;
  ticketType?: string;
  admissions?: number;
  admitted?: number;
  /** A code on no list: staff can search the guest list instead. */
  unknownCode?: boolean;
}

/** What the event screen saves: the whole event, and whether it's new or its Covert OS details changed. */
export interface EventScreenSave {
  event: Event;
  isNew: boolean;
  basicsChanged: boolean;
  /** New events: add the type's readiness checklist to the Covert OS event's tasks. */
  readinessAutofill: boolean;
}

/** The event was created but its tickets weren't saved: the screen keeps editing that event. */
export class EventCreatedError extends Error {
  constructor(
    readonly eventId: string,
    message: string,
  ) {
    super(message);
    this.name = "EventCreatedError";
  }
}

export interface TicketingService {
  readonly mode: "mock" | "supabase";
  bootstrap(): Promise<TicketingSnapshot>;
  refreshEventData(): Promise<TicketingSnapshot>;
  subscribeEventSignals(eventIds: string[], onSignal: (eventId: string) => void): () => void;
  resetDemo(): Promise<TicketingSnapshot>;
  createEvent(event: Event): Promise<TicketingSnapshot>;
  updateEvent(event: Event): Promise<TicketingSnapshot>;
  /** Counts a visit to an event's public ticket page (once per visitor per day). */
  recordPageVisit?(eventId: string): Promise<void>;
  deleteEvent(id: string): Promise<TicketingSnapshot>;
  checkout(input: CheckoutInput): Promise<CheckoutResult>;
  /** Current document versions used by signup and buyer checkout. */
  getLegalDocuments(): Promise<LegalDocumentVersion[]>;
  /** Owner's acceptance state for the current organization. */
  getLegalStatus(): Promise<LegalStatus | null>;
  acceptLegal(documents: OrganizationSignupInput["documents"]): Promise<LegalStatus>;
  /** Signed-in self-serve promoter signup; organization and acceptances are one transaction. */
  createOrganization(
    input: OrganizationSignupInput,
  ): Promise<{ id: string; name: string; slug: string }>;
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
  submitVipInquiry(input: VipInquiryInput): Promise<TicketingSnapshot>;
  scan(input: ScanInput): Promise<{ snapshot: TicketingSnapshot; outcome: ScanOutcome }>;
  reconcileOfflineScans(): Promise<{
    snapshot: TicketingSnapshot;
    confirmed: number;
    conflicts: number;
  }>;
  reverseCheckIn(ticketId: string): Promise<TicketingSnapshot>;
  /** Undo one admission of an imported Eventbrite/Posh guest. */
  reverseExternalCheckIn(eventId: string, externalTicketId: string): Promise<void>;
  /** Door: the Eventbrite and Posh guests imported into this event, with admissions used. */
  listExternalTickets(eventId: string): Promise<ExternalTicket[]>;
  /** Managers: save a guest list (a Posh CSV, parsed in the browser). Re-imports update, never duplicate. */
  importExternalTickets(
    eventId: string,
    platform: "eventbrite" | "posh",
    rows: ExternalTicketInput[],
    source: string,
  ): Promise<ImportSummary>;
  getEventbriteStatus(): Promise<EventbriteStatus>;
  /** Opens Eventbrite's sign-in; it comes back to returnUrl with ?eventbrite=connected. */
  connectEventbrite(returnUrl: string): Promise<{ url: string }>;
  /** Back from Eventbrite: the signed-in manager who started finishes connecting. */
  completeEventbrite(code: string, state: string): Promise<void>;
  disconnectEventbrite(): Promise<EventbriteStatus>;
  listEventbriteEvents(): Promise<EventbriteEventSummary[]>;
  /** Read-only: copies an Eventbrite event's attendees into the EventLink event's door list. */
  importEventbriteEvent(eventId: string, eventbriteEventId: string): Promise<ImportSummary>;
  /** Every scan at the event's door, newest first: EventLink's record. */
  getScanLog(
    eventId: string,
    options?: { platform?: DoorPlatform; limit?: number; offset?: number },
  ): Promise<ScanLogEntry[]>;
  /** Managers: the printable evidence sheet for one ticket or imported order. */
  getOrderEvidence(target: {
    ticketId?: string;
    externalTicketId?: string;
  }): Promise<OrderEvidence>;
  /** Managers: the organization's Posh capture address and what arrived at it lately. */
  getPoshCapture(): Promise<{ url: string; captures: WebhookCapture[] }>;

  // --- Fan list (one person across EventLink, the door, Eventbrite and Posh) -----------------
  /** A page of the fan list, filtered and sorted on the server. */
  queryFans(
    filter: FanFilter,
    options?: { sort?: FanSort; limit?: number; offset?: number },
  ): Promise<FanPage>;
  /** Every fan matching the filter (all pages), for CSV/Excel export. */
  exportFans(filter: FanFilter, sort?: FanSort): Promise<FanRow[]>;
  getFanProfile(fanId: string): Promise<FanProfile>;
  /** Stage, tags, notes and table number. */
  saveFanDetails(input: {
    id: string;
    version: number;
    stage: FanStage;
    tags: string[];
    notes: string;
    tableNumber?: string;
  }): Promise<FanProfile>;
  /** Staff turn a channel off (or email back on). Texts can only be turned on by the fan. */
  setFanConsent(
    fanId: string,
    channel: "email" | "sms",
    state: "granted" | "revoked",
  ): Promise<FanProfile>;
  /** A manager decides two records are one person: the second is folded into the first. */
  mergeFans(keepId: string, mergeId: string): Promise<FanProfile>;
  listSegments(): Promise<FanSegment[]>;
  saveSegment(name: string, filter: FanFilter, id?: string): Promise<FanSegment>;
  deleteSegment(id: string): Promise<void>;
  /** The public unsubscribe page (no sign-in). */
  getUnsubscribeInfo(token: string): Promise<{ organizationName: string; unsubscribed: boolean }>;
  unsubscribe(token: string): Promise<{ organizationName: string }>;
  /** Platform owner: the postal address every marketing email footer carries. */
  setPlatformPostalAddress(address: string): Promise<void>;

  // --- Promoter page (/<slug>) ----------------------------------------------------------------
  /** A promoter's page header by its address (anyone); null when no promoter has it. */
  getPublicOrganization(slug: string): Promise<PublicOrganization | null>;
  /** A promoter's events on other platforms, for their page (anyone). */
  getPublicExternalListings(slug: string): Promise<ExternalListing[]>;
  /** The organization a staff member works in, with what they may change. */
  getMyOrganization(): Promise<MyOrganization>;
  /** Owners: name, page address, logo, bio and links. */
  updateOrganization(changes: {
    name?: string;
    slug?: string;
    logoUrl?: string | null;
    bio?: string;
    links?: ProfileLink[];
  }): Promise<MyOrganization>;
  /** Is this page address free (and allowed)? */
  checkSlugAvailable(slug: string): Promise<boolean>;
  /** Managers: every event on other platforms, hidden ones too. */
  listExternalListings(): Promise<ExternalListing[]>;
  saveExternalListing(listing: ExternalListingInput): Promise<ExternalListing>;
  deleteExternalListing(id: string): Promise<void>;
  /** A logo or flyer for the page, stored with the team's other images. Returns its https address. */
  uploadBrandImage(image: Blob): Promise<string>;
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
  loadMoreCustomers(): Promise<TicketingSnapshot>;
  messageCustomer(customerId: string, message: DirectMessageInput): Promise<TicketingSnapshot>;
  bulkCustomers(input: {
    customerIds: string[];
    action: "add-tag" | "set-stage";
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
  /** The service fee checkout shows before reserving; the server recomputes it on the hold. */
  getFeeConfig(eventId: string): Promise<FeeConfig>;
  previewAudience(
    definition: AudienceDefinition,
    channel: "sms" | "email" | "both",
  ): Promise<AudiencePreview>;
  /** Called on the page Stripe sends the buyer back to. */
  confirmPaidCheckout(
    sessionId: string,
  ): Promise<{ status: "pending" | "confirmed" | "expired"; snapshot: TicketingSnapshot }>;
  refundOrder(
    input: RefundOrderInput,
  ): Promise<{ snapshot: TicketingSnapshot; refundId: string; status: string }>;
  getFinanceOverview(): Promise<FinanceOverview>;
  getFinanceSummary(range: FinanceRange): Promise<FinanceSummary>;
  /** Returns the Stripe page to open (onboarding or the Express dashboard). */
  startPayoutOnboarding(): Promise<string>;
  openPayoutDashboard(): Promise<string>;
  requestPayout(input: {
    amount: number;
    method: "standard" | "instant";
  }): Promise<FinanceOverview>;
  getPlatformOverview(range: FinanceRange): Promise<PlatformOverview>;
  updatePlatformFees(settings: PlatformFeeSettings): Promise<PlatformOverview>;
  setOrganizationFeeOverride(organizationId: string, bps: number | null): Promise<PlatformOverview>;
  /** Platform owner: a different monthly text allowance for one organization (null = the default). */
  setOrganizationSmsCap(organizationId: string, segments: number | null): Promise<PlatformOverview>;
  /** Campaigns: this month's blast texts and the allowance. */
  getSmsUsage(): Promise<SmsUsage>;
  /** Finance: buy extra texts by card (opens Stripe); in the demo they're added straight away. */
  buyTexts(segments: number): Promise<{ redirectUrl?: string }>;
  /** Back from Stripe: whether the texts were added. */
  confirmTextPurchase(sessionId: string): Promise<{ status: "paid" | "pending"; segments: number }>;
  requestPlatformPayout(input: {
    amount: number;
    method: "standard" | "instant";
  }): Promise<PlatformOverview>;
  /** Managers only: every team member and their ticketing access. */
  listTeam(): Promise<TeamMember[]>;
  setStaffAccess(userId: string, level: StaffAccessChoice): Promise<TeamMember[]>;
  /** Owner/Admin: emails an invitation and prepares their ticketing access (starts once they accept). */
  addTeamMember(input: NewTeamMemberInput): Promise<TeamMember[]>;
  /** Invitations waiting for the signed-in person. */
  listMyInvitations(): Promise<TeamInvitation[]>;
  /** Joins the team that sent this invitation. */
  acceptInvitation(organizationId: string): Promise<void>;
  /** Turns the invitation down; the access it would have given goes too. */
  declineInvitation(organizationId: string): Promise<void>;
  /** Fans: the venue address (for the map) and organizer contact of a public event; null if unknown. */
  getPublicEventDetails(eventId: string): Promise<PublicEventDetails | null>;
  /** Managers: the public contact email fans see on event pages. */
  getPublicContactEmail(): Promise<string | null>;
  setPublicContactEmail(email: string): Promise<string | null>;
  /** Finance: chargebacks on this organization's payments, newest first. */
  listDisputes(): Promise<Dispute[]>;
  /** Finance: submits EventLink's evidence draft for a dispute, with the promoter's note (final). */
  submitDisputeEvidence(disputeId: string, note: string): Promise<Dispute[]>;
  /** Settings › Integrations (managers): the team's own email/SMS accounts, Stripe and delivery health. */
  getIntegrations(): Promise<IntegrationsStatus>;
  /** Checks the credentials with the provider, then saves them. */
  connectEmailIntegration(input: ConnectEmailInput): Promise<IntegrationsStatus>;
  connectSmsIntegration(input: ConnectSmsInput): Promise<IntegrationsStatus>;
  /** Sends a real test message through the team's own account. */
  testIntegration(channel: "email" | "sms", to: string): Promise<IntegrationsStatus>;
  disconnectIntegration(channel: "email" | "sms"): Promise<IntegrationsStatus>;
  /** Tracking links for an event, with visits, orders, tickets and sales per link. */
  listEventLinks(eventId: string): Promise<EventLink[]>;
  /** Creates, renames or archives a link; returns the event's links. */
  saveEventLink(eventId: string, link: EventLinkInput): Promise<EventLink[]>;
  /** Promo code and tracking link for each order (by order id). */
  getOrderSources(orderIds: string[]): Promise<Record<string, OrderSource>>;
  getOrderDetails(orderId: string): Promise<OrderDetails>;
  /** Sends the tickets email again for these orders. */
  resendOrderTickets(orderIds: string[]): Promise<ResendResult>;
  /** Campaigns: send the message as written to yourself (marked [Test]). */
  sendTestMessage(input: {
    channel: "email" | "sms";
    to: string;
    subject: string;
    message: string;
  }): Promise<void>;
  /** The new-event wizard's choices: readiness checklists, team, Crew contacts, venues. */
  getEventWizardOptions(): Promise<EventWizardOptions>;
  /** Creates the canonical Covert OS event (same document and channel as Covert OS's wizard). */
  createCanonicalEvent(
    draft: NewEventDraft,
  ): Promise<{ eventId: string; snapshot: TicketingSnapshot }>;
  /** The event screen's Save: creates or updates the event and saves its ticket setup. */
  saveEventScreen(
    input: EventScreenSave,
  ): Promise<{ eventId: string; snapshot: TicketingSnapshot }>;
  /** Stores a flyer image and returns the address the event's artwork points at. */
  uploadEventFlyer(image: Blob, eventId: string | null): Promise<string>;
  addCrew(member: { name: string; role: string; phone: string }): Promise<TicketingSnapshot>;
  removeCrew(id: string): Promise<TicketingSnapshot>;
  markNotificationsRead(): Promise<TicketingSnapshot>;
  updateSecurityConfig(config: Partial<SecurityConfig>): Promise<TicketingSnapshot>;
}
