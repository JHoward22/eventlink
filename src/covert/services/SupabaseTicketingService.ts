// @ts-nocheck -- ported prototype code; strict types pending
import { z } from "zod";
import { requireSupabase } from "../integrations/supabase/client";
import {
  checkoutInputSchema,
  scanInputSchema,
  vipInquirySchema,
  type CheckoutInput,
  type DirectMessageInput,
  type ScanInput,
  type VipInquiryInput,
} from "../domain/contracts";
import type {
  AutomationRule,
  Campaign,
  CancellationRequest,
  Customer,
  Event,
  Notification,
  OperationalStatus,
  Order,
  RefundRecord,
  ScannerAssignment,
  ScannerDevice,
  SecurityConfig,
  TicketRecord,
} from "../types";
import type {
  CheckoutResult,
  ScanOutcome,
  TicketingService,
  TicketingSnapshot,
} from "./TicketingService";
import {
  automationRowSchema,
  campaignRowSchema,
  crmRowSchema,
  eventCatalogRowSchema,
  eventSummaryRowSchema,
  freeOrderResultSchema,
  operationalStatusRowSchema,
  poolRowSchema,
  productRowSchema,
  releaseRowSchema,
  refundRowSchema,
  reserveResultSchema,
  retrievedOrderSchema,
  schemaVersionSchema,
  staffOrderResultSchema,
} from "./supabaseSchemas";
import { isPastEventDate } from "../eventLifecycle";
import {
  acceptOffline,
  ensureScannerDevice,
  pendingScans,
  refreshManifest,
  removePendingScan,
  signScannerRequest,
} from "./offlineScanner";

const EXPECTED_SCHEMA_VERSION = 3;

const emptySnapshot = (): TicketingSnapshot => ({
  version: EXPECTED_SCHEMA_VERSION,
  events: [],
  customers: [],
  tickets: [],
  orders: [],
  campaigns: [],
  automations: [],
  payouts: [],
  crew: [],
  notifications: [],
  auditEvents: [],
  scanEvents: [],
  scannerDevices: [],
  scannerAssignments: [],
  operationalStatus: [],
  cancellationRequests: [],
  refunds: [],
  securityConfig: { requirePin: false, promoterPin: "", doorPin: "" },
  providerState: {
    dataMode: "supabase",
    payment: "not_configured",
    email: "mock",
    sms: "mock",
    offline: typeof navigator !== "undefined" && !navigator.onLine,
  },
  availableBalance: 0,
});

const eventCategory = (value: string | null): Event["category"] => {
  const normalized = (value || "").toLowerCase();
  if (normalized.includes("westside")) return "Westside Gunn";
  if (normalized.includes("after")) return "Afterparty";
  if (normalized.includes("pop")) return "Pop-Up";
  return "4th Rope Wrestling";
};

const unavailable = (feature: string): never => {
  throw new Error(`${feature} is disabled in the first production phase.`);
};

export class SupabaseTicketingService implements TicketingService {
  readonly mode = "supabase" as const;
  private snapshot = emptySnapshot();

  static create(): TicketingService {
    requireSupabase();
    return new SupabaseTicketingService();
  }

  private async assertSchema() {
    const { data, error } = await requireSupabase().rpc("get_ticketing_schema_version");
    if (error) throw error;
    const version = schemaVersionSchema.parse(data);
    if (version !== EXPECTED_SCHEMA_VERSION) {
      throw new Error(
        `Incompatible ticketing schema. Expected ${EXPECTED_SCHEMA_VERSION}, received ${version}.`,
      );
    }
  }

