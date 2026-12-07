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
import {
  SEED_AUTOMATIONS,
  SEED_CAMPAIGNS,
  SEED_CONVERSATIONS,
  SEED_CREW,
  SEED_CUSTOMERS,
  SEED_EVENTS,
  SEED_GHL_CONFIG,
  SEED_MESSAGES,
  SEED_NOTIFICATIONS,
  SEED_SECURITY_CONFIG,
  SEED_TICKETS,
} from "../seedData";
import type {
  AuditEvent,
  AutomationRule,
  Campaign,
  Customer,
  Event,
  GHLConfig,
  Message,
  Order,
  SecurityConfig,
  TicketRecord,
} from "../types";
import { clearMockSnapshot, readMockSnapshot, writeMockSnapshot } from "./mockStore";
import type {
  CheckoutResult,
  ScanOutcome,
  TicketingService,
  TicketingSnapshot,
} from "./TicketingService";

const nowIso = () => new Date().toISOString();
const shortTime = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const money = (value: number) => Math.round(value * 100) / 100;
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

function seedTickets(): TicketRecord[] {
  return SEED_TICKETS.flatMap((ticket) =>
    Array.from({ length: Math.max(1, ticket.quantity) }, (_, index) => {
      const code = ticket.quantity > 1 ? `${ticket.code}-${index + 1}` : ticket.code;
      return {
        ...structuredClone(ticket),
        id: ticket.quantity > 1 ? `${ticket.id}-${index + 1}` : ticket.id,
        code,
        qrPayload: mockQr(code, ticket.eventId),
        quantity: 1,
        admissionNumber: index + 1,
        admissionCount: Math.max(1, ticket.quantity),
        pricePaid: money(ticket.pricePaid / Math.max(1, ticket.quantity)),
        status: "valid" as const,
        syncStatus: "confirmed" as const,
      };
    }),
  );
}

function seedOrders(tickets: TicketRecord[]): Order[] {
  const grouped = new Map<string, TicketRecord[]>();
  tickets.forEach((ticket) => {
    const key = `${ticket.eventId}:${ticket.customerId}:${ticket.purchasedAt}`;
    grouped.set(key, [...(grouped.get(key) ?? []), ticket]);
  });
  return [...grouped.values()].map((group, index) => {
    const first = group[0];
    const total = money(group.reduce((sum, ticket) => sum + ticket.pricePaid, 0));
    const orderId = `ord-seed-${index + 1}`;
    group.forEach((ticket) => (ticket.orderId = orderId));
    return {
      id: orderId,
      eventId: first.eventId,
      eventName: first.eventName,
      customerId: first.customerId,
      customerName: first.customerName,
      customerEmail: first.customerEmail,
      customerPhone: first.customerPhone,
      status: "confirmed",
      paymentStatus: total === 0 ? "free" : "demo-paid",
      channel: "online",
      subtotal: total,
      discount: 0,
      serviceFee: 0,
      total,
      createdAt: first.purchasedAt,
      lineItems: [
        {
          id: `line-${orderId}`,
          tierId: "seed-tier",
          tierName: first.tierName,
          quantity: group.length,
          unitPrice: group[0].pricePaid,
          subtotal: total,
        },
      ],
      ticketIds: group.map((ticket) => ticket.id),
    };
  });
}

