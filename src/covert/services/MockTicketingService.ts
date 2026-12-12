// @ts-nocheck -- ported prototype code; strict types pending
import {
  checkoutInputSchema,
  directMessageSchema,
  scanInputSchema,
  vipInquirySchema,
  type CheckoutInput,
  type DirectMessageInput,
  type ScanInput,
  type VipInquiryInput,
} from "../domain/contracts";
import { normalizeSetup, setupProblems } from "../ticketSetup";
import type { EventWizardOptions, NewEventDraft } from "../eventWizard";
import type {
  AudienceDefinition,
  AudiencePreview,
  FinanceOverview,
  FinanceSummary,
  PlatformFeeSettings,
  PlatformOverview,
  RefundOrderInput,
  AuditEvent,
  AutomationRule,
  Campaign,
  Customer,
  Event,
  GHLConfig,
  Message,
  Order,
  SecurityConfig,
  StaffAccessChoice,
  ConnectEmailInput,
  ConnectSmsInput,
  IntegrationsStatus,
  EventLinkInput,
  NewTeamMemberInput,
  PublicEventDetails,
  OrderDetails,
  OrderSource,
  ResendResult,
  TeamMember,
  TeamInvitation,
  TicketRecord,
  Dispute,
  SmsUsage,
  DoorPlatform,
  EventbriteEventSummary,
  EventbriteStatus,
  ExternalTicket,
  ImportSummary,
  MockExternalTicket,
  OrderEvidence,
  ScanEvent,
  ScanLogEntry,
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
import { describeDoorResult } from "../doorOutcome";
import { fanMatches, totalSpentMinor } from "../fanFilter";
import { isValidOrgSlug } from "../fanRoutes";
import { DEMO_ORGANIZATION } from "../demo/demoSeed";
import { buildFanProfile, buildFanRows, guestFans } from "../demo/demoFans";
import {
  scannedMatchesBarcode,
  type ExternalTicketInput,
} from "../../../supabase/functions/_shared/externalTickets";
import { clearMockSnapshot, readMockSnapshot, writeMockSnapshot } from "./mockStore";
import { orderSplit, serviceFeeFor, toMinor } from "../fees";
import type {
  CheckoutResult,
  EventScreenSave,
  FinanceRange,
  MockFinanceState,
  ScanOutcome,
  TicketingService,
  TicketingSnapshot,
} from "./TicketingService";
import { buildDemoSnapshot, DEMO_SEED_VERSION, demoSeedDate } from "../demo/demoSeed";

const nowIso = () => new Date().toISOString();
const shortTime = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const money = (value: number) => Math.round(value * 100) / 100;
const DAY_MS = 86400000;
/** EventLink's split and Stripe's instant price: the platform defaults (older demo data lacks them). */
const SPLIT_DEFAULTS = {
  shareBps: 6000,
  stripeBps: 290,
  stripeFixed: 0.3,
  instantBps: 100,
  instantMin: 0.5,
  instantPassThrough: true,
  smsIncluded: 4000,
  smsOverageCents: 1.5,
};
/** The demo platform's money settings (what Platform › Fees saved). */
const platformOf = (snap: TicketingSnapshot): PlatformFeeSettings => ({
  ...SPLIT_DEFAULTS,
  ...(snap.mockFinance?.platform || defaultFinance().platform),
});
/** A card order's split, in cents (EventLink's fee, Stripe's estimated fee, what the promoter gets). */
const splitOf = (o: Order, platform: PlatformFeeSettings) =>
  orderSplit(
    {
      shareBps: platform.shareBps,
      stripeBps: platform.stripeBps,
      stripeFixedMinor: toMinor(platform.stripeFixed),
    },
    { netMinor: toMinor(o.subtotal - o.discount), serviceFeeMinor: toMinor(o.serviceFee) },
  );
/** Demo stand-in for Stripe's settlement delay: sales become withdrawable after two days. */
const SETTLE_MS = 2 * DAY_MS;

const defaultFinance = (): MockFinanceState => ({
  platform: {
    bps: 1000,
    fixed: 0.99,
    currency: "USD",
    stripeMode: "test",
    version: 1,
    ...SPLIT_DEFAULTS,
  },
  feeOverrides: {},
  payouts: [],
  platformPayouts: [],
});

/** The demo signs you in as the platform owner so every screen can be explored. */
const DEMO_ACCESS = {
  level: "owner" as const,
  finance: true,
  platformAdmin: true,
  canManageTeam: true,
  doorOnly: false,
};

/** The demo's wizard choices: a short checklist per type, the demo team, a few Crew contacts. */
const DEMO_WIZARD_OPTIONS: EventWizardOptions = {
  readiness: {
    "4th Rope": [
      {
        phase: "Advance",
        task: "Confirm venue, ring and barricade load-in",
        templateKey: "event-readiness-1",
      },
      {
        phase: "Advance",
        task: "Lock the match card and talent travel",
        templateKey: "event-readiness-2",
      },
      { phase: "Show day", task: "Run the production meeting", templateKey: "event-readiness-3" },
    ],
    Concert: [
      {
        phase: "Advance",
        task: "Confirm the artist advance and rider",
        templateKey: "concert-readiness-1",
      },
      { phase: "Show day", task: "Sound check and doors call", templateKey: "concert-readiness-2" },
    ],
    "Pop-up": [
      {
        phase: "Advance",
        task: "Confirm stock, fixtures and staffing",
        templateKey: "popup-readiness-1",
      },
    ],
    General: [
      {
        phase: "Advance",
        task: "Confirm the venue and run of show",
        templateKey: "general-readiness-1",
      },
    ],
  },
  team: [
    { userId: "demo-manager", name: "Jordan Reyes", title: "Producer", role: "manager_producer" },
    { userId: "demo-staff-1", name: "Maya Brooks", title: "Box office", role: "crew" },
    { userId: "demo-staff-2", name: "Dre Coleman", title: "Door lead", role: "crew" },
    { userId: "demo-staff-3", name: "Sam Ortiz", title: "", role: "crew" },
  ],
  contacts: [
    {
      id: "demo-contact-1",
      name: "Prime",
      category: "fr_executive",
      role: "Director of Operations / Executive Producer",
      roles: [{ category: "fr_executive", role: "Director of Operations / Executive Producer" }],
      linkedUserId: "demo-manager",
      linkedRole: "manager_producer",
      sortOrder: 1,
    },
    {
      id: "demo-contact-2",
      name: "Kai Monroe",
      category: "fr_broadcast",
      role: "Head of Production and Broadcast",
      roles: [{ category: "fr_broadcast", role: "Head of Production and Broadcast" }],
      linkedUserId: null,
      linkedRole: null,
      sortOrder: 2,
    },
    {
      id: "demo-contact-3",
      name: "Lena Park",
      category: "fr_operations",
      role: "Director of Security",
      roles: [{ category: "fr_operations", role: "Director of Security" }],
      linkedUserId: null,
      linkedRole: null,
      sortOrder: 3,
    },
    {
      id: "demo-contact-4",
      name: "The Hurricane",
      category: "wrestling_talent",
      role: "Wrestler",
      roles: [{ category: "wrestling_talent", role: "Wrestler" }],
      linkedUserId: null,
      linkedRole: null,
      sortOrder: 4,
    },
  ],
  venues: [
    { id: "demo-venue-1", name: "The Masquerade", city: "Atlanta, GA" },
    { id: "demo-venue-2", name: "Coca-Cola Roxy", city: "Atlanta, GA" },
  ],
};

const defaultTeam = (): TeamMember[] => [
  {
    userId: "demo-owner",
    name: "You (demo owner)",
    orgRole: "owner_admin",
    isSelf: true,
    level: "manager",
  },
  {
    userId: "demo-manager",
    name: "Jordan Reyes",
    orgRole: "manager_producer",
    isSelf: false,
    level: "manager",
  },
  { userId: "demo-staff-1", name: "Maya Brooks", orgRole: "crew", isSelf: false, level: "full" },
  { userId: "demo-staff-2", name: "Dre Coleman", orgRole: "crew", isSelf: false, level: "door" },
  { userId: "demo-staff-3", name: "Sam Ortiz", orgRole: "crew", isSelf: false, level: "none" },
];

const isPaidOrder = (o: Order) =>
  ["paid", "demo-paid", "partially_refunded", "refunded", "disputed"].includes(o.paymentStatus);
const ticketNet = (o: Order) =>
  o.subtotal - o.discount - ((o.refundedAmount || 0) - (o.feeRefunded || 0));

const uid = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

function mockSignature(value: string) {
  let hash = 2166136261;
  for (const char of `covert-tickets-demo-secret:${value}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase();
}

function mockQr(code: string, eventId: string) {
  const body = `${eventId}|${code}`;
  return `ctk.mock.v1|${body}|${mockSignature(body)}`;
}

function parseMockQr(payload?: string) {
  if (!payload?.startsWith("ctk.mock.v1|")) return null;
  const [, eventId, code, signature] = payload.split("|");
  return {
    eventId,
    code,
    signature,
    valid: Boolean(eventId && code && signature === mockSignature(`${eventId}|${code}`)),
  };
}

export function createSeedSnapshot(): TicketingSnapshot {
  return buildDemoSnapshot(new Date());
}

function audit(action: string, subject: string, metadata?: AuditEvent["metadata"]): AuditEvent {
  return {
    id: uid("audit"),
    action,
    actor: "Demo Operator",
    subject,
    timestamp: nowIso(),
    metadata,
  };
}

function notification(title: string, message: string, type: "alert" | "info" | "success" = "info") {
  return {
    id: uid("notif"),
    title,
    message,
    timestamp: "Just now",
    isRead: false,
    type,
  } as const;
}

export class MockTicketingService implements TicketingService {
  readonly mode = "mock" as const;
  private snapshot: TicketingSnapshot | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly latency = Number(import.meta.env.VITE_MOCK_LATENCY_MS || 180);
  private readonly failureRate = Number(import.meta.env.VITE_MOCK_FAILURE_RATE || 0);

  private async wait() {
    if (this.latency > 0) await new Promise((resolve) => setTimeout(resolve, this.latency));
    if (this.failureRate > 0 && Math.random() < this.failureRate) {
      throw new Error("Simulated provider interruption. Try again.");
    }
  }

  private async current() {
    if (!this.snapshot) {
      const stored = await readMockSnapshot();
      this.snapshot =
        stored?.seedVersion === DEMO_SEED_VERSION && stored.seededForDate === demoSeedDate()
          ? stored
          : createSeedSnapshot();
      if (this.snapshot !== stored) await writeMockSnapshot(this.snapshot);
    }
    if (!this.snapshot.scannerDevices)
      this.snapshot.scannerDevices = createSeedSnapshot().scannerDevices;
    if (!this.snapshot.operationalStatus) this.snapshot.operationalStatus = [];
    if (!this.snapshot.cancellationRequests) this.snapshot.cancellationRequests = [];
    if (!this.snapshot.mockFinance) this.snapshot.mockFinance = defaultFinance();
    if (!this.snapshot.refunds) this.snapshot.refunds = [];
    if (!this.snapshot.mockTeam) this.snapshot.mockTeam = defaultTeam();
    this.snapshot.schemaVersion = 7;
    this.snapshot.access = DEMO_ACCESS;
    return this.snapshot;
  }

  private async mutate(fn: (draft: TicketingSnapshot) => void): Promise<TicketingSnapshot> {
    const run = async () => {
      await this.wait();
      const draft = structuredClone(await this.current());
      fn(draft);
      draft.version += 1;
      this.snapshot = draft;
      await writeMockSnapshot(draft);
      return structuredClone(draft);
    };
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async bootstrap() {
    await this.wait();
    return structuredClone(await this.current());
  }

  async getLegalDocuments(): Promise<LegalDocumentVersion[]> {
    const publishedAt = "2026-12-01T00:00:00.000Z";
    return [
      {
        document: "promoter_agreement",
        version: "2026-12-placeholder-v1",
        title: "Promoter Agreement",
        publishedAt,
      },
      {
        document: "platform_terms",
        version: "2026-12-placeholder-v1",
        title: "Platform Terms",
        publishedAt,
      },
      {
        document: "buyer_terms",
        version: "2026-12-placeholder-v1",
        title: "Buyer Terms",
        publishedAt,
      },
    ];
  }

  async getLegalStatus(): Promise<LegalStatus> {
    return { organizationId: DEMO_ORGANIZATION.id, required: false, missing: [] };
  }

  async acceptLegal(_documents: OrganizationSignupInput["documents"]): Promise<LegalStatus> {
    return this.getLegalStatus();
  }

  async createOrganization(input: OrganizationSignupInput) {
    if (!isValidOrgSlug(input.slug))
      throw new Error("That page address is not available. Try another one.");
    await this.mutate((draft) => {
      draft.mockOrganization = {
        id: DEMO_ORGANIZATION.id,
        name: input.name.trim(),
        slug: input.slug.trim().toLowerCase(),
        bio: "",
        links: [],
      };
    });
    return {
      id: DEMO_ORGANIZATION.id,
      name: input.name.trim(),
      slug: input.slug.trim().toLowerCase(),
    };
  }

  async refreshEventData() {
    return this.bootstrap();
  }
  subscribeEventSignals(_eventIds: string[], _onSignal: (eventId: string) => void) {
    return () => undefined;
  }

  async resetDemo() {
    await clearMockSnapshot();
    this.snapshot = createSeedSnapshot();
    await writeMockSnapshot(this.snapshot);
    return structuredClone(this.snapshot);
  }

  async claimOrder(_token: string): Promise<TicketingSnapshot> {
    throw new Error("Guest order claiming is available when connected to Supabase.");
  }

  async requestCancellation(input: { orderId: string; reason: string }) {
    let requestId = "";
    const snapshot = await this.mutate((draft) => {
      const order = draft.orders.find((candidate) => candidate.id === input.orderId);
      if (!order) throw new Error("Order not found.");
      requestId = uid("cancel");
      draft.cancellationRequests.unshift({
        id: requestId,
        orderId: order.id,
        eventId: order.eventId,
        reason: input.reason,
        status: "requested",
        createdAt: nowIso(),
      });
      draft.auditEvents.unshift(
        audit("cancellation.requested", order.id, { reason: input.reason }),
      );
    });
    return { snapshot, requestId };
  }

  resolveCancellation(input: { requestId: string; approve: boolean; note?: string }) {
    return this.mutate((draft) => {
      const request = draft.cancellationRequests.find((r) => r.id === input.requestId);
      if (request) request.status = input.approve ? "approved" : "declined";
      draft.auditEvents.unshift(
        audit(input.approve ? "cancellation.approved" : "cancellation.declined", input.requestId, {
          note: input.note || "",
        }),
      );
    });
  }

  createEvent(event: Event) {
    return this.mutate((draft) => {
      const created = { ...event, id: event.id || uid("evt") };
      draft.events.unshift(created);
      draft.auditEvents.unshift(audit("event.created", created.name));
    });
  }

  updateEvent(event: Event) {
    return this.mutate((draft) => {
      const index = draft.events.findIndex((candidate) => candidate.id === event.id);
      if (index < 0) throw new Error("Event not found.");
      // Like the server: new ticket types get real ids, and every save is a new version.
      const saved = structuredClone(normalizeSetup(event));
      saved.tiers = saved.tiers.map((tier) =>
        tier.id.startsWith("new-") ? { ...tier, id: crypto.randomUUID() } : tier,
      );
      saved.ticketingVersion = (event.ticketingVersion ?? 0) + 1;
      draft.events[index] = saved;
      draft.auditEvents.unshift(audit("event.updated", event.name));
    });
  }

  async saveEventScreen(input: EventScreenSave) {
    // Same checks as production, so the demo refuses what production would.
    const problems = setupProblems(normalizeSetup(input.event));
    if (problems.length) throw new Error(problems.join(" "));
    if (input.isNew) {
      const eventId = uid("evt");
      const snapshot = await this.createEvent({ ...input.event, id: eventId, ticketingVersion: 0 });
      // New ticket types get real ids, like any later save.
      return {
        eventId,
        snapshot: await this.updateEvent(snapshot.events.find((e) => e.id === eventId)!),
      };
    }
    return { eventId: input.event.id, snapshot: await this.updateEvent(input.event) };
  }

  /** Demo flyers stay in this browser, shrunk (see shrinkImage), as a data address. */
  async uploadEventFlyer(image: Blob) {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("The flyer couldn't be read."));
      reader.readAsDataURL(image);
    });
  }

  async recordPageVisit(eventId: string) {
    const key = `covert-demo-visit-${eventId}-${new Date().toISOString().slice(0, 10)}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // Storage unavailable: count it anyway.
    }
    await this.mutate((draft) => {
      const event = draft.events.find((candidate) => candidate.id === eventId);
      if (event) event.pageVisits = (event.pageVisits ?? 0) + 1;
    });
  }

  deleteEvent(id: string) {
    return this.mutate((draft) => {
      const event = draft.events.find((candidate) => candidate.id === id);
      draft.events = draft.events.filter((candidate) => candidate.id !== id);
      draft.auditEvents.unshift(audit("event.deleted", event?.name ?? id));
    });
  }

  async unlockEvent(eventId: string, accessCode: string) {
    const snapshot = await this.current();
    const event = snapshot.events.find((candidate) => candidate.id === eventId);
    const clean = accessCode.trim().toUpperCase();
    if (!event?.tiers.some((tier) => tier.accessCode?.toUpperCase() === clean)) {
      throw new Error("That access code is not valid for this event.");
    }
    return structuredClone(snapshot);
  }

  async checkout(raw: CheckoutInput): Promise<CheckoutResult> {
    const input = checkoutInputSchema.parse(raw);
    if (input.demoPaymentResult === "cancelled")
      throw new Error("Demo payment was cancelled. No order was created.");
    if (input.demoPaymentResult === "failed")
      throw new Error("Demo payment failed. No order was created.");
    let createdTickets: TicketRecord[] = [];
    let createdOrder: Order | null = null;
    const snapshot = await this.mutate((draft) => {
      const event = draft.events.find((candidate) => candidate.id === input.eventId);
      if (!event || event.status !== "Live") throw new Error("This event is not accepting orders.");
      const tier = event.tiers.find((candidate) => candidate.id === input.tierId);
      if (!tier) throw new Error("Ticket tier not found.");
      const remaining = tier.quantity - tier.sold;
      if (input.quantity > remaining)
        throw new Error(remaining ? `Only ${remaining} passes remain.` : "Sold out.");

      const subtotal = money(tier.price * input.quantity);
      const promo = input.promoCode
        ? event.promoCodes?.find(
            (candidate) => candidate.code.toUpperCase() === input.promoCode?.toUpperCase(),
          )
        : undefined;
      if (input.promoCode && !promo) throw new Error("Promo code is not valid.");
      const discount = promo
        ? money(
            Math.min(
              subtotal,
              promo.discountType === "percent" ? subtotal * (promo.value / 100) : promo.value,
            ),
          )
        : 0;
      const finance = draft.mockFinance || defaultFinance();
      const serviceFee =
        tier.price === 0 || event.isRSVPOnly
          ? 0
          : serviceFeeFor(
              {
                ...finance.platform,
                bps: finance.feeOverrides["demo-org"] ?? finance.platform.bps,
              },
              subtotal - discount,
              input.quantity,
            );
      const total = money(subtotal - discount + serviceFee);
      const customerKey = input.customerInfo.email.trim().toLowerCase();
      let customer = draft.customers.find(
        (candidate) => candidate.email.toLowerCase() === customerKey,
      );
      if (!customer) {
        customer = {
          id: uid("fan"),
          name: input.customerInfo.name,
          email: input.customerInfo.email,
          phone: input.customerInfo.phone,
          city: event.city,
          lastEvent: event.name,
          totalTickets: 0,
          tags: [],
          ltv: 0,
          smsOptIn: input.marketingConsent.sms,
          emailOptIn: input.marketingConsent.email,
          ghlSynced: false,
          lifecycleStage: "Ticket Buyer",
          history: [],
          commsLog: [],
        };
        draft.customers.unshift(customer);
      }
      customer.name = input.customerInfo.name;
      customer.phone = input.customerInfo.phone;
      customer.lastEvent = event.name;
      customer.totalTickets += input.quantity;
      customer.ltv = money(customer.ltv + total);
      customer.smsOptIn = customer.smsOptIn || input.marketingConsent.sms;
      customer.emailOptIn = customer.emailOptIn || input.marketingConsent.email;
      customer.tags = [
        ...new Set([
          ...customer.tags,
          tier.name.toLowerCase().includes("vip") ? "VIP" : "Ticket Buyer",
        ]),
      ];
      customer.history.unshift({
        eventId: event.id,
        eventName: event.name,
        date: event.date,
        tickets: input.quantity,
        amount: total,
      });

      tier.sold += input.quantity;
      event.ticketsSold += input.quantity;
      event.revenue = money(event.revenue + total);
      if (promo) promo.usageCount += 1;

      const orderId = uid("ord");
      createdTickets = Array.from({ length: input.quantity }, (_, index) => {
        const code = `CO-${event.id.slice(-4).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        return {
          id: uid("ticket"),
          orderId,
          code,
          qrPayload: mockQr(code, event.id),
          eventId: event.id,
          eventName: event.name,
          tierName: tier.name,
          quantity: 1,
          admissionNumber: index + 1,
          admissionCount: input.quantity,
          pricePaid: money(total / input.quantity),
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          customerEmail: customer.email,
          purchasedAt: nowIso(),
          checkedIn: false,
          status: "valid",
          syncStatus: "confirmed",
        };
      });
      draft.tickets.unshift(...createdTickets);
      createdOrder = {
        id: orderId,
        eventId: event.id,
        eventName: event.name,
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        customerPhone: customer.phone,
        status: "confirmed",
        paymentStatus: total === 0 ? "free" : "demo-paid",
        channel: "online",
        subtotal,
        discount,
        serviceFee,
        total,
        createdAt: nowIso(),
        lineItems: [
          {
            id: uid("line"),
            tierId: tier.id,
            tierName: tier.name,
            quantity: input.quantity,
            unitPrice: tier.price,
            subtotal,
          },
        ],
        ticketIds: createdTickets.map((ticket) => ticket.id),
      };
      draft.orders.unshift(createdOrder);
      draft.notifications.unshift(
        notification(
          total === 0 ? "New RSVP" : "Demo Order Confirmed",
          `${customer.name} reserved ${input.quantity} × ${tier.name}.`,
          "success",
        ),
      );
      draft.auditEvents.unshift(
        audit("order.created", orderId, {
          total,
          quantity: input.quantity,
          demo: true,
        }),
      );
    });
    if (!createdOrder) throw new Error("Order could not be created.");
    return {
      snapshot,
      tickets: structuredClone(createdTickets),
      order: structuredClone(createdOrder),
    };
  }

  submitVipInquiry(raw: VipInquiryInput) {
    const input = vipInquirySchema.parse(raw);
    return this.mutate((draft) => {
      const event = draft.events.find((candidate) => candidate.id === input.eventId);
      const normalized = input.email?.toLowerCase();
      let customer = draft.customers.find(
        (candidate) => normalized && candidate.email.toLowerCase() === normalized,
      );
      if (!customer) {
        customer = {
          id: uid("fan"),
          name: input.name,
          phone: input.phone,
          email: input.email || "",
          city: event?.city,
          lastEvent: event?.name ?? "VIP inquiry",
          totalTickets: 0,
          tags: ["VIP", "Table"],
          ltv: 0,
          smsOptIn: false,
          emailOptIn: false,
          ghlSynced: false,
          lifecycleStage: "Lead",
          history: [],
          commsLog: [],
        };
        draft.customers.unshift(customer);
      }
      customer.tags = [...new Set([...customer.tags, "VIP", "Table"])];
      const note = `VIP table inquiry · ${input.guests} guests${input.notes ? ` · ${input.notes}` : ""}`;
      customer.staffNotes = customer.staffNotes ? `${customer.staffNotes}\n${note}` : note;
      draft.notifications.unshift(
        notification(
          "VIP table request",
          `${input.name} requested a table for ${input.guests}.`,
          "alert",
        ),
      );
      draft.auditEvents.unshift(audit("vip.inquiry", input.name, { guests: input.guests }));
    });
  }

  async scan(raw: ScanInput) {
    const input = scanInputSchema.parse(raw);
    let outcome: ScanOutcome = {
      status: "error",
      title: "Ticket Not Found",
      subtitle: "No pass matches that code.",
    };
    const snapshot = await this.mutate((draft) => {
      const query = input.codeOrPayload?.trim();
      const log = (fields: Partial<ScanEvent>) =>
        draft.scanEvents.unshift({
          id: uid("scan"),
          eventId: input.eventId,
          action: "check_in",
          result: "accepted",
          platform: "eventlink",
          method: query ? "scan" : "manual",
          deviceId: input.deviceId,
          timestamp: nowIso(),
          offline: input.offline,
          ...fields,
        });

      // An imported Eventbrite/Posh guest: picked from the list, or found by its barcode.
      const externals = draft.mockExternalTickets || [];
      const byCode = (guest: MockExternalTicket) =>
        Boolean(query && guest.barcode && scannedMatchesBarcode(query, guest.barcode));
      const external = input.externalTicketId
        ? externals.find((guest) => guest.id === input.externalTicketId)
        : !input.ticketId && query
          ? externals.find((guest) => guest.eventId === input.eventId && byCode(guest)) ||
            externals.find(byCode)
          : undefined;
      if (input.externalTicketId && !external) throw new Error("Ticket not found");
      if (external) {
        let result: ScanEvent["result"];
        if (external.eventId !== input.eventId) result = "wrong_event";
        else if (external.status !== "valid") result = "revoked";
        else if (external.admitted >= external.admissions) result = "duplicate";
        else {
          result = "accepted";
          external.admitted += 1;
        }
        log({
          result,
          platform: external.platform,
          externalTicketId: external.id,
          scannedCode: query,
          externalOrderRef: external.orderRef,
        });
        const text = describeDoorResult({
          result,
          platform: external.platform,
          admitted: external.admitted,
          admissions: external.admissions,
          holderName: external.holderName,
        });
        outcome = {
          status: text.status,
          title: text.title,
          subtitle: text.subtitle,
          provisional: input.offline && result === "accepted",
          platform: external.platform,
          externalOrderRef: external.orderRef,
          externalTicketId: external.id,
          holderName: external.holderName,
          ticketType: external.ticketType,
          admissions: external.admissions,
          admitted: external.admitted,
        };
        return;
      }

      const parsedPayload = parseMockQr(query);
      const ticket = input.ticketId
        ? draft.tickets.find((candidate) => candidate.id === input.ticketId)
        : draft.tickets.find(
            (candidate) =>
              candidate.code.toUpperCase() === (parsedPayload?.code ?? query)?.toUpperCase() ||
              candidate.qrPayload === query,
          );
      if (!ticket) {
        if (query && !input.ticketId) {
          // On no list (a Posh QR, say): kept in the scan log as evidence.
          log({ result: "invalid", platform: "unknown", scannedCode: query });
          const text = describeDoorResult({ result: "invalid", platform: "unknown" });
          outcome = {
            status: text.status,
            title: text.title,
            subtitle: text.subtitle,
            platform: "unknown",
            unknownCode: true,
          };
        }
        return;
      }
      if (
        parsedPayload &&
        (!parsedPayload.valid ||
          parsedPayload.eventId !== ticket.eventId ||
          ticket.qrPayload !== query)
      ) {
        outcome = {
          status: "error",
          title: "Invalid signature",
          subtitle: "The demo pass signature does not match.",
          platform: "eventlink",
        };
        return;
      }
      if (ticket.eventId !== input.eventId) {
        log({ result: "wrong_event", ticketId: ticket.id });
        outcome = {
          status: "error",
          title: "Wrong event",
          subtitle: `This pass is for ${ticket.eventName}.`,
          ticket,
          platform: "eventlink",
        };
        return;
      }
      if (ticket.status === "revoked" || ticket.status === "refunded") {
        log({ result: "revoked", ticketId: ticket.id });
        outcome = {
          status: "error",
          title: "Pass revoked",
          subtitle: "This admission is no longer valid.",
          ticket,
          platform: "eventlink",
        };
        return;
      }
      if (ticket.checkedIn) {
        log({ result: "duplicate", ticketId: ticket.id });
        outcome = {
          status: "error",
          title: "Already scanned",
          subtitle: `${ticket.customerName} entered at ${ticket.checkedInAt ?? "the door"}.`,
          ticket,
          platform: "eventlink",
        };
        return;
      }
      ticket.checkedIn = true;
      ticket.checkedInAt = shortTime();
      ticket.syncStatus = input.offline ? "offline-pending" : "confirmed";
      const event = draft.events.find((candidate) => candidate.id === ticket.eventId);
      if (event) event.checkedIn = Math.min(event.ticketsSold, event.checkedIn + 1);
      log({ result: "accepted", ticketId: ticket.id, eventId: ticket.eventId });
      draft.auditEvents.unshift(
        audit("ticket.checked_in", ticket.code, { offline: input.offline }),
      );
      outcome = {
        status: "success",
        title: input.offline ? "Valid · queued offline" : "Valid pass",
        subtitle: `${ticket.tierName} · Admission ${ticket.admissionNumber ?? 1} of ${ticket.admissionCount ?? 1}`,
        ticket: structuredClone(ticket),
        provisional: input.offline,
        platform: "eventlink",
      };
    });
    return { snapshot, outcome };
  }

  async reconcileOfflineScans() {
    let confirmed = 0;
    let conflicts = 0;
    const snapshot = await this.mutate((draft) => {
      for (const ticket of draft.tickets.filter(
        (candidate) => candidate.syncStatus === "offline-pending",
      )) {
        const checkIns = draft.scanEvents.filter(
          (event) =>
            event.ticketId === ticket.id &&
            event.action === "check_in" &&
            event.result === "accepted",
        );
        if (checkIns.length > 1) {
          ticket.syncStatus = "conflict";
          conflicts += 1;
          draft.scanEvents.unshift({
            id: uid("scan"),
            eventId: ticket.eventId,
            ticketId: ticket.id,
            action: "check_in",
            result: "duplicate",
            platform: "eventlink",
            method: "scan",
            deviceId: "mock-reconciler",
            timestamp: nowIso(),
            offline: false,
          });
        } else {
          ticket.syncStatus = "confirmed";
          confirmed += 1;
        }
      }
      if (confirmed || conflicts) {
        draft.auditEvents.unshift(
          audit("scanner.reconciled", `${confirmed} confirmed, ${conflicts} conflicts`),
        );
        draft.notifications.unshift(
          notification(
            "Offline scans reconciled",
            `${confirmed} confirmed · ${conflicts} conflicts`,
            conflicts ? "alert" : "success",
          ),
        );
      }
    });
    return { snapshot, confirmed, conflicts };
  }

  reverseCheckIn(ticketId: string) {
    return this.mutate((draft) => {
      const ticket = draft.tickets.find((candidate) => candidate.id === ticketId);
      if (!ticket) throw new Error("Ticket not found.");
      if (!ticket.checkedIn) return;
      ticket.checkedIn = false;
      ticket.checkedInAt = undefined;
      ticket.syncStatus = "confirmed";
      const event = draft.events.find((candidate) => candidate.id === ticket.eventId);
      if (event) event.checkedIn = Math.max(0, event.checkedIn - 1);
      draft.scanEvents.unshift({
        id: uid("scan"),
        eventId: ticket.eventId,
        ticketId: ticket.id,
        action: "reversal",
        result: "reversed",
        platform: "eventlink",
        method: "manual",
        deviceId: "mock-door-01",
        timestamp: nowIso(),
        offline: false,
      });
      draft.auditEvents.unshift(audit("ticket.check_in_reversed", ticket.code));
    });
  }

  async reverseExternalCheckIn(eventId: string, externalTicketId: string) {
    await this.mutate((draft) => {
      const guest = (draft.mockExternalTickets || []).find((g) => g.id === externalTicketId);
      if (!guest) throw new Error("Ticket not found");
      if (guest.admitted <= 0) throw new Error("Nobody on this ticket is checked in");
      guest.admitted -= 1;
      draft.scanEvents.unshift({
        id: uid("scan"),
        eventId,
        externalTicketId,
        action: "reversal",
        result: "reversed",
        platform: guest.platform,
        method: "manual",
        deviceId: "mock-door-01",
        timestamp: nowIso(),
        offline: false,
        externalOrderRef: guest.orderRef,
      });
    });
  }

  async listExternalTickets(eventId: string): Promise<ExternalTicket[]> {
    const snapshot = await this.current();
    return (snapshot.mockExternalTickets || [])
      .filter((guest) => guest.eventId === eventId)
      .sort((a, b) => a.holderName.localeCompare(b.holderName))
      .map(({ attendeeRef: _ref, ...guest }) => structuredClone(guest));
  }

  async importExternalTickets(
    eventId: string,
    platform: "eventbrite" | "posh",
    rows: ExternalTicketInput[],
    _source: string,
  ): Promise<ImportSummary> {
    if (rows.length > 20000) throw new Error("Import up to 20,000 guests at a time");
    const summary = { added: 0, updated: 0, unchanged: 0 };
    await this.mutate((draft) => {
      draft.mockExternalTickets ||= [];
      for (const row of rows) {
        const ref = row.externalAttendeeRef.trim();
        if (!ref) continue;
        const existing = draft.mockExternalTickets.find(
          (g) => g.eventId === eventId && g.platform === platform && g.attendeeRef === ref,
        );
        const next = {
          orderRef: row.externalOrderRef,
          barcode: row.barcode || undefined,
          holderName: row.holderName,
          email: row.email,
          phone: row.phone,
          ticketType: row.ticketType,
          admissions: Math.min(100, Math.max(1, row.admissions || 1)),
          status: row.status,
          amountMinor: row.amountMinor ?? existing?.amountMinor,
          currency:
            row.amountMinor !== undefined
              ? (row.currency || "USD").toUpperCase()
              : existing?.currency,
        };
        if (!existing) {
          draft.mockExternalTickets.push({
            id: uid("ext"),
            eventId,
            platform,
            attendeeRef: ref,
            admitted: 0,
            importedAt: nowIso(),
            ...next,
          });
          summary.added += 1;
        } else if (
          (Object.keys(next) as (keyof typeof next)[]).some((key) => existing[key] !== next[key])
        ) {
          Object.assign(existing, next, { importedAt: nowIso() });
          summary.updated += 1;
        } else summary.unchanged += 1;
      }
    });
    return summary;
  }

  async getEventbriteStatus(): Promise<EventbriteStatus> {
    // The demo can't sign in to Eventbrite; production connects through Eventbrite's own sign-in.
    return { available: false, connected: false, account: "" };
  }

  async connectEventbrite(_returnUrl: string): Promise<{ url: string }> {
    throw new Error("Eventbrite connects in the live app. In the demo, try a Posh CSV instead.");
  }

  async completeEventbrite(_code: string, _state: string): Promise<void> {
    throw new Error("Eventbrite connects in the live app.");
  }

  async disconnectEventbrite(): Promise<EventbriteStatus> {
    return this.getEventbriteStatus();
  }

  async listEventbriteEvents(): Promise<EventbriteEventSummary[]> {
    return [];
  }

  async importEventbriteEvent(
    _eventId: string,
    _eventbriteEventId: string,
  ): Promise<ImportSummary> {
    throw new Error("Eventbrite connects in the live app.");
  }

  async getScanLog(
    eventId: string,
    options: { platform?: DoorPlatform; limit?: number; offset?: number } = {},
  ): Promise<ScanLogEntry[]> {
    const snapshot = await this.current();
    const devices = new Map(snapshot.scannerDevices.map((d) => [d.id, d]));
    const team = new Map((snapshot.mockTeam || []).map((m) => [m.userId, m.name]));
    const guests = new Map((snapshot.mockExternalTickets || []).map((g) => [g.id, g]));
    const tickets = new Map(snapshot.tickets.map((t) => [t.id, t]));
    const offset = options.offset ?? 0;
    return snapshot.scanEvents
      .filter(
        (s) => s.eventId === eventId && (!options.platform || s.platform === options.platform),
      )
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(offset, offset + (options.limit ?? 500))
      .map((s) => {
        const device = devices.get(s.deviceId);
        const guest = s.externalTicketId ? guests.get(s.externalTicketId) : undefined;
        const ticket = s.ticketId ? tickets.get(s.ticketId) : undefined;
        return {
          id: s.id,
          occurredAt: s.timestamp,
          action: s.action,
          result: s.result,
          platform: s.platform,
          method: s.method,
          offline: s.offline,
          staff: s.staffName || (device && team.get(device.userId)) || "Staff",
          device: device?.name || "",
          code: s.scannedCode || "",
          orderRef: s.externalOrderRef || ticket?.orderId || "",
          holderName: guest?.holderName || ticket?.customerName || "",
          ticketId: s.ticketId,
          externalTicketId: s.externalTicketId,
        };
      });
  }

  async getOrderEvidence(target: {
    ticketId?: string;
    externalTicketId?: string;
  }): Promise<OrderEvidence> {
    const snapshot = await this.current();
    const ticket = target.ticketId
      ? snapshot.tickets.find((t) => t.id === target.ticketId)
      : undefined;
    const guest = target.externalTicketId
      ? (snapshot.mockExternalTickets || []).find((g) => g.id === target.externalTicketId)
      : undefined;
    if (!ticket && !guest) throw new Error("Ticket not found");
    const eventId = (ticket || guest)!.eventId;
    const event = snapshot.events.find((e) => e.id === eventId);
    const log = await this.getScanLog(eventId, { limit: 10000 });
    const scans = log
      .filter((s) =>
        ticket ? s.ticketId === ticket.id : s.externalTicketId === target.externalTicketId,
      )
      .reverse()
      .map(({ occurredAt, action, result, method, offline, staff, device }) => ({
        occurredAt,
        action,
        result,
        method,
        offline,
        staff,
        device,
      }));
    return {
      platform: ticket ? "eventlink" : guest!.platform,
      event: event
        ? { id: event.id, name: event.name, date: event.date, venue: event.venue || "" }
        : null,
      orderRef: ticket ? ticket.orderId || ticket.code : guest!.orderRef,
      purchasedAt: ticket?.purchasedAt,
      holderName: ticket ? ticket.customerName : guest!.holderName,
      email: ticket ? ticket.customerEmail : guest!.email,
      ticketType: ticket ? ticket.tierName : guest!.ticketType,
      admissions: ticket ? 1 : guest!.admissions,
      status: ticket ? ticket.status : guest!.status,
      totalMinor: ticket ? Math.round((ticket.pricePaid || 0) * 100) : undefined,
      scans,
    };
  }

  // --- Fan list (the demo builds it the way the database does: src/covert/demo/demoFans.ts) --

  async queryFans(
    filter: FanFilter,
    options: { sort?: FanSort; limit?: number; offset?: number } = {},
  ): Promise<FanPage> {
    const rows = buildFanRows(await this.current()).filter((row) => fanMatches(row, filter));
    const sort = options.sort ?? "spent";
    rows.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "events")
        return b.eventsCount - a.eventsCount || totalSpentMinor(b) - totalSpentMinor(a);
      if (sort === "recent") return (b.lastEventDate || "").localeCompare(a.lastEventDate || "");
      if (sort === "newest") return b.createdAt.localeCompare(a.createdAt);
      return totalSpentMinor(b) - totalSpentMinor(a) || a.name.localeCompare(b.name);
    });
    const offset = options.offset ?? 0;
    return { total: rows.length, rows: rows.slice(offset, offset + (options.limit ?? 100)) };
  }

  async exportFans(filter: FanFilter, sort: FanSort = "spent"): Promise<FanRow[]> {
    return (await this.queryFans(filter, { sort, limit: Number.MAX_SAFE_INTEGER })).rows;
  }

  async getFanProfile(fanId: string): Promise<FanProfile> {
    return buildFanProfile(await this.current(), fanId);
  }

  /** An imported-only guest becomes a demo customer the first time staff change them. */
  private materializeFan(draft: TicketingSnapshot, fanId: string): Customer {
    const existing = draft.customers.find((c) => c.id === fanId);
    if (existing) return existing;
    const row = buildFanRows(draft).find((r) => r.id === fanId);
    if (!row) throw new Error("Fan not found");
    const customer: Customer = {
      id: row.id,
      name: row.name,
      email: row.email || "",
      phone: row.phone || "",
      city: "",
      lastEvent: "",
      totalTickets: 0,
      tags: [],
      ltv: 0,
      smsOptIn: false,
      emailOptIn: false,
      emailState: "not_asked",
      smsState: "not_asked",
      lifecycleStage: "Ticket Buyer",
      history: [],
    };
    draft.customers.push(customer);
    return customer;
  }

  async saveFanDetails(input: {
    id: string;
    version: number;
    stage: FanStage;
    tags: string[];
    notes: string;
    tableNumber?: string;
  }): Promise<FanProfile> {
    const stages: Record<FanStage, NonNullable<Customer["lifecycleStage"]>> = {
      lead: "Lead",
      ticket_buyer: "Ticket Buyer",
      repeat_fan: "Repeat Fan",
      vip: "VIP",
    };
    await this.mutate((draft) => {
      const customer = this.materializeFan(draft, input.id);
      if ((customer.version || 0) !== input.version)
        throw new Error("Fan profile changed elsewhere");
      customer.lifecycleStage = stages[input.stage];
      customer.tags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))];
      customer.staffNotes = input.notes;
      customer.tableNumber = input.tableNumber || undefined;
      customer.version = (customer.version || 0) + 1;
    });
    return this.getFanProfile(input.id);
  }

  async setFanConsent(fanId: string, channel: "email" | "sms", state: "granted" | "revoked") {
    if (channel === "sms" && state === "granted")
      throw new Error(
        'The fan has to opt in to texts themselves: tick "Text me" at checkout or reply START',
      );
    await this.mutate((draft) => {
      const customer = this.materializeFan(draft, fanId);
      if (channel === "email") {
        customer.emailState = state === "granted" ? "opted_in" : "turned_off";
        customer.emailOptIn = state === "granted";
      } else {
        customer.smsState = "turned_off";
        customer.smsOptIn = false;
      }
    });
    return this.getFanProfile(fanId);
  }

  async mergeFans(keepId: string, mergeId: string) {
    if (keepId === mergeId) throw new Error("Choose two different fans");
    await this.mutate((draft) => {
      const keep = this.materializeFan(draft, keepId);
      const guestsOf = guestFans(draft);
      for (const guest of draft.mockExternalTickets || []) {
        if (guestsOf.get(guest.id) === mergeId) guest.fanId = keep.id;
      }
      const gone = draft.customers.find((c) => c.id === mergeId);
      if (gone) {
        for (const order of draft.orders)
          if (order.customerId === gone.id) order.customerId = keep.id;
        for (const ticket of draft.tickets)
          if (ticket.customerId === gone.id) ticket.customerId = keep.id;
        keep.tags = [...new Set([...keep.tags, ...gone.tags])];
        keep.staffNotes =
          [keep.staffNotes, gone.staffNotes].filter(Boolean).join("\n\n") || undefined;
        if (!keep.phone && gone.phone) keep.phone = gone.phone;
        draft.customers = draft.customers.filter((c) => c.id !== gone.id);
      }
      draft.auditEvents.unshift(audit("ticketing.fans_merged", keep.name, { merged: mergeId }));
    });
    return this.getFanProfile(keepId);
  }

  async listSegments(): Promise<FanSegment[]> {
    return structuredClone((await this.current()).mockSegments || []);
  }

  async saveSegment(name: string, filter: FanFilter, id?: string): Promise<FanSegment> {
    const clean = name.trim();
    if (!clean || clean.length > 160) throw new Error("Name the segment (up to 160 characters)");
    let saved: FanSegment | undefined;
    await this.mutate((draft) => {
      draft.mockSegments ||= [];
      if (
        draft.mockSegments.some((s) => s.name.toLowerCase() === clean.toLowerCase() && s.id !== id)
      )
        throw new Error("A segment with that name already exists");
      const existing = id ? draft.mockSegments.find((s) => s.id === id) : undefined;
      if (id && !existing) throw new Error("Segment not found");
      saved = { id: existing?.id || uid("segment"), name: clean, filter, updatedAt: nowIso() };
      draft.mockSegments = [saved, ...draft.mockSegments.filter((s) => s.id !== saved!.id)];
    });
    return saved!;
  }

  async deleteSegment(id: string) {
    await this.mutate((draft) => {
      draft.mockSegments = (draft.mockSegments || []).filter((s) => s.id !== id);
    });
  }

  async getUnsubscribeInfo(token: string) {
    if (token !== "demo") throw new Error("This unsubscribe link isn't valid.");
    return { organizationName: "EventLink Demo", unsubscribed: false };
  }

  async unsubscribe(token: string) {
    if (token !== "demo") throw new Error("This unsubscribe link isn't valid.");
    return { organizationName: "EventLink Demo" };
  }

  async setPlatformPostalAddress(address: string) {
    await this.mutate((draft) => {
      draft.mockPostalAddress = address.trim();
      draft.mockFinance.platform = { ...draft.mockFinance.platform, postalAddress: address.trim() };
    });
  }

  // --- Promoter page (the demo has one organization) -----------------------------------------

  async getPublicOrganization(slug: string): Promise<PublicOrganization | null> {
    const org = (await this.current()).mockOrganization || DEMO_ORGANIZATION;
    return org.slug === slug.trim().toLowerCase() ? structuredClone(org) : null;
  }

  async getPublicExternalListings(slug: string): Promise<ExternalListing[]> {
    const snapshot = await this.current();
    const org = snapshot.mockOrganization || DEMO_ORGANIZATION;
    if (org.slug !== slug.trim().toLowerCase()) return [];
    const now = Date.now();
    const cutoff = now - 90 * 24 * 60 * 60 * 1000;
    const visible = (snapshot.mockExternalListings || []).filter(
      (l) => !l.hidden && new Date(l.startsAt).getTime() > cutoff,
    );
    const upcoming = visible
      .filter((l) => new Date(l.startsAt).getTime() >= now)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const past = visible
      .filter((l) => new Date(l.startsAt).getTime() < now)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    return structuredClone([...upcoming, ...past]).map(({ externalRef: _ref, ...l }) => ({
      ...l,
      hidden: false,
    }));
  }

  async getMyOrganization(): Promise<MyOrganization> {
    const org = (await this.current()).mockOrganization || DEMO_ORGANIZATION;
    return { ...structuredClone(org), canEditProfile: true, canManageListings: true };
  }

  async updateOrganization(changes: {
    name?: string;
    slug?: string;
    logoUrl?: string | null;
    bio?: string;
    links?: ProfileLink[];
  }): Promise<MyOrganization> {
    await this.mutate((draft) => {
      const org = structuredClone(draft.mockOrganization || DEMO_ORGANIZATION);
      if (changes.name !== undefined) {
        const name = changes.name.trim();
        if (!name || name.length > 160)
          throw new Error("Give your organization a name (up to 160 characters)");
        org.name = name;
      }
      if (changes.slug !== undefined) {
        const slug = changes.slug.trim().toLowerCase();
        if (slug !== org.slug && !isValidOrgSlug(slug))
          throw new Error("That page address is not available. Try another one.");
        org.slug = slug;
      }
      if (changes.logoUrl !== undefined) {
        if (changes.logoUrl && !/^(https:\/\/|data:image\/)/.test(changes.logoUrl))
          throw new Error("Use an https link for the logo");
        org.logoUrl = changes.logoUrl || undefined;
      }
      if (changes.bio !== undefined) {
        if (changes.bio.trim().length > 300) throw new Error("Keep the bio under 300 characters");
        org.bio = changes.bio.trim();
      }
      if (changes.links !== undefined) {
        if (changes.links.length > 6) throw new Error("Add up to 6 links");
        if (changes.links.some((l) => !/^https:\/\/\S+$/.test(l.url)))
          throw new Error("Use an https link (up to 500 characters)");
        org.links = changes.links.map((l) => ({ kind: l.kind, url: l.url.trim() }));
      }
      draft.mockOrganization = org;
    });
    return this.getMyOrganization();
  }

  async checkSlugAvailable(slug: string) {
    const org = (await this.current()).mockOrganization || DEMO_ORGANIZATION;
    return isValidOrgSlug(slug) && slug !== org.slug;
  }

  async listExternalListings(): Promise<ExternalListing[]> {
    return structuredClone((await this.current()).mockExternalListings || []).sort((a, b) =>
      b.startsAt.localeCompare(a.startsAt),
    );
  }

  async saveExternalListing(input: ExternalListingInput): Promise<ExternalListing> {
    if (!input.title.trim() || input.title.trim().length > 160)
      throw new Error("Name the event (up to 160 characters)");
    if (!/^https:\/\/\S+$/.test(input.ticketUrl)) throw new Error("Add the ticket link (https)");
    if (input.imageUrl && !/^(https:\/\/|data:image\/)/.test(input.imageUrl))
      throw new Error("Use an https link for the flyer");
    if (Number.isNaN(new Date(input.startsAt).getTime())) throw new Error("Add the date and time");
    let saved: ExternalListing | undefined;
    await this.mutate((draft) => {
      draft.mockExternalListings ||= [];
      const existing =
        (input.id && draft.mockExternalListings.find((l) => l.id === input.id)) ||
        (input.externalRef &&
          draft.mockExternalListings.find(
            (l) => l.platform === input.platform && l.externalRef === input.externalRef,
          )) ||
        undefined;
      if (input.id && !existing) throw new Error("Event not found");
      saved = {
        id: existing?.id || uid("listing"),
        platform: input.platform,
        title: input.title.trim(),
        startsAt: new Date(input.startsAt).toISOString(),
        venue: (input.venue || "").trim(),
        city: (input.city || "").trim(),
        imageUrl: input.imageUrl || undefined,
        ticketUrl: input.ticketUrl.trim(),
        externalRef: input.externalRef || existing?.externalRef,
        hidden: input.hidden ?? existing?.hidden ?? false,
      };
      draft.mockExternalListings = [
        saved,
        ...draft.mockExternalListings.filter((l) => l.id !== saved!.id),
      ];
    });
    return saved!;
  }

  async deleteExternalListing(id: string) {
    await this.mutate((draft) => {
      draft.mockExternalListings = (draft.mockExternalListings || []).filter((l) => l.id !== id);
    });
  }

  async uploadBrandImage(image: Blob) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(image.type))
      throw new Error("Use a JPG, PNG or WebP image.");
    // The demo keeps images in the browser (no upload).
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error("Couldn't read the image."));
      reader.readAsDataURL(image);
    });
  }

  async getPoshCapture() {
    const snapshot = await this.current();
    return {
      url: "https://demo.eventlink.invalid/functions/v1/ticketing-posh-capture?token=demo",
      captures: structuredClone(snapshot.mockPoshCaptures || []),
    };
  }

  revokeScannerDevice(deviceId: string) {
    return this.mutate((draft) => {
      const device = draft.scannerDevices.find((candidate) => candidate.id === deviceId);
      if (!device) throw new Error("Scanner device not found.");
      device.status = "revoked";
      device.revokedAt = nowIso();
      draft.auditEvents.unshift(audit("scanner.revoked", device.name));
    });
  }

  setScannerAssignment(input: {
    eventId: string;
    userId: string;
    active: boolean;
    validFrom?: string;
    validUntil?: string;
  }) {
    return this.mutate((draft) => {
      draft.scannerAssignments = draft.scannerAssignments.filter(
        (assignment) => assignment.eventId !== input.eventId || assignment.userId !== input.userId,
      );
      const member = (draft.mockTeam ||= defaultTeam()).find((m) => m.userId === input.userId);
      if (input.active && member && ["manager", "full", "door"].includes(member.level)) {
        throw new Error(
          'They already scan every event. Choose "Door · chosen events" for them first.',
        );
      }
      if (input.active)
        draft.scannerAssignments.push({
          eventId: input.eventId,
          userId: input.userId,
          validFrom: input.validFrom,
          validUntil: input.validUntil,
        });
      if (member && member.level !== "manager") {
        member.doorEventIds = draft.scannerAssignments
          .filter((a) => a.userId === input.userId)
          .map((a) => a.eventId);
        member.level = member.doorEventIds.length ? "event_door" : "none";
      }
    });
  }

  async issueWalkUp(input: {
    eventId: string;
    productId: string;
    customerName: string;
    customerPhone: string;
    tierName: string;
    quantity: number;
    pricePaid: number;
    isComp: boolean;
  }) {
    let first: TicketRecord | null = null;
    const snapshot = await this.mutate((draft) => {
      const event = draft.events.find((candidate) => candidate.id === input.eventId);
      if (!event) throw new Error("Event not found.");
      const customer: Customer = {
        id: uid("fan"),
        name: input.customerName,
        phone: input.customerPhone,
        email: "",
        city: event.city,
        lastEvent: event.name,
        totalTickets: input.quantity,
        tags: [input.isComp ? "Comp" : "Walk-Up"],
        ltv: input.isComp ? 0 : input.pricePaid,
        smsOptIn: false,
        emailOptIn: false,
        ghlSynced: false,
        lifecycleStage: "Ticket Buyer",
        history: [
          {
            eventId: event.id,
            eventName: event.name,
            date: event.date,
            tickets: input.quantity,
            amount: input.pricePaid,
          },
        ],
        commsLog: [],
      };
      draft.customers.unshift(customer);
      const orderId = uid("ord");
      const tickets = Array.from({ length: input.quantity }, (_, index): TicketRecord => {
        const code = `CO-DOOR-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
        return {
          id: uid("ticket"),
          orderId,
          code,
          qrPayload: mockQr(code, event.id),
          eventId: event.id,
          eventName: event.name,
          tierName: input.isComp ? "Door Comp" : input.tierName,
          quantity: 1,
          admissionNumber: index + 1,
          admissionCount: input.quantity,
          pricePaid: money(input.pricePaid / input.quantity),
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          customerEmail: "",
          purchasedAt: nowIso(),
          checkedIn: true,
          checkedInAt: shortTime(),
          status: "valid",
          syncStatus: "confirmed",
        };
      });
      first = tickets[0];
      draft.tickets.unshift(...tickets);
      event.ticketsSold += input.quantity;
      event.checkedIn += input.quantity;
      event.revenue = money(event.revenue + (input.isComp ? 0 : input.pricePaid));
      draft.orders.unshift({
        id: orderId,
        eventId: event.id,
        eventName: event.name,
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: "",
        customerPhone: customer.phone,
        status: "confirmed",
        paymentStatus: input.isComp ? "free" : "demo-paid",
        channel: input.isComp ? "comp" : "door",
        subtotal: input.pricePaid,
        discount: 0,
        serviceFee: 0,
        total: input.pricePaid,
        createdAt: nowIso(),
        lineItems: [
          {
            id: uid("line"),
            tierId: "door",
            tierName: input.tierName,
            quantity: input.quantity,
            unitPrice: money(input.pricePaid / input.quantity),
            subtotal: input.pricePaid,
          },
        ],
        ticketIds: tickets.map((ticket) => ticket.id),
      });
      draft.auditEvents.unshift(
        audit(input.isComp ? "comp.issued" : "walkup.recorded", customer.name, {
          quantity: input.quantity,
        }),
      );
    });
    if (!first) throw new Error("Could not issue admission.");
    return { snapshot, ticket: first };
  }

  addCustomer(customer: Customer) {
    return this.mutate((draft) => {
      draft.customers.unshift({ ...customer, id: customer.id || uid("fan") });
      draft.auditEvents.unshift(audit("fan.created", customer.name));
    });
  }
  async loadMoreCustomers() {
    // The demo keeps every fan in memory, so there is never another page.
    return this.bootstrap();
  }
  updateCustomer(customer: Customer) {
    return this.mutate((draft) => {
      const index = draft.customers.findIndex((candidate) => candidate.id === customer.id);
      if (index < 0) throw new Error("Fan not found.");
      draft.customers[index] = structuredClone(customer);
      draft.auditEvents.unshift(audit("fan.updated", customer.name));
    });
  }
  messageCustomer(customerId: string, raw: DirectMessageInput) {
    const input = directMessageSchema.parse(raw);
    return this.mutate((draft) => {
      const customer = draft.customers.find((candidate) => candidate.id === customerId);
      if (!customer) throw new Error("Fan not found.");
      customer.commsLog = [
        {
          id: uid("delivery"),
          channel: input.channel,
          subject: input.subject,
          message: input.message,
          sentAt: "Just now · Mock delivered",
        },
        ...(customer.commsLog ?? []),
      ];
      draft.auditEvents.unshift(
        audit(`message.${input.channel}.sent`, customer.name, { mock: true }),
      );
    });
  }
  bulkCustomers(input: {
    customerIds: string[];
    action: "add-tag" | "sync-ghl" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) {
    return this.mutate((draft) => {
      draft.customers.forEach((customer) => {
        if (!input.customerIds.includes(customer.id)) return;
        if (input.action === "add-tag" && input.tag)
          customer.tags = [...new Set([...customer.tags, input.tag])];
        if (input.action === "set-stage" && input.lifecycleStage)
          customer.lifecycleStage = input.lifecycleStage;
      });
      draft.auditEvents.unshift(
        audit("fans.bulk_updated", `${input.customerIds.length} fans`, {
          action: input.action,
        }),
      );
    });
  }
  createCampaign(campaign: Campaign) {
    return this.mutate((draft) => {
      draft.campaigns.unshift({
        ...campaign,
        id: campaign.id || uid("campaign"),
      });
      draft.auditEvents.unshift(audit("campaign.created", campaign.name));
    });
  }
  dispatchCampaign(id: string) {
    return this.mutate((draft) => {
      const campaign = draft.campaigns.find((candidate) => candidate.id === id);
      if (!campaign) throw new Error("Campaign not found.");
      campaign.status = "sent";
      campaign.sentAt = "Just now";
      campaign.deliveryRate = "Mock 98.6%";
      campaign.engagementRate = "Mock 21.4%";
      draft.auditEvents.unshift(audit("campaign.dispatched", campaign.name, { mock: true }));
    });
  }
  deleteCampaign(id: string) {
    return this.mutate((draft) => {
      draft.campaigns = draft.campaigns.filter((candidate) => candidate.id !== id);
    });
  }
  toggleAutomation(id: string) {
    return this.mutate((draft) => {
      const rule = draft.automations.find((candidate) => candidate.id === id);
      if (!rule) throw new Error("Automation not found.");
      rule.enabled = !rule.enabled;
    });
  }
  updateAutomation(id: string, patch: Partial<AutomationRule>) {
    return this.mutate((draft) => {
      const index = draft.automations.findIndex((candidate) => candidate.id === id);
      if (index < 0) throw new Error("Automation not found.");
      draft.automations[index] = { ...draft.automations[index], ...patch, id };
    });
  }
  createAutomation(rule: Omit<AutomationRule, "id" | "sentCount">) {
    return this.mutate((draft) => {
      draft.automations.unshift({
        ...rule,
        id: uid("automation"),
        sentCount: 0,
      });
    });
  }
  deleteAutomation(id: string) {
    return this.mutate((draft) => {
      draft.automations = draft.automations.filter((candidate) => candidate.id !== id);
    });
  }
  async getFeeConfig(_eventId: string) {
    const finance = (await this.current()).mockFinance || defaultFinance();
    const bps = finance.feeOverrides["demo-org"] ?? finance.platform.bps;
    return {
      bps,
      fixed: finance.platform.fixed,
      ...(finance.platform.cap != null ? { cap: finance.platform.cap } : {}),
      paidCheckout: finance.platform.stripeMode !== "off",
    };
  }

  async previewAudience(
    definition: AudienceDefinition,
    channel: "sms" | "email" | "both",
  ): Promise<AudiencePreview> {
    const snap = await this.current();
    const ticketsBy = (fn: (t: TicketRecord) => boolean) =>
      new Set(snap.tickets.filter(fn).map((t) => t.customerId));
    let fans = snap.customers;
    if (definition.kind === "event_ticket_holders") {
      const ids = ticketsBy(
        (t) =>
          t.eventId === definition.event_id &&
          (definition.include_refunded || t.status === "valid") &&
          (definition.checked_in == null || Boolean(t.checkedIn) === definition.checked_in),
      );
      fans = fans.filter((c) => ids.has(c.id));
    } else if (definition.kind === "past_attendees") {
      const ids = ticketsBy((t) => Boolean(t.checkedIn));
      fans = fans.filter((c) => ids.has(c.id));
    } else if (definition.kind === "repeat_buyers") {
      fans = fans.filter((c) => c.totalTickets >= (definition.min_orders || 2));
    } else if (definition.kind === "fan_ids") {
      fans = fans.filter((c) => definition.fan_ids.includes(c.id));
    }
    const email = channel === "sms" ? 0 : fans.filter((c) => c.emailOptIn).length;
    const sms = channel === "email" ? 0 : fans.filter((c) => c.smsOptIn).length;
    const unique = fans.filter((c) =>
      channel === "sms"
        ? c.smsOptIn
        : channel === "email"
          ? c.emailOptIn
          : c.smsOptIn || c.emailOptIn,
    ).length;
    return { email, sms, unique, matched: fans.length };
  }

  async confirmPaidCheckout(_sessionId: string) {
    return { status: "confirmed" as const, snapshot: await this.bootstrap() };
  }

  async refundOrder(input: RefundOrderInput) {
    let refundId = "";
    const snapshot = await this.mutate((draft) => {
      const order = draft.orders.find((o) => o.id === input.orderId);
      if (!order) throw new Error("Order not found.");
      if (!isPaidOrder(order)) throw new Error("Order has no refundable payment.");
      if (input.reason.trim().length < 3) throw new Error("Refund reason is required.");
      const net = order.subtotal - order.discount;
      const remainingTicket = money(Math.max(ticketNet(order), 0));
      const remainingFee = money(Math.max(order.serviceFee - (order.feeRefunded || 0), 0));
      const tickets = (input.ticketIds || []).map((id) => {
        const ticket = draft.tickets.find((t) => t.id === id && t.orderId === order.id);
        if (!ticket || ticket.status !== "valid")
          throw new Error("Choose valid tickets from this order.");
        return ticket;
      });
      const perTicket = (t: TicketRecord) => {
        const line = order.lineItems.find((l) => l.tierName === t.tierName) || order.lineItems[0];
        const price = line ? line.unitPrice : 0;
        return order.subtotal > 0 ? price * (net / order.subtotal) : 0;
      };
      let ticketPart = tickets.length
        ? Math.min(money(tickets.reduce((sum, t) => sum + perTicket(t), 0)), remainingTicket)
        : money(input.amount ?? remainingTicket);
      if (ticketPart <= 0) throw new Error("Refund amount must be positive.");
      if (ticketPart > remainingTicket + 0.001)
        throw new Error("Refund exceeds what is left to refund on this order.");
      ticketPart = Math.min(ticketPart, remainingTicket);
      // The buyer always gets the fee share back; the organization pays it.
      const feePart =
        remainingFee > 0
          ? ticketPart >= remainingTicket
            ? remainingFee
            : Math.min(remainingFee, money((order.serviceFee * ticketPart) / Math.max(net, 0.01)))
          : 0;
      const amount = money(ticketPart + feePart);
      order.refundedAmount = money((order.refundedAmount || 0) + amount);
      order.feeRefunded = money((order.feeRefunded || 0) + feePart);
      const fully = ticketNet(order) <= 0.001;
      order.status = order.refundedAmount >= order.total ? "refunded" : "partially_refunded";
      order.paymentStatus = order.status;
      const revoke = tickets.length
        ? tickets
        : fully
          ? draft.tickets.filter((t) => t.orderId === order.id && t.status === "valid")
          : [];
      revoke.forEach((t) => {
        t.status = "refunded";
        const event = draft.events.find((e) => e.id === t.eventId);
        const tier = event?.tiers.find((tr) => tr.name === t.tierName);
        if (tier) tier.sold = Math.max(0, tier.sold - 1);
        if (event) event.ticketsSold = Math.max(0, event.ticketsSold - 1);
      });
      if (input.requestId) {
        const request = draft.cancellationRequests.find((r) => r.id === input.requestId);
        if (request) request.status = "approved";
        if (fully) order.status = "cancelled";
      }
      refundId = uid("refund");
      const now = nowIso();
      draft.refunds.unshift({
        id: refundId,
        orderId: order.id,
        eventId: order.eventId,
        amount,
        reason: input.reason.trim(),
        status: "succeeded",
        providerReference: `demo_re_${refundId.slice(-6)}`,
        purchaserName: order.customerName,
        orderTotal: order.total,
        orderRefunded: order.refundedAmount,
        createdAt: now,
        updatedAt: now,
        feeRefund: feePart,
        ticketCount: revoke.length,
        requestedBy: "Demo Operator",
      });
      draft.auditEvents.unshift(audit("refund.succeeded", order.id, { amount, demo: true }));
    });
    return { snapshot, refundId, status: "succeeded" };
  }

  private financeFor(snap: TicketingSnapshot): FinanceOverview {
    const finance = snap.mockFinance || defaultFinance();
    const platform = platformOf(snap);
    const now = Date.now();
    let available = 0;
    let pending = 0;
    snap.orders.filter(isPaidOrder).forEach((o) => {
      // Card orders are direct charges: the promoter's balance gets the charge less EventLink's fee
      // and Stripe's fee; refunds (service fee part included) come out of it.
      const amount =
        o.channel === "online"
          ? splitOf(o, platform).promoterNet / 100 - (o.refundedAmount || 0)
          : ticketNet(o) - (o.feeRefunded || 0);
      if (now - new Date(o.createdAt).getTime() >= SETTLE_MS) available += amount;
      else pending += amount;
    });
    const withdrawn = finance.payouts
      .filter((p) => p.status !== "failed" && p.status !== "canceled")
      .reduce((sum, p) => sum + p.amount, 0);
    return {
      stripeMode: finance.platform.stripeMode,
      configured: true,
      account: {
        status: "ready",
        stripeAccount: "acct_demo",
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
        requirementsDue: [],
        bankName: "Demo Bank",
        bankLast4: "6789",
        instantEligible: true,
        currency: "USD",
      },
      balance: {
        available: money(Math.max(available - withdrawn, 0)),
        pending: money(pending),
        instantAvailable: money(Math.max(available - withdrawn, 0)),
        currency: "USD",
      },
      payouts: structuredClone(finance.payouts),
      fee: {
        bps: finance.platform.bps,
        fixed: finance.platform.fixed,
        ...(finance.platform.cap != null ? { cap: finance.platform.cap } : {}),
        shareBps: platform.shareBps,
        stripeBps: platform.stripeBps,
        stripeFixedMinor: toMinor(platform.stripeFixed),
        instantBps: platform.instantBps,
        instantMinMinor: toMinor(platform.instantMin),
        instantPassThrough: platform.instantPassThrough,
      },
      payoutsInEventLink: true,
    };
  }

  async getFinanceOverview() {
    await this.wait();
    return this.financeFor(await this.current());
  }

  async getFinanceSummary(range: FinanceRange): Promise<FinanceSummary> {
    const snap = await this.current();
    const from = range.from ? new Date(range.from).getTime() : -Infinity;
    const to = range.to ? new Date(range.to).getTime() : Infinity;
    const scoped = snap.orders.filter((o) => {
      const at = new Date(o.createdAt).getTime();
      return (
        isPaidOrder(o) && at >= from && at < to && (!range.eventId || o.eventId === range.eventId)
      );
    });
    const daily = new Map<string, { gross: number; refunds: number }>();
    const events = new Map<
      string,
      { name: string; gross: number; refunds: number; orders: number }
    >();
    let gross = 0,
      fees = 0,
      refunds = 0,
      card = 0,
      cash = 0;
    scoped.forEach((o) => {
      const g = o.subtotal - o.discount;
      const r = o.refundedAmount || 0;
      gross += g;
      fees += o.serviceFee;
      refunds += r;
      if (o.channel === "online") card += g;
      else cash += g;
      const day = o.createdAt.slice(0, 10);
      const d = daily.get(day) || { gross: 0, refunds: 0 };
      d.gross += g;
      d.refunds += r;
      daily.set(day, d);
      const e = events.get(o.eventId) || { name: o.eventName, gross: 0, refunds: 0, orders: 0 };
      e.gross += g;
      e.refunds += r;
      e.orders += 1;
      events.set(o.eventId, e);
    });
    return {
      gross: money(gross),
      fees: money(fees),
      refunds: money(refunds),
      net: money(gross - refunds),
      card: money(card),
      cash: money(cash),
      orders: scoped.length,
      disputed: scoped.filter((o) => o.paymentStatus === "disputed").length,
      eventLinkFees: money(
        scoped
          .filter((o) => o.channel === "online")
          .reduce((sum, o) => sum + splitOf(o, platformOf(snap)).eventLinkFee, 0) / 100,
      ),
      stripeFees: money(
        scoped
          .filter((o) => o.channel === "online")
          .reduce((sum, o) => sum + splitOf(o, platformOf(snap)).stripeEstimate, 0) / 100,
      ),
      recentOrders: scoped
        .filter((o) => o.channel === "online")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50)
        .map((o) => {
          const split = splitOf(o, platformOf(snap));
          return {
            orderId: o.id,
            eventId: o.eventId,
            at: o.createdAt,
            buyer: o.customerName,
            total: split.chargeTotal / 100,
            serviceFee: o.serviceFee,
            eventLinkFee: split.eventLinkFee / 100,
            stripeFee: split.stripeEstimate / 100,
            stripeFeeEstimated: true,
            youReceive: split.promoterNet / 100,
            refunded: o.refundedAmount || 0,
          };
        }),
      daily: [...daily.entries()]
        .sort()
        .map(([date, v]) => ({ date, gross: money(v.gross), refunds: money(v.refunds) })),
      events: [...events.entries()].map(([eventId, v]) => ({
        eventId,
        ...v,
        gross: money(v.gross),
        refunds: money(v.refunds),
      })),
    };
  }

  async startPayoutOnboarding(): Promise<string> {
    throw new Error("Demo mode: the payout account is already connected.");
  }

  async openPayoutDashboard(): Promise<string> {
    throw new Error("Demo mode: Stripe's dashboard opens here once Stripe is connected.");
  }

  async requestPayout(input: { amount: number; method: "standard" | "instant" }) {
    const snapshot = await this.mutate((draft) => {
      const overview = this.financeFor(draft);
      if (input.amount <= 0) throw new Error("Enter an amount to withdraw.");
      if (input.amount > overview.balance.available + 0.001)
        throw new Error("That's more than your available balance.");
      draft.mockFinance.payouts.unshift({
        id: uid("po"),
        amount: money(input.amount),
        currency: "USD",
        method: input.method,
        status: input.method === "instant" ? "paid" : "in_transit",
        arrivalDate: new Date(Date.now() + (input.method === "instant" ? 0 : 2 * DAY_MS))
          .toISOString()
          .slice(0, 10),
        createdAt: nowIso(),
      });
      draft.auditEvents.unshift(
        audit("payout.requested", `$${input.amount}`, { method: input.method, demo: true }),
      );
    });
    return this.financeFor(snapshot);
  }

  private platformFor(snap: TicketingSnapshot, range: FinanceRange = {}): PlatformOverview {
    const finance = snap.mockFinance || defaultFinance();
    const platform = platformOf(snap);
    const from = range.from ? new Date(range.from).getTime() : -Infinity;
    const to = range.to ? new Date(range.to).getTime() : Infinity;
    const online = snap.orders.filter((o) => isPaidOrder(o) && o.channel === "online");
    const scoped = online.filter((o) => {
      const at = new Date(o.createdAt).getTime();
      return at >= from && at < to;
    });
    const fees = scoped.reduce((s, o) => s + o.serviceFee, 0);
    const refunded = scoped.reduce((s, o) => s + (o.feeRefunded || 0), 0);
    const byEvent = new Map<string, { name: string; fees: number; orders: number }>();
    scoped.forEach((o) => {
      const e = byEvent.get(o.eventId) || { name: o.eventName, fees: 0, orders: 0 };
      e.fees += o.serviceFee;
      e.orders += 1;
      byEvent.set(o.eventId, e);
    });
    const now = Date.now();
    let available = 0,
      pending = 0;
    online.forEach((o) => {
      // Card orders are direct charges: EventLink's balance gets its application fee.
      const net = splitOf(o, platform).eventLinkFee / 100;
      if (now - new Date(o.createdAt).getTime() >= SETTLE_MS) available += net;
      else pending += net;
    });
    const withdrawn = finance.platformPayouts
      .filter((p) => p.status !== "failed" && p.status !== "canceled")
      .reduce((s, p) => s + p.amount, 0);
    return {
      settings: structuredClone(platform),
      configured: true,
      balance: {
        available: money(Math.max(available - withdrawn, 0)),
        pending: money(pending),
        instantAvailable: money(Math.max(available - withdrawn, 0)),
        currency: "USD",
      },
      fees: {
        fees: money(fees),
        feesRefunded: money(refunded),
        netFees: money(fees),
        byOrganization: [
          {
            organizationId: "demo-org",
            name: "Covert Operations (demo)",
            fees: money(fees),
            orders: scoped.length,
          },
        ],
        byEvent: [...byEvent.entries()].map(([eventId, v]) => ({
          eventId,
          name: v.name,
          fees: money(v.fees),
          orders: v.orders,
        })),
      },
      organizations: [
        {
          organizationId: "demo-org",
          name: "Covert Operations (demo)",
          status: "ready",
          ...(finance.feeOverrides["demo-org"] != null
            ? { feeOverrideBps: finance.feeOverrides["demo-org"] }
            : {}),
          ...(finance.smsCaps?.["demo-org"] != null
            ? { smsCapOverride: finance.smsCaps["demo-org"] }
            : {}),
          smsUsedThisMonth: finance.smsUsed ?? 0,
          smsPausedThisMonth: finance.smsPaused ?? 0,
          smsOwnAccount: false,
          smsCredits: finance.smsCredits ?? 0,
        },
      ],
      webhookFailures: 0,
      payouts: structuredClone(finance.platformPayouts),
      disputes: [
        {
          organizationId: "demo-org",
          name: "Covert Operations (demo)",
          paidOrders: scoped.length,
          disputes: (snap.mockDisputes || []).length,
          open: (snap.mockDisputes || []).filter((d) => d.outcome === null).length,
          won: (snap.mockDisputes || []).filter((d) => d.outcome === "won").length,
          lost: (snap.mockDisputes || []).filter((d) => d.outcome === "lost").length,
          disputedAmount: money(
            (snap.mockDisputes || []).reduce((sum, dispute) => sum + dispute.amountMinor, 0) / 100,
          ),
          disputeRate: scoped.length
            ? ((snap.mockDisputes || []).length * 100) / scoped.length
            : null,
          ...((snap.mockDisputes || [])[0]?.createdAt
            ? { lastDisputeAt: (snap.mockDisputes || [])[0].createdAt }
            : {}),
        },
      ],
    };
  }

  async getPlatformOverview(range: FinanceRange) {
    await this.wait();
    return this.platformFor(await this.current(), range);
  }

  async updatePlatformFees(settings: PlatformFeeSettings) {
    const snapshot = await this.mutate((draft) => {
      const current = draft.mockFinance.platform;
      if (settings.version !== current.version)
        throw new Error("Fee settings changed elsewhere; refresh and try again.");
      if (settings.bps < 0 || settings.bps > 3000)
        throw new Error("The percentage must be between 0% and 30%.");
      if (settings.shareBps < 0 || settings.shareBps > 10000)
        throw new Error("EventLink's share must be between 0% and 100%.");
      draft.mockFinance.platform = { ...settings, version: current.version + 1 };
    });
    return this.platformFor(snapshot);
  }

  async setOrganizationSmsCap(organizationId: string, segments: number | null) {
    const snapshot = await this.mutate((draft) => {
      const caps = (draft.mockFinance.smsCaps ||= {});
      if (segments == null) delete caps[organizationId];
      else caps[organizationId] = segments;
    });
    return this.platformFor(snapshot);
  }

  async getSmsUsage(): Promise<SmsUsage> {
    const snap = await this.current();
    const finance = snap.mockFinance || defaultFinance();
    const included = finance.smsCaps?.["demo-org"] ?? platformOf(snap).smsIncluded;
    const used = finance.smsUsed ?? 0;
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    return {
      month,
      used,
      messages: Math.ceil(used / 1.3),
      paused: finance.smsPaused ?? 0,
      included,
      remaining: Math.max(included - used, 0),
      credits: finance.smsCredits ?? 0,
      creditsUsed: 0,
      pricePerTextCenticents: Math.round(platformOf(snap).smsOverageCents * 100),
      capped: true,
      overCap: used >= included && !(finance.smsCredits ?? 0),
    };
  }

  // Demo: no card payment; the texts are added straight away.
  async buyTexts(segments: number): Promise<{ redirectUrl?: string }> {
    if (!Number.isInteger(segments) || segments < 500 || segments > 1000000) {
      throw new Error("Buy between 500 and 1,000,000 texts");
    }
    await this.mutate((draft) => {
      draft.mockFinance.smsCredits = (draft.mockFinance.smsCredits ?? 0) + segments;
    });
    return {};
  }

  async confirmTextPurchase(_sessionId: string) {
    return { status: "paid" as const, segments: 0 };
  }

  async setOrganizationFeeOverride(organizationId: string, bps: number | null) {
    const snapshot = await this.mutate((draft) => {
      if (bps == null) delete draft.mockFinance.feeOverrides[organizationId];
      else draft.mockFinance.feeOverrides[organizationId] = bps;
    });
    return this.platformFor(snapshot);
  }

  async requestPlatformPayout(input: { amount: number; method: "standard" | "instant" }) {
    const snapshot = await this.mutate((draft) => {
      const overview = this.platformFor(draft);
      if (input.amount <= 0) throw new Error("Enter an amount to withdraw.");
      if (input.amount > overview.balance.available + 0.001)
        throw new Error("That's more than your available fee balance.");
      draft.mockFinance.platformPayouts.unshift({
        id: uid("po"),
        amount: money(input.amount),
        currency: "USD",
        method: input.method,
        status: input.method === "instant" ? "paid" : "in_transit",
        arrivalDate: new Date(Date.now() + (input.method === "instant" ? 0 : 2 * DAY_MS))
          .toISOString()
          .slice(0, 10),
        createdAt: nowIso(),
      });
    });
    return this.platformFor(snapshot);
  }
  async listTeam() {
    return structuredClone((await this.current()).mockTeam || defaultTeam());
  }
  async setStaffAccess(userId: string, level: StaffAccessChoice) {
    const snapshot = await this.mutate((draft) => {
      const member = (draft.mockTeam ||= defaultTeam()).find((m) => m.userId === userId);
      if (!member) throw new Error("That person is not on this team.");
      if (member.level === "manager") throw new Error("Managers always have full access.");
      if (level === "none") {
        draft.scannerAssignments = draft.scannerAssignments.filter((a) => a.userId !== userId);
      }
      const doorEventIds = draft.scannerAssignments
        .filter((a) => a.userId === userId)
        .map((a) => a.eventId);
      member.doorEventIds = level === "events" ? doorEventIds : [];
      member.level = level === "events" ? (doorEventIds.length ? "event_door" : "none") : level;
    });
    return structuredClone(snapshot.mockTeam || []);
  }

  // Demo: connections are checked for shape only and nothing is sent.
  private demoIntegrations: IntegrationsStatus["integrations"] = [];
  private integrationsStatus(): IntegrationsStatus {
    return {
      integrations: structuredClone(this.demoIntegrations),
      delivery: {
        scheduled: true,
        lastRunAt: nowIso(),
        lastFailed: 0,
        lastError: null,
        pendingJobs: 0,
      },
      platform: { email: null, sms: null, stripe: { ready: false, mode: "off" } },
      stripeAccount: null,
      checklist: null,
    };
  }
  async getIntegrations() {
    return this.integrationsStatus();
  }
  async connectEmailIntegration(input: ConnectEmailInput) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.fromEmail.trim())) {
      throw new Error("Enter the address emails come from, like tickets@yourdomain.com.");
    }
    if (input.apiKey.trim().length < 8)
      throw new Error("Paste the API key from your email provider.");
    this.demoIntegrations = [
      ...this.demoIntegrations.filter((i) => i.channel !== "email"),
      {
        channel: "email",
        provider: input.provider,
        config: { fromEmail: input.fromEmail.trim(), fromName: input.fromName.trim() },
        status: "connected",
        verifiedAt: nowIso(),
        lastTestAt: null,
        lastError: null,
        connectedBy: "You",
      },
    ];
    return this.integrationsStatus();
  }
  async connectSmsIntegration(input: ConnectSmsInput) {
    if (!/^AC[0-9a-fA-F]{32}$/.test(input.accountSid.trim())) {
      throw new Error(
        "The Account SID starts with AC and has 34 characters (Twilio Console › Account info).",
      );
    }
    this.demoIntegrations = [
      ...this.demoIntegrations.filter((i) => i.channel !== "sms"),
      {
        channel: "sms",
        provider: "twilio",
        config: { accountSid: `AC…${input.accountSid.trim().slice(-4)}`, from: input.from.trim() },
        status: "connected",
        verifiedAt: nowIso(),
        lastTestAt: null,
        lastError: null,
        connectedBy: "You",
      },
    ];
    return this.integrationsStatus();
  }
  async testIntegration(channel: "email" | "sms") {
    const found = this.demoIntegrations.find((i) => i.channel === channel);
    if (!found)
      throw new Error(`Connect ${channel === "email" ? "an email account" : "Twilio"} first.`);
    found.lastTestAt = nowIso();
    return this.integrationsStatus();
  }
  async listEventLinks(eventId: string) {
    return structuredClone((await this.current()).mockLinks?.[eventId] || []);
  }
  async saveEventLink(eventId: string, link: EventLinkInput) {
    const name = link.name.trim();
    if (!name || name.length > 80) throw new Error("Give the link a name (up to 80 characters)");
    const snapshot = await this.mutate((draft) => {
      const links = ((draft.mockLinks ||= {})[eventId] ||= []);
      if (link.id) {
        const found = links.find((candidate) => candidate.id === link.id);
        if (!found) throw new Error("That link is not on this event");
        found.name = name;
        found.utmSource = link.utmSource ?? found.utmSource;
        found.utmMedium = link.utmMedium ?? found.utmMedium;
        found.utmCampaign = link.utmCampaign ?? found.utmCampaign;
        if (link.archived === true) found.archivedAt = found.archivedAt || nowIso();
        if (link.archived === false) found.archivedAt = null;
      } else {
        let base = (link.code || name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 34);
        if (base.length < 3) base = `link-${Math.random().toString(36).slice(2, 8)}`;
        let code = base;
        for (let n = 2; links.some((candidate) => candidate.code === code); n += 1)
          code = `${base}-${n}`;
        links.unshift({
          id: uid("link"),
          code,
          name,
          utmSource: link.utmSource || "",
          utmMedium: link.utmMedium || "",
          utmCampaign: link.utmCampaign || "",
          createdAt: nowIso(),
          archivedAt: null,
          visits: 0,
          orders: 0,
          tickets: 0,
          sales: 0,
        });
      }
    });
    return structuredClone(snapshot.mockLinks?.[eventId] || []);
  }
  async getOrderSources(orderIds: string[]): Promise<Record<string, OrderSource>> {
    const sources = (await this.current()).mockOrderSources || {};
    return Object.fromEntries(
      orderIds.filter((id) => sources[id]).map((id) => [id, structuredClone(sources[id])]),
    );
  }
  async getOrderDetails(orderId: string): Promise<OrderDetails> {
    const current = await this.current();
    const order = current.orders.find((o) => o.id === orderId);
    if (!order) throw new Error("Order not found.");
    return {
      createdAt: order.createdAt,
      confirmedAt: order.createdAt,
      source: structuredClone(current.mockOrderSources?.[orderId] || null),
      deliveries: [
        {
          status: "succeeded",
          attempts: 1,
          lastError: null,
          createdAt: order.createdAt,
          updatedAt: order.createdAt,
          resend: false,
        },
      ],
      refunds: order.refundedAmount
        ? [
            {
              amount: order.refundedAmount,
              status: "succeeded",
              reason: "Refund",
              createdAt: order.createdAt,
            },
          ]
        : [],
      fees:
        order.channel === "online"
          ? (() => {
              const split = splitOf(order, platformOf(current));
              return {
                serviceFee: order.serviceFee,
                eventLinkFee: split.eventLinkFee / 100,
                stripeFee: split.stripeEstimate / 100,
                stripeFeeEstimated: true,
                youReceive: split.promoterNet / 100,
              };
            })()
          : null,
    };
  }
  async resendOrderTickets(orderIds: string[]): Promise<ResendResult> {
    const orders = (await this.current()).orders;
    const skipped: ResendResult["skipped"] = [];
    let queued = 0;
    for (const id of orderIds) {
      const order = orders.find((o) => o.id === id);
      if (!order) skipped.push({ orderId: id, reason: "Not found" });
      else if (order.status === "refunded" || order.status === "cancelled")
        skipped.push({ orderId: id, reason: "Not a paid or confirmed order" });
      else if (!order.customerEmail.includes("@"))
        skipped.push({ orderId: id, reason: "No email address" });
      else queued += 1;
    }
    return { queued, skipped };
  }
  async sendTestMessage(input: {
    channel: "email" | "sms";
    to: string;
    subject: string;
    message: string;
  }) {
    const to = input.to.trim();
    if (input.channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      throw new Error("This is an email: enter an email address to send the test to.");
    }
    if (input.channel === "sms" && !/^\+[1-9]\d{7,14}$/.test(to.replace(/[\s()-]/g, ""))) {
      throw new Error("This is a text: enter a mobile number like +15551234567.");
    }
    // Demo: nothing is sent.
  }
  async disconnectIntegration(channel: "email" | "sms") {
    this.demoIntegrations = this.demoIntegrations.filter((i) => i.channel !== channel);
    return this.integrationsStatus();
  }

  private demoContactEmail: string | null = "hello@covert.demo";

  async getPublicEventDetails(eventId: string): Promise<PublicEventDetails | null> {
    const current = await this.current();
    const event = current.events.find((e) => e.id === eventId || e.publicSlug === eventId);
    if (!event) return null;
    return structuredClone(
      current.mockPublicDetails?.[event.id] || {
        venue: event.venue || "",
        address: "",
        city: event.city || "",
        region: "",
        country: "",
        latitude: null,
        longitude: null,
        organizerName: "Covert Demo",
        contactEmail: this.demoContactEmail,
      },
    );
  }

  async listDisputes(): Promise<Dispute[]> {
    return structuredClone((await this.current()).mockDisputes || []);
  }

  async submitDisputeEvidence(disputeId: string, note: string): Promise<Dispute[]> {
    const snapshot = await this.mutate((draft) => {
      const dispute = (draft.mockDisputes || []).find((d) => d.id === disputeId);
      if (!dispute) throw new Error("Access denied");
      if (dispute.evidenceSubmittedAt) throw new Error("This evidence was already submitted.");
      dispute.evidenceSubmittedAt = nowIso();
      dispute.note = note.trim().slice(0, 5000);
      dispute.status = "under_review";
    });
    return structuredClone(snapshot.mockDisputes || []);
  }

  async getPublicContactEmail() {
    return this.demoContactEmail;
  }

  async setPublicContactEmail(email: string) {
    const clean = email.trim().toLowerCase();
    if (clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))
      throw new Error("Enter a valid email address");
    this.demoContactEmail = clean || null;
    return this.demoContactEmail;
  }

  async addTeamMember(input: NewTeamMemberInput) {
    if (!input.displayName.trim()) throw new Error("Enter their name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()))
      throw new Error("Enter a valid email address.");
    if (input.level === "events" && !input.eventIds.length)
      throw new Error("Pick at least one event for door access.");
    const snapshot = await this.mutate((draft) => {
      const team = (draft.mockTeam ||= defaultTeam());
      if (
        team.some(
          (m) => m.name.toLowerCase() === input.displayName.trim().toLowerCase() && m.pending,
        )
      ) {
        throw new Error("This person already has an open invitation.");
      }
      const userId = uid("demo-member");
      team.push({
        userId,
        name: input.displayName.trim(),
        orgRole: "crew",
        isSelf: false,
        pending: true,
        level: input.level === "events" ? "event_door" : input.level,
        doorEventIds: input.level === "events" ? input.eventIds : [],
      });
      if (input.level === "events") {
        for (const eventId of input.eventIds) draft.scannerAssignments.push({ eventId, userId });
      }
    });
    return structuredClone(snapshot.mockTeam || []);
  }

  // The demo signs in as the team owner, so nobody has invited it anywhere.
  async listMyInvitations(): Promise<TeamInvitation[]> {
    return [];
  }

  async acceptInvitation(_organizationId: string): Promise<void> {
    throw new Error("That invitation is no longer open.");
  }

  async declineInvitation(_organizationId: string): Promise<void> {
    throw new Error("That invitation is no longer open.");
  }

  async getEventWizardOptions() {
    return structuredClone(DEMO_WIZARD_OPTIONS);
  }

  async createCanonicalEvent(draft: NewEventDraft) {
    const id = uid("evt");
    const snapshot = await this.mutate((state) => {
      state.events.unshift({
        id,
        name: draft.name.trim() || "Untitled project",
        category:
          draft.type === "Pop-up"
            ? "Pop-Up"
            : draft.type === "4th Rope"
              ? "4th Rope Wrestling"
              : "Afterparty",
        date: draft.date,
        time: draft.brief.doors || draft.brief.showStart || "",
        venue: draft.venue,
        city: draft.city,
        image: "",
        status: "Draft",
        ticketsSold: 0,
        revenue: 0,
        tiers: [],
        checkedIn: 0,
      });
      state.auditEvents.unshift(audit("event.created", draft.name));
    });
    return { eventId: id, snapshot };
  }
  addCrew(member: { name: string; role: string; phone: string }) {
    return this.mutate((draft) => {
      draft.crew.push({ ...member, id: uid("crew") });
    });
  }
  removeCrew(id: string) {
    return this.mutate((draft) => {
      draft.crew = draft.crew.filter((candidate) => candidate.id !== id);
    });
  }
  markNotificationsRead() {
    return this.mutate((draft) => {
      draft.notifications.forEach((entry) => (entry.isRead = true));
    });
  }
  sendStaffMessage(message: Message) {
    return this.mutate((draft) => {
      draft.messages.push({ ...message, id: message.id || uid("message") });
    });
  }
  updateSecurityConfig(config: Partial<SecurityConfig>) {
    return this.mutate((draft) => {
      draft.securityConfig = {
        ...draft.securityConfig,
        ...config,
        requirePin: false,
      };
    });
  }
  updateGhlConfig(_config: Partial<GHLConfig>) {
    return Promise.reject(
      new Error("GoHighLevel is not used. Native CRM providers are mocked instead."),
    );
  }
  syncContacts() {
    return Promise.reject(new Error("External CRM sync is intentionally disabled."));
  }
}