  /** Paginated event-domain query. This intentionally does not load fans, commerce or door data. */
  async queryEvents(page = 0, pageSize = 50): Promise<Event[]> {
    const client = requireSupabase();
    const { data: sessionData } = await client.auth.getSession();
    const staffPreview = new URLSearchParams(window.location.search).get("preview") === "staff";
    const staffSurface =
      window.location.pathname.startsWith("/app") ||
      window.location.pathname.startsWith("/scan") ||
      (window.location.pathname.startsWith("/tickets") && staffPreview);
    let rows: unknown[];

    if (sessionData.session && staffSurface) {
      const response = await client
        .from("ticketing_event_catalog")
        .select("*")
        .order("event_date", { ascending: true })
        .range(page * pageSize, page * pageSize + pageSize - 1);
      if (response.error) throw response.error;
      rows = response.data || [];
    } else {
      const rpc = client.rpc.bind(client) as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      const [liveResponse, archiveResponse] = await Promise.all([
        rpc("ticketing_public_catalog", { p_slug: null }),
        rpc("ticketing_public_archive", { p_slug: null }),
      ]);
      if (liveResponse.error) throw liveResponse.error;
      if (archiveResponse.error) throw archiveResponse.error;
      const live = liveResponse.data || [];
      const liveIds = new Set(
        live.map((row) => String((row as Record<string, unknown>).event_id || "")),
      );
      const archive = (archiveResponse.data || [])
        .filter((row) => !liveIds.has(String((row as Record<string, unknown>).event_id || "")))
        .map((row) => ({
          ...(row as Record<string, unknown>),
          public_description: (row as Record<string, unknown>).description ?? "",
          publication_status: "ended",
          products: [],
          sales_start_at: null,
          sales_end_at: null,
        }));
      rows = [...live, ...archive];
    }

    const catalog = z.array(eventCatalogRowSchema).parse(rows);
    const ids = catalog.map((row) => row.event_id);
    const summaries = new Map<string, z.infer<typeof eventSummaryRowSchema>>();
    const products = new Map<string, z.infer<typeof productRowSchema>[]>();
    const releases = new Map<string, z.infer<typeof releaseRowSchema>>();
    const pools = new Map<string, z.infer<typeof poolRowSchema>>();
    const policies = new Map<string, Record<string, string>>();
    const promoCodes = new Map<string, Event["promoCodes"]>();
    const reservedUnits = new Map<string, NonNullable<Event["tiers"][number]["reservedUnits"]>>();

    if (sessionData.session && staffSurface && ids.length) {
      const [
        summaryResponse,
        productResponse,
        poolResponse,
        policyResponse,
        releaseResponse,
        promoResponse,
        unitResponse,
      ] = await Promise.all([
        client.from("ticketing_event_summary").select("*").in("event_id", ids),
        client
          .from("ticketing_products")
          .select(
            "id,event_id,inventory_pool_id,name,price_minor,admission_count,purchase_limit,sale_start_at,sale_end_at,status,visibility,product_kind,zone,description,accessibility,metadata,ticketing_product_entitlements(quantity,ticketing_entitlements(code,name,entitlement_kind,metadata))",
          )
          .in("event_id", ids),
        client
          .from("ticketing_inventory_pools")
          .select("id,event_id,capacity,held,sold,reserved")
          .in("event_id", ids),
        client
          .from("ticketing_event_policies")
          .select("event_id,version,policy")
          .in("event_id", ids)
          .order("version", { ascending: false }),
        client
          .from("ticketing_inventory_releases")
          .select("product_id,name,sequence,starts_at,ends_at,allocation_limit")
          .in("event_id", ids),
        client
          .from("ticketing_promo_codes")
          .select(
            "id,event_id,code,code_kind,discount_kind,discount_value,redemptions,maximum_redemptions,valid_from,valid_until,active",
          )
          .in("event_id", ids),
        client
          .from("ticketing_reserved_units")
          .select("product_id,label,party_size,status")
          .in("event_id", ids),
      ]);
      if (summaryResponse.error) throw summaryResponse.error;
      if (productResponse.error) throw productResponse.error;
      if (poolResponse.error) throw poolResponse.error;
      if (policyResponse.error) throw policyResponse.error;
      if (releaseResponse.error) throw releaseResponse.error;
      if (promoResponse.error) throw promoResponse.error;
      if (unitResponse.error) throw unitResponse.error;
      z.array(eventSummaryRowSchema)
        .parse(summaryResponse.data || [])
        .forEach((row) => summaries.set(row.event_id, row));
      z.array(poolRowSchema)
        .parse(poolResponse.data || [])
        .forEach((row) => pools.set(row.id, row));
      z.array(productRowSchema)
        .parse(productResponse.data || [])
        .forEach((row) => {
          products.set(row.event_id, [...(products.get(row.event_id) || []), row]);
        });
      z.array(releaseRowSchema)
        .parse(releaseResponse.data || [])
        .forEach((row) => releases.set(row.product_id, row));
      z.array(
        z.object({
          id: z.string(),
          event_id: z.string(),
          code: z.string(),
          code_kind: z.enum(["discount", "access"]),
          discount_kind: z.enum(["percent", "fixed"]).nullable(),
          discount_value: z.coerce.number().nullable(),
          redemptions: z.coerce.number(),
          maximum_redemptions: z.coerce.number().nullable(),
          valid_from: z.string().nullable(),
          valid_until: z.string().nullable(),
          active: z.boolean(),
        }),
      )
        .parse(promoResponse.data || [])
        .forEach((row) => {
          promoCodes.set(row.event_id, [
            ...(promoCodes.get(row.event_id) || []),
            {
              id: row.id,
              code: row.code,
              codeKind: row.code_kind,
              discountType: row.discount_kind || "percent",
              value:
                row.code_kind === "discount" && row.discount_kind === "fixed"
                  ? (row.discount_value || 0) / 100
                  : row.discount_value || 0,
              usageCount: row.redemptions,
              maxUsage: row.maximum_redemptions || undefined,
              validFrom: row.valid_from || undefined,
              validUntil: row.valid_until || undefined,
              active: row.active,
            },
          ]);
        });
      z.array(
        z.object({
          product_id: z.string().uuid().nullable(),
          label: z.string(),
          party_size: z.coerce.number(),
          status: z.enum(["available", "held", "sold", "blocked"]),
        }),
      )
        .parse(unitResponse.data || [])
        .forEach((row) => {
          if (!row.product_id) return;
          reservedUnits.set(row.product_id, [
            ...(reservedUnits.get(row.product_id) || []),
            {
              label: row.label,
              partySize: row.party_size,
              status: row.status,
            },
          ]);
        });
      z.array(
        z.object({
          event_id: z.string(),
          version: z.number(),
          policy: z.record(z.string(), z.string()),
        }),
      )
        .parse(policyResponse.data || [])
        .forEach((row) => {
          if (!policies.has(row.event_id)) policies.set(row.event_id, row.policy);
        });
    }

    const mapped = catalog.map((row) => {
      const summary = summaries.get(row.event_id);
      const staffProducts = products.get(row.event_id) || [];
      const tiers = staffProducts.length
        ? staffProducts.map((product) => {
            const pool = product.inventory_pool_id
              ? pools.get(product.inventory_pool_id)
              : undefined;
            const release = releases.get(product.id);
            return {
              id: product.id,
              name: product.name,
              price: product.price_minor / 100,
              quantity: pool?.capacity ?? 0,
              sold: pool?.sold ?? 0,
              inventoryPoolId: product.inventory_pool_id || undefined,
              purchaseLimit: product.purchase_limit,
              admissionCount: product.admission_count,
              kind: product.product_kind,
              visibility: product.visibility as Event["tiers"][number]["visibility"],
              zone: product.zone,
              description: product.description,
              accessibility: product.accessibility,
              entitlements: product.ticketing_product_entitlements.map((link) => ({
                code: link.ticketing_entitlements.code,
                name: link.ticketing_entitlements.name,
                kind: link.ticketing_entitlements.entitlement_kind,
                quantity: link.quantity,
              })),
              reservedUnits: reservedUnits.get(product.id) || [],
              releaseName: release?.name,
              releaseSequence: release?.sequence,
              releaseStartAt: release?.starts_at || product.sale_start_at || undefined,
              releaseEndAt: release?.ends_at || product.sale_end_at || undefined,
              releaseLimit: release?.allocation_limit ?? undefined,
            };
          })
        : (row.products || []).map((product) => ({
            id: String(product.id),
            name: String(product.name),
            price: Number(product.priceMinor || 0) / 100,
            quantity: Number(product.available || 0),
            sold: 0,
          }));
      return {
        id: row.event_id,
        name: row.name || "Untitled event",
        category: eventCategory(row.event_type),
        date: row.event_date || "",
        time: row.show_time || row.doors_time || "",
        venue: row.venue || "",
        city: row.city || "",
        image: row.artwork_url || "",
        description: row.public_description || "",
        status:
          row.publication_status === "published"
            ? "Live"
            : row.publication_status === "ended"
              ? "Ended"
              : "Draft",
        isPast: row.publication_status === "ended" || isPastEventDate(row.event_date, row.timezone),
        ticketsSold: summary?.sold ?? 0,
        revenue: (summary?.gross_minor ?? 0) / 100,
        checkedIn: summary?.checked_in ?? 0,
        tiers,
        ticketingVersion: row.version ?? 0,
        publicSlug: row.public_slug || undefined,
        salesStartAt: row.sales_start_at || undefined,
        salesEndAt: row.sales_end_at || undefined,
        ticketingPolicy: policies.get(row.event_id) as unknown as Event["ticketingPolicy"],
        promoCodes: promoCodes.get(row.event_id) || [],
      } satisfies Event;
    });
    const eventTime = (event: Event) => {
      const value = Date.parse(`${event.date || "1970-01-01"}T${event.time || "00:00"}`);
      return Number.isFinite(value) ? value : 0;
    };
    return mapped.sort((left, right) => {
      if (left.isPast !== right.isPast) return left.isPast ? 1 : -1;
      return left.isPast ? eventTime(right) - eventTime(left) : eventTime(left) - eventTime(right);
    });
  }