export function createSeedSnapshot(): TicketingSnapshot {
  const tickets = seedTickets();
  return {
    version: 3,
    events: structuredClone(SEED_EVENTS),
    customers: structuredClone(SEED_CUSTOMERS).map((customer) => ({
      ...customer,
      ghlSynced: false,
    })),
    tickets,
    orders: seedOrders(tickets),
    campaigns: structuredClone(SEED_CAMPAIGNS),
    automations: structuredClone(SEED_AUTOMATIONS),
    payouts: [],
    crew: structuredClone(SEED_CREW),
    messages: structuredClone(SEED_MESSAGES),
    conversations: structuredClone(SEED_CONVERSATIONS),
    notifications: structuredClone(SEED_NOTIFICATIONS),
    auditEvents: [],
    scanEvents: [],
    scannerDevices: [
      {
        id: "mock-door-01",
        userId: "demo-operator",
        name: "Demo front door scanner",
        status: "active",
        lastSeenAt: nowIso(),
        createdAt: nowIso(),
      },
    ],
    scannerAssignments: [],
    operationalStatus: [],
    cancellationRequests: [],
    refunds: [],
    ghlConfig: {
      ...structuredClone(SEED_GHL_CONFIG),
      connected: false,
      liveApiConfigured: false,
      autoSyncContacts: false,
    },
    securityConfig: {
      ...structuredClone(SEED_SECURITY_CONFIG),
      requirePin: false,
    },
    providerState: {
      dataMode: "mock",
      payment: "demo",
      email: "mock",
      sms: "mock",
      offline: false,
    },
    availableBalance: 0,
  };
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
    if (!this.snapshot) this.snapshot = (await readMockSnapshot()) ?? createSeedSnapshot();
    if (!this.snapshot.scannerDevices)
      this.snapshot.scannerDevices = createSeedSnapshot().scannerDevices;
    if (!this.snapshot.operationalStatus) this.snapshot.operationalStatus = [];
    if (!this.snapshot.cancellationRequests) this.snapshot.cancellationRequests = [];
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
      draft.auditEvents.unshift(
        audit("cancellation.requested", order.id, { reason: input.reason }),
      );
    });
    return { snapshot, requestId };
  }

  resolveCancellation(input: { requestId: string; approve: boolean; note?: string }) {
    return this.mutate((draft) => {
      draft.auditEvents.unshift(
        audit(input.approve ? "cancellation.approved" : "cancellation.declined", input.requestId, {
          note: input.note || "",
        }),
      );
    });
  }

  async requestRefund(input: { orderId: string; amount: number; reason: string }) {
    let refundId = "";
    const snapshot = await this.mutate((draft) => {
      const order = draft.orders.find((candidate) => candidate.id === input.orderId);
      if (!order) throw new Error("Order not found.");
      if (input.amount <= 0 || input.amount > order.total)
        throw new Error("Enter a valid refund amount.");
      refundId = uid("refund");
      const now = new Date().toISOString();
      draft.refunds.unshift({
        id: refundId,
        orderId: order.id,
        eventId: order.eventId,
        amount: input.amount,
        reason: input.reason,
        status: "requested",
        purchaserName: order.customerName,
        orderTotal: order.total,
        orderRefunded: 0,
        createdAt: now,
        updatedAt: now,
      });
      draft.auditEvents.unshift(
        audit("refund.requested", order.id, {
          amount: input.amount,
          reason: input.reason,
        }),
      );
    });
    return { snapshot, refundId };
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
      draft.events[index] = structuredClone(event);
      draft.auditEvents.unshift(audit("event.updated", event.name));
    });
  }

  deleteEvent(id: string) {
    return this.mutate((draft) => {
      const event = draft.events.find((candidate) => candidate.id === id);
      draft.events = draft.events.filter((candidate) => candidate.id !== id);
      draft.auditEvents.unshift(audit("event.deleted", event?.name ?? id));
    });
  }

  async unlockEvent(_eventId: string, _accessCode: string) {
    return this.snapshot;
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
      const serviceFee = tier.price === 0 || event.isRSVPOnly ? 0 : money(subtotal * 0.08);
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
      const parsedPayload = parseMockQr(query);
      const ticket = input.ticketId
        ? draft.tickets.find((candidate) => candidate.id === input.ticketId)
        : draft.tickets.find(
            (candidate) =>
              candidate.code.toUpperCase() === (parsedPayload?.code ?? query)?.toUpperCase() ||
              candidate.qrPayload === query,
          );
      if (!ticket) return;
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
        };
        return;
      }
      if (ticket.eventId !== input.eventId) {
        outcome = {
          status: "error",
          title: "Wrong event",
          subtitle: `This pass is for ${ticket.eventName}.`,
          ticket,
        };
        return;
      }
      if (ticket.status === "revoked" || ticket.status === "refunded") {
        outcome = {
          status: "error",
          title: "Pass revoked",
          subtitle: "This admission is no longer valid.",
          ticket,
        };
        return;
      }
      if (ticket.checkedIn) {
        outcome = {
          status: "error",
          title: "Already scanned",
          subtitle: `${ticket.customerName} entered at ${ticket.checkedInAt ?? "the door"}.`,
          ticket,
        };
        return;
      }
      ticket.checkedIn = true;
      ticket.checkedInAt = shortTime();
      ticket.syncStatus = input.offline ? "offline-pending" : "confirmed";
      const event = draft.events.find((candidate) => candidate.id === ticket.eventId);
      if (event) event.checkedIn = Math.min(event.ticketsSold, event.checkedIn + 1);
      draft.scanEvents.unshift({
        id: uid("scan"),
        eventId: ticket.eventId,
        ticketId: ticket.id,
        action: "check-in",
        deviceId: input.deviceId,
        timestamp: nowIso(),
        offline: input.offline,
      });
      draft.auditEvents.unshift(
        audit("ticket.checked_in", ticket.code, { offline: input.offline }),
      );
      outcome = {
        status: "success",
        title: input.offline ? "Valid · queued offline" : "Valid pass",
        subtitle: `${ticket.tierName} · Admission ${ticket.admissionNumber ?? 1} of ${ticket.admissionCount ?? 1}`,
        ticket: structuredClone(ticket),
        provisional: input.offline,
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
          (event) => event.ticketId === ticket.id && event.action === "check-in",
        );
        if (checkIns.length > 1) {
          ticket.syncStatus = "conflict";
          conflicts += 1;
          draft.scanEvents.unshift({
            id: uid("scan"),
            eventId: ticket.eventId,
            ticketId: ticket.id,
            action: "conflict",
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
        deviceId: "mock-door-01",
        timestamp: nowIso(),
        offline: false,
      });
      draft.auditEvents.unshift(audit("ticket.check_in_reversed", ticket.code));
    });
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
      if (input.active)
        draft.scannerAssignments.push({
          eventId: input.eventId,
          userId: input.userId,
          validFrom: input.validFrom,
          validUntil: input.validUntil,
        });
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
  initiatePayout(_method: "Standard" | "Instant") {
    return Promise.reject(
      new Error("Payouts are unavailable in mock mode. Connect a payment provider later."),
    );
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