  /** Paginated commerce-domain query. It selects only display-safe order and pass fields. */
  async queryOrders(
    events: Event[],
    page = 0,
    pageSize = 500,
  ): Promise<{ orders: Order[]; tickets: TicketRecord[] }> {
    const response = await requireSupabase()
      .from("ticketing_orders")
      .select(
        `
      id,event_id,status,payment_status,currency,subtotal_minor,discount_minor,fee_minor,tax_minor,total_minor,
      purchaser_snapshot,channel,created_at,
      ticketing_order_items(id,product_id,product_snapshot,quantity,unit_price_minor,line_total_minor),
      ticketing_tickets(id,order_item_id,event_id,status,admission_number,attendee_name,issued_at)
    `,
      )
      .order("created_at", { ascending: false })
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (response.error) throw response.error;
    const rowSchema = z.object({
      id: z.string(),
      event_id: z.string(),
      status: z.string(),
      payment_status: z.string(),
      currency: z.string(),
      subtotal_minor: z.coerce.number(),
      discount_minor: z.coerce.number(),
      fee_minor: z.coerce.number(),
      tax_minor: z.coerce.number(),
      total_minor: z.coerce.number(),
      purchaser_snapshot: z.record(z.string(), z.unknown()),
      channel: z.string(),
      created_at: z.string(),
      ticketing_order_items: z.array(
        z.object({
          id: z.string(),
          product_id: z.string().nullable(),
          product_snapshot: z.record(z.string(), z.unknown()),
          quantity: z.coerce.number(),
          unit_price_minor: z.coerce.number(),
          line_total_minor: z.coerce.number(),
        }),
      ),
      ticketing_tickets: z.array(
        z.object({
          id: z.string(),
          order_item_id: z.string(),
          event_id: z.string(),
          status: z.string(),
          admission_number: z.coerce.number(),
          attendee_name: z.string(),
          issued_at: z.string(),
        }),
      ),
    });
    const rows = z.array(rowSchema).parse(response.data || []);
    const ticketIds = rows.flatMap((row) => row.ticketing_tickets.map((ticket) => ticket.id));
    const scanState = new Map<string, { checkedIn: boolean; occurredAt?: string }>();
    if (ticketIds.length) {
      const scans = await requireSupabase()
        .from("ticketing_scan_events")
        .select("ticket_id,result,occurred_at")
        .in("ticket_id", ticketIds)
        .in("result", ["accepted", "reversed"])
        .order("occurred_at", { ascending: false });
      if (scans.error) throw scans.error;
      z.array(z.object({ ticket_id: z.string(), result: z.string(), occurred_at: z.string() }))
        .parse(scans.data || [])
        .forEach((scan) => {
          if (!scanState.has(scan.ticket_id)) {
            scanState.set(scan.ticket_id, {
              checkedIn: scan.result === "accepted",
              ...(scan.result === "accepted" ? { occurredAt: scan.occurred_at } : {}),
            });
          }
        });
    }
    const tickets: TicketRecord[] = [];
    const orders = rows.map((row) => {
      const event = events.find((item) => item.id === row.event_id);
      const purchaserSnapshotSchema = z.object({
        name: z.string().default("Guest"),
        email: z.string().default(""),
        phone: z.string().default(""),
      });
      const snap = purchaserSnapshotSchema.catch({ name: "Guest", email: "", phone: "" }).parse(row.purchaser_snapshot);
      const name = snap.name;
      const email = snap.email;
      const phone = snap.phone;
      const itemById = new Map(row.ticketing_order_items.map((item) => [item.id, item]));
      row.ticketing_tickets.forEach((ticket) => {
        const item = itemById.get(ticket.order_item_id);
        const state = scanState.get(ticket.id);
        tickets.push({
          id: ticket.id,
          code: ticket.id,
          eventId: ticket.event_id,
          eventName: event?.name || "Event",
          tierName: String(item?.product_snapshot.name || "Admission"),
          quantity: 1,
          pricePaid: (item?.unit_price_minor || 0) / 100,
          customerId: "",
          customerName: ticket.attendee_name || name,
          customerPhone: phone,
          customerEmail: email,
          purchasedAt: ticket.issued_at,
          checkedIn: state?.checkedIn || false,
          ...(state?.occurredAt ? { checkedInAt: state.occurredAt } : {}),
          orderId: row.id,
          admissionNumber: ticket.admission_number,
          status:
            ticket.status === "valid"
              ? "valid"
              : ticket.status === "refunded"
                ? "refunded"
                : "revoked",
          syncStatus: "confirmed",
        });
      });
      const paymentStatus: Order["paymentStatus"] =
        row.payment_status === "paid"
          ? "paid"
          : row.payment_status === "free"
            ? "free"
            : row.payment_status === "refunded"
              ? "refunded"
              : row.payment_status === "failed"
                ? "failed"
                : "pending";
      const status: Order["status"] =
        row.status === "refunded"
          ? "refunded"
          : row.status === "cancelled"
            ? "cancelled"
            : "confirmed";
      const channel: Order["channel"] =
        row.channel === "comp" ? "comp" : row.channel === "door" ? "door" : "online";
      return {
        id: row.id,
        eventId: row.event_id,
        eventName: event?.name || "Event",
        customerId: "",
        customerName: name,
        customerEmail: email,
        customerPhone: phone,
        status,
        paymentStatus,
        channel,
        subtotal: row.subtotal_minor / 100,
        discount: row.discount_minor / 100,
        serviceFee: (row.fee_minor + row.tax_minor) / 100,
        total: row.total_minor / 100,
        createdAt: row.created_at,
        lineItems: row.ticketing_order_items.map((item) => ({
          id: item.id,
          tierId: item.product_id || "",
          tierName: String(item.product_snapshot.name || "Admission"),
          quantity: item.quantity,
          unitPrice: item.unit_price_minor / 100,
          subtotal: item.line_total_minor / 100,
        })),
        ticketIds: row.ticketing_tickets.map((ticket) => ticket.id),
      } satisfies Order;
    });
    return { orders, tickets };
  }

  async queryScannerDevices(): Promise<ScannerDevice[]> {
    const response = await requireSupabase()
      .from("ticketing_scanner_devices")
      .select("id,user_id,name,status,last_seen_at,revoked_at,created_at")
      .order("created_at", { ascending: false });
    if (response.error) throw response.error;
    return z
      .array(
        z.object({
          id: z.string().uuid(),
          user_id: z.string().uuid(),
          name: z.string(),
          status: z.enum(["active", "revoked"]),
          last_seen_at: z.string().nullable(),
          revoked_at: z.string().nullable(),
          created_at: z.string(),
        }),
      )
      .parse(response.data || [])
      .map((row) => ({
        id: row.id,
        userId: row.user_id,
        name: row.name,
        status: row.status,
        lastSeenAt: row.last_seen_at || undefined,
        revokedAt: row.revoked_at || undefined,
        createdAt: row.created_at,
      }));
  }

  async queryScannerAssignments(): Promise<ScannerAssignment[]> {
    const response = await requireSupabase()
      .from("ticketing_event_assignments")
      .select("event_id,user_id,valid_from,valid_until")
      .eq("assignment_role", "scanner");
    if (response.error) throw response.error;
    return z
      .array(
        z.object({
          event_id: z.string(),
          user_id: z.string().uuid(),
          valid_from: z.string().nullable(),
          valid_until: z.string().nullable(),
        }),
      )
      .parse(response.data || [])
      .map((row) => ({
        eventId: row.event_id,
        userId: row.user_id,
        validFrom: row.valid_from || undefined,
        validUntil: row.valid_until || undefined,
      }));
  }

  async queryCustomers(search = "", page = 0): Promise<Customer[]> {
    const response = await requireSupabase().rpc("ticketing_query_crm", {
      p_search: search,
      p_limit: 100,
      p_offset: page * 100,
    });
    if (response.error) throw response.error;
    return z.array(crmRowSchema).parse(response.data || []).map((row) => ({
      id: row.fan_id,
      version: row.profile_version,
      name: row.display_name || row.email || row.phone || "Fan",
      phone: row.phone || "",
      email: row.email || "",
      city: row.city,
      lastEvent: row.last_event_date || "",
      totalTickets: row.total_tickets,
      tags: row.tags,
      ltv: row.lifetime_value_minor / 100,
      smsOptIn: row.sms_opt_in,
      emailOptIn: row.email_opt_in,
      history: [],
      staffNotes: row.internal_notes,
      lifecycleStage:
        row.lifecycle_stage === "vip"
          ? "VIP"
          : row.lifecycle_stage === "repeat_fan"
            ? "Repeat Fan"
            : row.lifecycle_stage === "lead"
              ? "Lead"
              : "Ticket Buyer",
    }));
  }

  async queryCampaigns(): Promise<Campaign[]> {
    const response = await requireSupabase().from("ticketing_campaigns").select("*")
      .order("created_at", { ascending: false }).limit(100);
    if (response.error) throw response.error;
    return z.array(campaignRowSchema).parse(response.data || []).map((row) => ({
      id: row.id,
      name: row.name,
      channel: row.channel,
      segment: String(row.audience_definition["label"] || row.audience_definition["kind"] || "All consented fans"),
      eventId: row.event_id || undefined,
      audienceDefinition: row.audience_definition,
      subject: row.subject || undefined,
      message: row.message,
      recipientCount: row.recipient_count,
      sentAt: row.sent_at || row.scheduled_at || row.created_at,
      deliveryRate: row.recipient_count
        ? `${Math.round((row.delivered_count / row.recipient_count) * 100)}%`
        : "Pending",
      engagementRate: row.status === "sent" ? "Delivered" : row.status,
      status: row.status,
      scheduledFor: row.scheduled_at || undefined,
      deliveredCount: row.delivered_count,
      failedCount: row.failed_count,
      version: row.version,
      lastError: row.last_error || undefined,
    }));
  }

  async queryAutomations(): Promise<AutomationRule[]> {
    const response = await requireSupabase().from("ticketing_automation_rules").select("*")
      .order("created_at", { ascending: false }).limit(100);
    if (response.error) throw response.error;
    const triggerLabels: Record<AutomationRule["triggerKind"], string> = {
      order_confirmed: "Immediately on ticket purchase",
      event_published: "When a Covert Ops event switches to Live",
      inventory_threshold: "When inventory reaches the configured threshold",
      before_doors: "Before doors open",
      event_changed: "When event details materially change",
      event_rescheduled: "When an event is rescheduled",
      event_cancelled: "When an event is cancelled",
      refund_updated: "When a refund status changes",
      after_event: "After the event",
    };
    return z.array(automationRowSchema).parse(response.data || []).map((row) => ({
      id: row.id,
      name: row.name,
      trigger: triggerLabels[row.trigger_kind],
      triggerKind: row.trigger_kind,
      delaySeconds: row.delay_seconds,
      delayLabel:
        row.delay_seconds === 0
          ? "Instant"
          : `${Math.abs(Math.round(row.delay_seconds / 3600))}h ${row.delay_seconds < 0 ? "before" : "after"}`,
      channel: row.channel,
      enabled: row.enabled,
      sentCount: 0,
      template: row.template,
      subject: row.subject || undefined,
      eventId: row.event_id || undefined,
      conditions: row.conditions,
      version: row.version,
    }));
  }

  async queryRefunds(): Promise<RefundRecord[]> {
    const response = await requireSupabase().rpc("ticketing_query_refunds", {
      p_event: null,
      p_limit: 100,
      p_offset: 0,
    });
    if (response.error) throw response.error;
    return z.array(refundRowSchema).parse(response.data || []).map((row) => ({
      id: row.refund_id,
      orderId: row.order_id,
      eventId: row.event_id,
      amount: row.amount_minor / 100,
      reason: row.reason,
      status: row.status,
      providerReference: row.provider_reference || undefined,
      purchaserName: String(row.purchaser_snapshot["name"] || row.purchaser_snapshot["email"] || "Guest"),
      orderTotal: row.order_total_minor / 100,
      orderRefunded: row.order_refunded_minor / 100,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async bootstrap(): Promise<TicketingSnapshot> {
    await this.assertSchema();
    const events = await this.queryEvents();
    const { data: sessionData } = await requireSupabase().auth.getSession();
    const staffSurface =
      window.location.pathname.startsWith("/app") || window.location.pathname.startsWith("/scan");
    const commerceSurface =
      Boolean(sessionData.session) && !window.location.pathname.startsWith("/scan");
    const [commerce, scannerDevices, scannerAssignments, operationalStatus, cancellationRequests,
      customers, campaigns, automations, refunds] =
      await Promise.all([
        commerceSurface ? this.queryOrders(events) : Promise.resolve({ orders: [], tickets: [] }),
        sessionData.session && staffSurface ? this.queryScannerDevices() : Promise.resolve([]),
        sessionData.session && staffSurface ? this.queryScannerAssignments() : Promise.resolve([]),
        sessionData.session && staffSurface ? this.queryOperationalStatus() : Promise.resolve([]),
        sessionData.session && staffSurface
          ? this.queryCancellationRequests()
          : Promise.resolve([]),
        sessionData.session && staffSurface ? this.queryCustomers().catch(() => []) : Promise.resolve([]),
        sessionData.session && staffSurface ? this.queryCampaigns().catch(() => []) : Promise.resolve([]),
        sessionData.session && staffSurface ? this.queryAutomations().catch(() => []) : Promise.resolve([]),
        sessionData.session && staffSurface ? this.queryRefunds().catch(() => []) : Promise.resolve([]),
      ]);
    // Build customer event attendance history from orders
    const enrichedCustomers = customers.map((customer) => {
      const customerOrders = commerce.orders.filter(
        (o) => o.customerEmail && o.customerEmail === customer.email,
      );
      const history = customerOrders.map((o) => ({
        eventId: o.eventId,
        eventName: o.eventName,
        date: o.createdAt,
        tickets: o.lineItems.reduce((s, li) => s + li.quantity, 0),
        amount: o.total,
      }));
      return { ...customer, history };
    });

    // Synthesize notifications from live data
    const readIds: string[] = (() => {
      try {
        return JSON.parse(localStorage.getItem("covert-notif-read") || "[]");
      } catch {
        return [];
      }
    })();
    const now = Date.now();
    const synthesizedNotifications: Notification[] = [
      ...commerce.orders
        .filter((o) => now - new Date(o.createdAt).getTime() < 86400000)
        .map((o) => ({
          id: `order-${o.id}`,
          type: "success" as const,
          title: `New sale: ${o.eventName}`,
          message: `${o.customerName} · $${o.total.toFixed(2)}`,
          timestamp: o.createdAt,
          isRead: readIds.includes(`order-${o.id}`),
        })),
      ...cancellationRequests
        .filter((r) => r.status === "requested")
        .map((r) => ({
          id: `refund-${r.id}`,
          type: "alert" as const,
          title: "Refund request",
          message: r.reason || "No reason given",
          timestamp: r.createdAt,
          isRead: readIds.includes(`refund-${r.id}`),
        })),
      ...events
        .filter((e) => {
          const capacity = e.tiers.reduce((s, t) => s + t.quantity, 0);
          return capacity > 0 && (capacity - e.ticketsSold) / capacity < 0.1;
        })
        .map((e) => {
          const capacity = e.tiers.reduce((s, t) => s + t.quantity, 0);
          return {
            id: `inv-${e.id}`,
            type: "info" as const,
            title: `Low inventory: ${e.name}`,
            message: `${capacity - e.ticketsSold} tickets remaining`,
            timestamp: new Date().toISOString(),
            isRead: readIds.includes(`inv-${e.id}`),
          };
        }),
    ].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    this.snapshot = {
      ...emptySnapshot(),
      events,
      ...commerce,
      scannerDevices,
      scannerAssignments,
      operationalStatus,
      cancellationRequests,
      customers: enrichedCustomers,
      campaigns,
      automations,
      refunds,
      notifications: synthesizedNotifications,
    };
    return this.snapshot;
  }

  async refreshEventData(): Promise<TicketingSnapshot> {
    const events = await this.queryEvents();
    this.snapshot = {
      ...this.snapshot,
      events,
      operationalStatus: await this.queryOperationalStatus(),
    };
    return this.snapshot;
  }

  subscribeEventSignals(eventIds: string[], onSignal: (eventId: string) => void) {
    const client = requireSupabase();
    const channels = [...new Set(eventIds)].map((eventId) =>
      client
        .channel(`ticketing:event:${eventId}`, { config: { private: true } })
        .on("broadcast", { event: "ticketing_changed" }, () => onSignal(eventId))
        .subscribe(),
    );
    return () => {
      channels.forEach((channel) => {
        void client.removeChannel(channel);
      });
    };
  }

  async claimOrder(token: string): Promise<TicketingSnapshot> {
    const client = requireSupabase();
    const { data: sessionData } = await client.auth.getSession();
    const response = await client.functions.invoke("ticketing-retrieve", {
      body: { token, claim: Boolean(sessionData.session) },
    });
    if (response.error) throw response.error;
    const payload = retrievedOrderSchema.parse(response.data);
    if (sessionData.session) {
      const commerce = await this.queryOrders(this.snapshot.events);
      this.snapshot = { ...this.snapshot, ...commerce };
      return this.snapshot;
    }

    const event = this.snapshot.events.find((item) => item.id === payload.order.eventId);
    const purchaser = payload.order.purchaser;
    const guestTickets: TicketRecord[] = payload.tickets.map((ticket) => ({
      id: ticket.id,
      code: ticket.credential || ticket.id,
      ...(ticket.credential ? { qrPayload: ticket.credential } : {}),
      ...(ticket.appleWalletUrl ? { appleWalletUrl: ticket.appleWalletUrl } : {}),
      ...(ticket.googleWalletUrl ? { googleWalletUrl: ticket.googleWalletUrl } : {}),
      eventId: ticket.eventId,
      eventName: event?.name || "Event",
      tierName: "Admission",
      quantity: 1,
      pricePaid: payload.order.totalMinor / Math.max(payload.tickets.length, 1) / 100,
      customerId: "",
      customerName: ticket.attendeeName || String(purchaser["name"] || "Guest"),
      customerPhone: String(purchaser["phone"] || ""),
      customerEmail: String(purchaser["email"] || ""),
      purchasedAt: ticket.issuedAt,
      checkedIn: false,
      orderId: payload.order.id,
      admissionNumber: ticket.admissionNumber,
      status:
        ticket.status === "valid" ? "valid" : ticket.status === "refunded" ? "refunded" : "revoked",
      syncStatus: "confirmed",
    }));
    const guestOrder: Order = {
      id: payload.order.id,
      eventId: payload.order.eventId,
      eventName: event?.name || "Event",
      customerId: "",
      customerName: String(purchaser["name"] || "Guest"),
      customerEmail: String(purchaser["email"] || ""),
      customerPhone: String(purchaser["phone"] || ""),
      status:
        payload.order.status === "cancelled"
          ? "cancelled"
          : payload.order.status === "refunded"
            ? "refunded"
            : "confirmed",
      paymentStatus: payload.order.totalMinor > 0 ? "paid" : "free",
      channel: "online",
      subtotal: payload.order.totalMinor / 100,
      discount: 0,
      serviceFee: 0,
      total: payload.order.totalMinor / 100,
      createdAt: payload.order.createdAt,
      lineItems: [],
      ticketIds: guestTickets.map((ticket) => ticket.id),
    };
    this.snapshot = {
      ...this.snapshot,
      orders: [guestOrder, ...this.snapshot.orders.filter((order) => order.id !== guestOrder.id)],
      tickets: [
        ...guestTickets,
        ...this.snapshot.tickets.filter(
          (ticket) => !guestTickets.some((guestTicket) => guestTicket.id === ticket.id),
        ),
      ],
    };
    return this.snapshot;
  }

  async requestCancellation(input: { orderId: string; reason: string }) {
    const response = await requireSupabase().rpc("ticketing_request_cancellation", {
      p_order: input.orderId,
      p_reason: input.reason.trim(),
      p_idempotency_key: `cancel-${crypto.randomUUID()}`,
    });
    if (response.error) throw response.error;
    const result = z
      .object({ requestId: z.string().uuid(), status: z.string() })
      .parse(response.data);
    return { snapshot: this.snapshot, requestId: result.requestId };
  }

  async resolveCancellation(input: { requestId: string; approve: boolean; note?: string }) {
    const response = await requireSupabase().rpc("ticketing_resolve_cancellation", {
      p_request: input.requestId,
      p_approve: input.approve,
      p_note: input.note || "",
    });
    if (response.error) throw response.error;
    z.object({
      requestId: z.string().uuid(),
      status: z.string(),
      orderId: z.string().uuid(),
    }).parse(response.data);
    const commerce = await this.queryOrders(this.snapshot.events);
    this.snapshot = {
      ...this.snapshot,
      ...commerce,
      operationalStatus: await this.queryOperationalStatus(),
      cancellationRequests: await this.queryCancellationRequests(),
    };
    return this.snapshot;
  }

  async queryOperationalStatus(): Promise<OperationalStatus[]> {
    const response = await requireSupabase().rpc("ticketing_operational_status", { p_event: null });
    if (response.error) throw response.error;
    return z
      .array(operationalStatusRowSchema)
      .parse(response.data || [])
      .map((row) => ({
        eventId: row.event_id,
        pendingOutbox: row.pending_outbox,
        failedOutbox: row.failed_outbox,
        expiringHolds: row.expiring_holds,
        inventoryViolations: row.inventory_violations,
        scanConflicts: row.scan_conflicts,
        webhookFailures: row.webhook_failures,
        providerMismatches: row.provider_mismatches,
        unresolvedAlerts: row.unresolved_alerts,
      }));
  }

  async queryCancellationRequests(): Promise<CancellationRequest[]> {
    const response = await requireSupabase()
      .from("ticketing_order_requests")
      .select("id,order_id,event_id,reason,status,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (response.error) throw response.error;
    return z
      .array(
        z.object({
          id: z.string().uuid(),
          order_id: z.string().uuid(),
          event_id: z.string(),
          reason: z.string(),
          status: z.enum(["requested", "approved", "declined", "cancelled"]),
          created_at: z.string(),
        }),
      )
      .parse(response.data || [])
      .map((row) => ({
        id: row.id,
        orderId: row.order_id,
        eventId: row.event_id,
        reason: row.reason,
        status: row.status,
        createdAt: row.created_at,
      }));
  }

  async requestRefund(input: { orderId: string; amount: number; reason: string }) {
    const response = await requireSupabase().functions.invoke("ticketing-refund", {
      body: {
        action: "request",
        orderId: input.orderId,
        amountMinor: Math.round(input.amount * 100),
        reason: input.reason.trim(),
        idempotencyKey: `refund-${crypto.randomUUID()}`,
      },
    });
    if (response.error) throw response.error;
    const result = z
      .object({ refundId: z.string().uuid(), status: z.string() })
      .parse(response.data);
    this.snapshot = { ...this.snapshot, refunds: await this.queryRefunds() };
    return { snapshot: this.snapshot, refundId: result.refundId };
  }

  async resetDemo() {
    return unavailable("Demo reset");
  }
  async createEvent(_event: Event) {
    return unavailable("Event creation; create canonical events in Covert OS");
  }

  async updateEvent(event: Event): Promise<TicketingSnapshot> {
    const response = await requireSupabase().functions.invoke("ticketing-manage-event", {
      body: { action: "update", event },
    });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, events: await this.queryEvents() };
    return this.snapshot;
  }

  async unlockEvent(eventId: string, accessCode: string): Promise<TicketingSnapshot> {
    const event = this.snapshot.events.find((candidate) => candidate.id === eventId);
    if (!event?.publicSlug) throw new Error("This event does not have a public ticket link.");
    const response = await requireSupabase().functions.invoke("ticketing-checkout", {
      body: { action: "unlock", publicSlug: event.publicSlug, accessCode: accessCode.trim() },
    });
    if (response.error) throw response.error;
    const row = z
      .array(
        z.object({ event_id: z.string(), products: z.array(z.record(z.string(), z.unknown())) }),
      )
      .parse(response.data || [])[0];
    if (!row) throw new Error("Access code is invalid or unavailable.");
    const codeProducts = row.products.filter((product) => product.visibility === "code");
    if (!codeProducts.length) throw new Error("Access code is invalid or unavailable.");
    const entitlementSchema = z.array(
      z.object({
        code: z.string(),
        name: z.string(),
        kind: z.enum([
          "admission",
          "early_entry",
          "skip_line",
          "meet_greet",
          "vip_area",
          "open_bar",
          "merchandise",
          "chair",
          "parking",
          "accessibility",
          "other",
        ]),
        quantity: z.coerce.number(),
      }),
    );
    const unlocked = codeProducts.map((product) => ({
      id: String(product.id),
      name: String(product.name),
      price: Number(product.priceMinor || 0) / 100,
      quantity: Number(product.available || 0),
      sold: 0,
      purchaseLimit: Number(product.purchaseLimit || 8),
      admissionCount: Number(product.admissionCount ?? 1),
      kind: product.kind as Event["tiers"][number]["kind"],
      visibility: "code" as const,
      zone: String(product.zone || ""),
      description: String(product.description || ""),
      accessibility: Boolean(product.accessibility),
      accessCode: accessCode.trim().toUpperCase(),
      entitlements: entitlementSchema.parse(product.entitlements || []),
    }));
    const publicTiers = event.tiers.filter((tier) => tier.visibility !== "code");
    this.snapshot = {
      ...this.snapshot,
      events: this.snapshot.events.map((candidate) =>
        candidate.id === eventId
          ? { ...candidate, tiers: [...publicTiers, ...unlocked] }
          : candidate,
      ),
    };
    return this.snapshot;
  }

  async deleteEvent(_id: string) {
    return unavailable("Event deletion; cancel or archive the canonical event in Covert OS");
  }

  async checkout(rawInput: CheckoutInput): Promise<CheckoutResult> {
    const input = checkoutInputSchema.parse(rawInput);
    const event = this.snapshot.events.find((item) => item.id === input.eventId);
    const tier = event?.tiers.find((item) => item.id === input.tierId);
    if (!event || !tier) throw new Error("The selected ticket product is no longer available.");
    if (tier.price > 0)
      throw new Error(
        "Paid checkout is disabled until a payment provider is selected and approved.",
      );

    const client = requireSupabase();
    const mutationId = crypto.randomUUID();
    const reserve = await client.functions.invoke("ticketing-checkout", {
      body: {
        action: "reserve",
        eventId: input.eventId,
        items: [{ productId: input.tierId, quantity: input.quantity }],
        idempotencyKey: `hold-${mutationId}`,
        holdMinutes: 12,
        accessCode: input.accessCode || tier.accessCode,
        promoCode: input.promoCode,
      },
    });
    if (reserve.error) throw reserve.error;
    const hold = reserveResultSchema.parse(reserve.data);
    const finalize = await client.functions.invoke("ticketing-checkout", {
      body: {
        action: "finalize-free",
        holdId: hold.holdId,
        customer: { ...input.customerInfo, marketingConsent: input.marketingConsent },
        idempotencyKey: `order-${mutationId}`,
      },
    });
    if (finalize.error) throw finalize.error;
    const confirmed = freeOrderResultSchema.parse(finalize.data);
    const retrieval = await client.functions.invoke("ticketing-retrieve", {
      body: { token: confirmed.retrievalToken },
    });
    if (retrieval.error) throw retrieval.error;
    const payload = retrievedOrderSchema.parse(retrieval.data);

    const tickets: TicketRecord[] = payload.tickets.map((ticket) => ({
      id: ticket.id,
      code: ticket.credential || ticket.id,
      ...(ticket.credential ? { qrPayload: ticket.credential } : {}),
      ...(ticket.appleWalletUrl ? { appleWalletUrl: ticket.appleWalletUrl } : {}),
      ...(ticket.googleWalletUrl ? { googleWalletUrl: ticket.googleWalletUrl } : {}),
      eventId: ticket.eventId,
      eventName: event.name,
      tierName: tier.name,
      quantity: 1,
      pricePaid: 0,
      customerId: "",
      customerName: ticket.attendeeName,
      customerPhone: input.customerInfo.phone,
      customerEmail: input.customerInfo.email,
      purchasedAt: ticket.issuedAt,
      checkedIn: false,
      orderId: payload.order.id,
      admissionNumber: ticket.admissionNumber,
      status: ticket.status === "valid" ? "valid" : "revoked",
      syncStatus: "confirmed",
    }));
    const order: Order = {
      id: payload.order.id,
      eventId: event.id,
      eventName: event.name,
      customerId: "",
      customerName: input.customerInfo.name,
      customerEmail: input.customerInfo.email,
      customerPhone: input.customerInfo.phone,
      status: "confirmed",
      paymentStatus: "free",
      channel: "online",
      subtotal: (hold.subtotalMinor || 0) / 100,
      discount: (hold.discountMinor || 0) / 100,
      serviceFee: 0,
      total: hold.totalMinor / 100,
      createdAt: payload.order.createdAt,
      lineItems: [
        {
          id: tier.id,
          tierId: tier.id,
          tierName: tier.name,
          quantity: input.quantity,
          unitPrice: 0,
          subtotal: 0,
        },
      ],
      ticketIds: tickets.map((ticket) => ticket.id),
    };
    this.snapshot = {
      ...this.snapshot,
      events: this.snapshot.events.map((e) =>
        e.id === input.eventId
          ? { ...e, ticketsSold: e.ticketsSold + input.quantity }
          : e,
      ),
      orders: [order, ...this.snapshot.orders],
      tickets: [...tickets, ...this.snapshot.tickets],
    };
    return { snapshot: this.snapshot, tickets, order };
  }

  async submitVipInquiry(rawInput: VipInquiryInput): Promise<TicketingSnapshot> {
    const input = vipInquirySchema.parse(rawInput);
    const response = await requireSupabase().functions.invoke("ticketing-vip-inquiry", {
      body: input,
    });
    if (response.error) throw response.error;
    return this.snapshot;
  }

  async scan(rawInput: ScanInput): Promise<{ snapshot: TicketingSnapshot; outcome: ScanOutcome }> {
    const input = scanInputSchema.parse(rawInput);
    if (!input.codeOrPayload)
      throw new Error("Production scanning requires the signed QR credential.");
    const deviceId = await ensureScannerDevice(input.eventId);
    const offline = input.offline || !navigator.onLine;
    if (offline) {
      await acceptOffline(input.eventId, input.codeOrPayload, deviceId);
      return {
        snapshot: this.snapshot,
        outcome: {
          status: "success",
          title: "Provisional admission",
          subtitle: "Queued securely for reconciliation.",
          provisional: true,
        },
      };
    }
    await refreshManifest(input.eventId, deviceId);
    const clientEventRef = crypto.randomUUID();
    const occurredAt = new Date().toISOString();
    const deviceSignature = await signScannerRequest(
      deviceId,
      input.eventId,
      clientEventRef,
      occurredAt,
    );
    const response = await requireSupabase().functions.invoke("ticketing-scan", {
      body: { ...input, deviceId, offline: false, clientEventRef, occurredAt, deviceSignature },
    });
    if (response.error) throw response.error;
    const result = z
      .object({
        result: z.string(),
        ticketId: z.string().optional(),
        ticket: z
          .object({
            id: z.string(),
            eventId: z.string(),
            orderId: z.string(),
            attendeeName: z.string(),
            admissionNumber: z.coerce.number(),
            status: z.string(),
            issuedAt: z.string(),
            tierName: z.string(),
          })
          .optional(),
      })
      .parse(response.data);
    const accepted = result.result === "accepted";
    let admitted: TicketRecord | undefined;
    if (result.ticket) {
      const event = this.snapshot.events.find((item) => item.id === result.ticket!.eventId);
      admitted = {
        id: result.ticket.id,
        code: input.codeOrPayload,
        qrPayload: input.codeOrPayload,
        eventId: result.ticket.eventId,
        eventName: event?.name || "Event",
        tierName: result.ticket.tierName,
        quantity: 1,
        pricePaid: 0,
        customerId: "",
        customerName: result.ticket.attendeeName,
        customerPhone: "",
        customerEmail: "",
        purchasedAt: result.ticket.issuedAt,
        checkedIn: accepted,
        checkedInAt: accepted ? new Date().toISOString() : undefined,
        orderId: result.ticket.orderId,
        admissionNumber: result.ticket.admissionNumber,
        status: result.ticket.status === "valid" ? "valid" : "revoked",
        syncStatus: "confirmed",
      };
      this.snapshot = {
        ...this.snapshot,
        tickets: [
          admitted,
          ...this.snapshot.tickets.filter((ticket) => ticket.id !== admitted!.id),
        ],
      };
    }
    return {
      snapshot: this.snapshot,
      outcome: {
        status: accepted ? "success" : "error",
        title: accepted ? "Admitted" : result.result.replaceAll("_", " "),
        subtitle: accepted ? "Ticket accepted." : "Admission was not accepted.",
        provisional: false,
        ticket: admitted,
      },
    };
  }

  async reconcileOfflineScans() {
    if (!navigator.onLine) return { snapshot: this.snapshot, confirmed: 0, conflicts: 0 };
    let confirmed = 0;
    let conflicts = 0;
    const grouped = new Map<string, Awaited<ReturnType<typeof pendingScans>>>();
    for (const scan of await pendingScans()) {
      const key = `${scan.eventId}:${scan.deviceId}:${scan.manifestVersion || 1}`;
      grouped.set(key, [...(grouped.get(key) || []), scan]);
    }
    for (const scans of grouped.values()) {
      let batchAccepted = 0;
      let batchConflicts = 0;
      const processed: typeof scans = [];
      for (const scan of scans) {
        const deviceSignature = await signScannerRequest(
          scan.deviceId,
          scan.eventId,
          scan.id,
          scan.occurredAt,
        );
        const response = await requireSupabase().functions.invoke("ticketing-scan", {
          body: {
            eventId: scan.eventId,
            codeOrPayload: scan.credential,
            deviceId: scan.deviceId,
            offline: true,
            clientEventRef: scan.id,
            occurredAt: scan.occurredAt,
            deviceSignature,
          },
        });
        if (response.error) continue;
        const result = z
          .object({
            result: z.string(),
            ticketId: z.string().optional(),
            ticket: z.object({ id: z.string() }).passthrough().optional(),
          })
          .parse(response.data);
        if (result.result === "accepted") batchAccepted += 1;
        else batchConflicts += 1;
        processed.push(scan);
        const ticketId = result.ticket?.id || result.ticketId;
        if (ticketId) {
          this.snapshot = {
            ...this.snapshot,
            tickets: this.snapshot.tickets.map((ticket) =>
              ticket.id === ticketId
                ? {
                    ...ticket,
                    checkedIn: result.result === "accepted",
                    checkedInAt:
                      result.result === "accepted" ? scan.occurredAt : ticket.checkedInAt,
                    syncStatus: result.result === "accepted" ? "confirmed" : "conflict",
                  }
                : ticket,
            ),
          };
        }
      }
      if (!processed.length) continue;
      const first = processed[0];
      const batch = await requireSupabase().functions.invoke("ticketing-device", {
        body: {
          action: "reconcile",
          eventId: first.eventId,
          deviceId: first.deviceId,
          manifestVersion: first.manifestVersion || 1,
          clientBatchRef: first.id,
          acceptedCount: batchAccepted,
          conflictCount: batchConflicts,
        },
      });
      if (batch.error) continue;
      await Promise.all(processed.map((scan) => removePendingScan(scan.id)));
      confirmed += batchAccepted;
      conflicts += batchConflicts;
    }
    return { snapshot: this.snapshot, confirmed, conflicts };
  }
  async reverseCheckIn(ticketId: string) {
    const ticket = this.snapshot.tickets.find((item) => item.id === ticketId);
    if (!ticket) throw new Error("The checked-in ticket is not available in this device session.");
    const deviceId = await ensureScannerDevice(ticket.eventId);
    const clientEventRef = crypto.randomUUID();
    const occurredAt = new Date().toISOString();
    const deviceSignature = await signScannerRequest(
      deviceId,
      ticket.eventId,
      clientEventRef,
      occurredAt,
    );
    const response = await requireSupabase().functions.invoke("ticketing-reverse-scan", {
      body: {
        ticketId,
        eventId: ticket.eventId,
        deviceId,
        clientEventRef,
        occurredAt,
        deviceSignature,
      },
    });
    if (response.error) throw response.error;
    z.object({ result: z.literal("reversed"), ticketId: z.string() }).parse(response.data);
    this.snapshot = {
      ...this.snapshot,
      tickets: this.snapshot.tickets.map((item) =>
        item.id === ticketId ? { ...item, checkedIn: false, checkedInAt: undefined } : item,
      ),
    };
    return this.snapshot;
  }

  async revokeScannerDevice(deviceId: string) {
    const response = await requireSupabase().functions.invoke("ticketing-device", {
      body: { action: "revoke", deviceId },
    });
    if (response.error) throw response.error;
    this.snapshot = {
      ...this.snapshot,
      scannerDevices: this.snapshot.scannerDevices.map((device) =>
        device.id === deviceId
          ? { ...device, status: "revoked", revokedAt: new Date().toISOString() }
          : device,
      ),
    };
    return this.snapshot;
  }

  async setScannerAssignment(input: {
    eventId: string;
    userId: string;
    active: boolean;
    validFrom?: string;
    validUntil?: string;
  }) {
    const response = await requireSupabase().rpc("ticketing_set_scanner_assignment", {
      p_event: input.eventId,
      p_user: input.userId,
      p_active: input.active,
      p_valid_from: input.validFrom || null,
      p_valid_until: input.validUntil || null,
    });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, scannerAssignments: await this.queryScannerAssignments() };
    return this.snapshot;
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
    const event = this.snapshot.events.find((item) => item.id === input.eventId);
    const tier = event?.tiers.find((item) => item.id === input.productId);
    if (!event || !tier)
      throw new Error("Select a valid admission product before issuing door passes.");
    const deviceId = await ensureScannerDevice(event.id);
    const mutationId = crypto.randomUUID();
    const response = await requireSupabase().functions.invoke("ticketing-staff-order", {
      body: {
        eventId: input.eventId,
        productId: tier.id,
        quantity: input.quantity,
        customer: { name: input.customerName, phone: input.customerPhone },
        unitPriceMinor: input.isComp ? 0 : Math.round((input.pricePaid * 100) / input.quantity),
        isComp: input.isComp,
        idempotencyKey: `door-${mutationId}`,
      },
    });
    if (response.error) throw response.error;
    const issued = staffOrderResultSchema.parse(response.data);
    const records: TicketRecord[] = issued.tickets.map((ticket) => ({
      id: ticket.id,
      code: ticket.credential,
      qrPayload: ticket.credential,
      eventId: event.id,
      eventName: event.name,
      tierName: tier.name,
      quantity: 1,
      pricePaid: input.isComp ? 0 : input.pricePaid / input.quantity,
      customerId: "",
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      customerEmail: "",
      purchasedAt: ticket.issuedAt,
      checkedIn: false,
      orderId: issued.orderId,
      admissionNumber: ticket.admissionNumber,
      status: "valid",
      syncStatus: "confirmed",
    }));
    this.snapshot = { ...this.snapshot, tickets: [...records, ...this.snapshot.tickets] };
    const deviceId = await ensureScannerDevice(event.id);
    for (const ticket of records) {
      await this.scan({
        eventId: event.id,
        deviceId,
        codeOrPayload: ticket.qrPayload!,
        offline: false,
      });
    }
    const first = this.snapshot.tickets.find((ticket) => ticket.id === records[0].id) || records[0];
    return {
      snapshot: this.snapshot,
      ticket: { ...first, quantity: records.length, pricePaid: input.pricePaid },
    };
  }
  async addCustomer(_customer: Customer) {
    return unavailable("CRM lead creation; fan records are created from verified checkout identities");
  }
  async updateCustomer(customer: Customer) {
    const stage =
      customer.lifecycleStage === "VIP"
        ? "vip"
        : customer.lifecycleStage === "Repeat Fan"
          ? "repeat_fan"
          : customer.lifecycleStage === "Lead"
            ? "lead"
            : "ticket_buyer";
    const response = await requireSupabase().rpc("ticketing_save_fan_profile", {
      p_fan: customer.id,
      p_version: customer.version || 0,
      p_stage: stage,
      p_tags: customer.tags,
      p_notes: customer.staffNotes || "",
      p_table_number: customer.tableNumber ?? null,
      p_preferences: {},
    });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, customers: await this.queryCustomers() };
    return this.snapshot;
  }
  async loadMoreCustomers(): Promise<TicketingSnapshot> {
    const page = Math.floor(this.snapshot.customers.length / 100);
    const nextPage = await this.queryCustomers("", page);
    this.snapshot = { ...this.snapshot, customers: [...this.snapshot.customers, ...nextPage] };
    return this.snapshot;
  }
  async messageCustomer(customerId: string, input: DirectMessageInput): Promise<TicketingSnapshot> {
    const customer = this.snapshot.customers.find((c) => c.id === customerId);
    if (!customer) throw new Error("Customer not found in CRM.");
    const campaign: Campaign = {
      id: crypto.randomUUID(),
      name: `Direct: ${customer.name}`,
      channel: input.channel,
      segment: "Direct",
      audienceDefinition: { kind: "fan_ids", fan_ids: [customerId] },
      subject: input.subject || "",
      message: input.message,
      recipientCount: 1,
      sentAt: new Date().toISOString(),
      deliveryRate: "",
      engagementRate: "",
      status: "scheduled",
      scheduledFor: new Date().toISOString(),
    };
    await this.createCampaign(campaign);
    return this.snapshot;
  }
  async bulkCustomers(_input: {
    customerIds: string[];
    action: "add-tag" | "sync-ghl" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) {
    const selected = this.snapshot.customers.filter((customer) => _input.customerIds.includes(customer.id));
    for (const customer of selected) {
      const tags = _input.action === "add-tag" && _input.tag
        ? [...new Set([...customer.tags, _input.tag])]
        : customer.tags;
      const lifecycleStage = _input.action === "set-stage" && _input.lifecycleStage
        ? _input.lifecycleStage
        : customer.lifecycleStage;
      await this.updateCustomer({ ...customer, tags, lifecycleStage });
    }
    return this.snapshot;
  }
  async createCampaign(campaign: Campaign) {
    const response = await requireSupabase().rpc("ticketing_save_campaign", {
      p_campaign: {
        id: campaign.id && !campaign.id.startsWith("cmp-") ? campaign.id : undefined,
        eventId: campaign.eventId,
        name: campaign.name,
        channel: campaign.channel,
        audienceDefinition: campaign.audienceDefinition || { kind: campaign.segment, label: campaign.segment },
        subject: campaign.subject || "",
        message: campaign.message,
        status: "draft",
        idempotencyKey: `campaign-${crypto.randomUUID()}`,
      },
    });
    if (response.error) throw response.error;
    const saved = z.object({ id: z.string().uuid() }).passthrough().parse(response.data);
    if (campaign.status === "scheduled" || campaign.status === "queued" || campaign.status === "sent") {
      const schedule = await requireSupabase().rpc("ticketing_schedule_campaign", {
        p_campaign: saved.id,
        p_scheduled_at: campaign.scheduledFor
          ? new Date(campaign.scheduledFor).toISOString()
          : new Date().toISOString(),
      });
      if (schedule.error) throw schedule.error;
    }
    this.snapshot = { ...this.snapshot, campaigns: await this.queryCampaigns() };
    return this.snapshot;
  }
  async dispatchCampaign(id: string) {
    const response = await requireSupabase().rpc("ticketing_schedule_campaign", {
      p_campaign: id,
      p_scheduled_at: new Date().toISOString(),
    });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, campaigns: await this.queryCampaigns() };
    return this.snapshot;
  }
  async deleteCampaign(id: string) {
    const response = await requireSupabase().rpc("ticketing_cancel_campaign", { p_campaign: id });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, campaigns: await this.queryCampaigns() };
    return this.snapshot;
  }
  async toggleAutomation(id: string) {
    const rule = this.snapshot.automations.find((candidate) => candidate.id === id);
    if (!rule) throw new Error("Automation not found.");
    return this.updateAutomation(id, { enabled: !rule.enabled });
  }
  async updateAutomation(id: string, patch: Partial<AutomationRule>) {
    const rule = this.snapshot.automations.find((candidate) => candidate.id === id);
    if (!rule) throw new Error("Automation not found.");
    const next = { ...rule, ...patch };
    const response = await requireSupabase().rpc("ticketing_save_automation", {
      p_rule: {
        id,
        version: rule.version || 0,
        eventId: next.eventId,
        name: next.name,
        triggerKind: next.triggerKind,
        delaySeconds: next.delaySeconds,
        channel: next.channel,
        conditions: next.conditions || {},
        subject: next.subject || "",
        template: next.template,
        enabled: next.enabled,
      },
    });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, automations: await this.queryAutomations() };
    return this.snapshot;
  }
  async createAutomation(rule: Omit<AutomationRule, "id" | "sentCount">) {
    const response = await requireSupabase().rpc("ticketing_save_automation", {
      p_rule: {
        eventId: rule.eventId,
        name: rule.name,
        triggerKind: rule.triggerKind,
        delaySeconds: rule.delaySeconds,
        channel: rule.channel,
        conditions: rule.conditions || {},
        subject: rule.subject || "",
        template: rule.template,
        enabled: rule.enabled,
      },
    });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, automations: await this.queryAutomations() };
    return this.snapshot;
  }
  async deleteAutomation(id: string) {
    const response = await requireSupabase().rpc("ticketing_delete_automation", { p_rule: id });
    if (response.error) throw response.error;
    this.snapshot = { ...this.snapshot, automations: await this.queryAutomations() };
    return this.snapshot;
  }
  async initiatePayout(_method: "Standard" | "Instant") {
    return unavailable("Payouts");
  }
  async addCrew(_member: { name: string; role: string; phone: string }) {
    return unavailable("Staff administration; manage staff in Covert OS");
  }
  async removeCrew(_id: string) {
    return unavailable("Staff administration; manage staff in Covert OS");
  }
  async markNotificationsRead() {
    const ids = this.snapshot.notifications.map((n) => n.id);
    try {
      localStorage.setItem("covert-notif-read", JSON.stringify(ids));
    } catch {
      // localStorage unavailable in some contexts
    }
    this.snapshot = {
      ...this.snapshot,
      notifications: this.snapshot.notifications.map((n) => ({ ...n, isRead: true })),
    };
    return this.snapshot;
  }
  async updateSecurityConfig(_config: Partial<SecurityConfig>) {
    return unavailable("Demo PIN security");
  }
}
