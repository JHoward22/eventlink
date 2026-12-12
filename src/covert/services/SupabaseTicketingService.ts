// @ts-nocheck -- ported prototype code; strict types pending
import { z } from "@/lib/zod";
import { requireSupabase } from "../integrations/supabase/client";
import { getCurrentOrgId, orgHeaders, setCurrentOrgId } from "../orgContext";
import { eventLinkFromPath, isFanRoute, isWalletPath, storefrontSlug } from "../fanRoutes";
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
  AccessInfo,
  TeamMember,
  TeamInvitation,
  Dispute,
  SmsUsage,
  AudienceDefinition,
  AudiencePreview,
  FinanceOverview,
  FinanceSummary,
  PlatformFeeSettings,
  PlatformOverview,
  RefundOrderInput,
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
  StaffAccessChoice,
  TicketRecord,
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
  DoorPlatform,
  EventbriteEventSummary,
  EventbriteStatus,
  ExternalTicket,
  ImportSummary,
  OrderEvidence,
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
import {
  EventCreatedError,
  type CheckoutResult,
  type EventScreenSave,
  type FinanceRange,
  type ScanOutcome,
  type TicketingService,
  type TicketingSnapshot,
} from "./TicketingService";
import {
  automationRowSchema,
  campaignRowSchema,
  crmRowSchema,
  eventCatalogRowSchema,
  eventSummaryRowSchema,
  financeOverviewSchema,
  financeSummarySchema,
  freeOrderResultSchema,
  operationalStatusRowSchema,
  paidCheckoutStatusSchema,
  platformOverviewSchema,
  providerCheckoutSchema,
  refundResultSchema,
  poolRowSchema,
  productRowSchema,
  releaseRowSchema,
  refundRowSchema,
  reserveResultSchema,
  retrievedOrderSchema,
  schemaVersionSchema,
  staffOrderResultSchema,
  teamInvitationsSchema,
  disputeListSchema,
  smsUsageSchema,
  doorScanResultSchema,
  eventbriteEventsSchema,
  eventbriteStatusSchema,
  externalTicketListSchema,
  importSummarySchema,
  orderEvidenceSchema,
  scanLogSchema,
  webhookCaptureListSchema,
  fanPageSchema,
  fanProfileSchema,
  fanSegmentSchema,
  externalListingSchema,
  myOrgsSchema,
  publicOrganizationSchema,
  legalDocumentsSchema,
  legalStatusSchema,
  createdOrganizationSchema,
} from "./supabaseSchemas";
import { describeDoorResult } from "../doorOutcome";
import type { ExternalTicketInput } from "../../../supabase/functions/_shared/externalTickets";
import { isPastEventDate } from "../eventLifecycle";
import { friendlySaveError, normalizeSetup, setupProblems, slugify } from "../ticketSetup";
import {
  EMPTY_EVENT_DRAFT,
  draftForCreate,
  resolveTimezone,
  type EventWizardOptions,
  type NewEventDraft,
} from "../eventWizard";
import { trackingRefFor } from "../trackingRef";
import {
  acceptOffline,
  ensureScannerDevice,
  pendingScans,
  refreshManifest,
  removePendingScan,
  signScannerRequest,
} from "./offlineScanner";

/** Oldest database this build can run against. Newer features switch on when the database has them. */
const MIN_SCHEMA_VERSION = 3;
/** Messaging fixes (audiences, automations that fire, system messages). */
const MESSAGING_SCHEMA_VERSION = 5;
/** Stripe payments, refunds, Finances and the platform console. */
const PAYMENTS_SCHEMA_VERSION = 6;
/** Access levels (platform owner, managers, full or door-only staff) and Team & access. */
const ACCESS_SCHEMA_VERSION = 7;
/** Door access at chosen events, the scanner honouring door access, and new events from here. */
const EVENT_CREATE_SCHEMA_VERSION = 10;
/** Settings › Integrations and delivery that runs every minute. */
const INTEGRATIONS_SCHEMA_VERSION = 11;
/** Tracking links per event and the order desk (sources, details, resend tickets). */
const LINKS_SCHEMA_VERSION = 13;
/** Owner/Admins add team members from Team & access. */
const NEW_MEMBER_SCHEMA_VERSION = 14;
const EVENT_DETAILS_SCHEMA_VERSION = 15;
/** The event screen: Show on Explore, saved settings, event details and flyers (migration 0103). */
const EVENT_SCREEN_SCHEMA_VERSION = 19;

const integrationsSchema = z.object({
  integrations: z
    .array(
      z.object({
        channel: z.enum(["email", "sms"]),
        provider: z.enum(["resend", "sendgrid", "twilio"]),
        config: z
          .record(z.string(), z.unknown())
          .transform((c) =>
            Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v ?? "")])),
          ),
        status: z.enum(["connected", "error"]),
        verifiedAt: z.string().nullable().optional(),
        lastTestAt: z.string().nullable().optional(),
        lastError: z.string().nullable().optional(),
        connectedBy: z.string().optional(),
        updatedAt: z.string().optional(),
      }),
    )
    .catch([]),
  delivery: z
    .object({
      scheduled: z.boolean(),
      lastRunAt: z.string().nullable(),
      lastFailed: z.number().catch(0),
      lastError: z.string().nullable(),
      pendingJobs: z.number().catch(0),
    })
    .nullable()
    .catch(null),
  platform: z.object({
    email: z.object({ provider: z.string(), fromEmail: z.string() }).nullable(),
    sms: z.object({ provider: z.string(), from: z.string() }).nullable(),
    stripe: z.object({ ready: z.boolean(), mode: z.string() }),
  }),
  stripeAccount: z
    .object({
      charges_enabled: z.boolean(),
      payouts_enabled: z.boolean(),
      details_submitted: z.boolean(),
      requirements_due: z.array(z.string()).catch([]),
      disabled_reason: z.string().nullable(),
      bank_name: z.string().nullable(),
      bank_last4: z.string().nullable(),
    })
    .nullable()
    .catch(null),
  checklist: z
    .array(z.object({ key: z.string(), label: z.string(), done: z.boolean(), detail: z.string() }))
    .nullable()
    .catch(null),
});

/** A random id this browser keeps, so a visit to an event page counts once per visitor per day. */
function pageVisitorId(): string {
  const key = "covert-tickets-visitor";
  try {
    const known = localStorage.getItem(key);
    if (known && known.length >= 8) return known;
    const fresh = crypto.randomUUID();
    localStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

/** The access check couldn't be completed (as opposed to answering "no access"). */
export class AccessCheckError extends Error {
  readonly accessCheck = true;
}

/**
 * Fan pages: the store at the main address, event pages, My tickets and pass links. Everything else
 * (/app, /scan) is the staff app. A manager's "Preview fan store" (`?preview=staff`) loads exactly what
 * fans get (published events and past events), not the staff copy where past events are drafts.
 */
export function isFanPath(path: string, _search = "") {
  return isFanRoute(path);
}

/** Fan pages, including a manager's preview of them: only ever show the signed-in person's own orders. */
export function isFanSurface(path: string) {
  return isFanRoute(path);
}

const NO_ACCESS: AccessInfo = {
  level: "none",
  finance: false,
  platformAdmin: false,
  canManageTeam: false,
  doorOnly: false,
};

const myAccessSchema = z.object({
  organizationId: z.string().uuid().nullable().optional(),
  level: z.enum(["owner", "manager", "full", "door", "none"]),
  platformOwner: z.boolean(),
  canManageTeam: z.boolean(),
  finance: z.boolean(),
  doorOnly: z.boolean(),
  doorScope: z.enum(["all", "events"]).nullable().optional(),
});

const publicEventDetailsSchema = z
  .object({
    venue: z.string().catch(""),
    address: z.string().catch(""),
    city: z.string().catch(""),
    region: z.string().catch(""),
    country: z.string().catch(""),
    latitude: z.number().nullable().catch(null),
    longitude: z.number().nullable().catch(null),
    organizerName: z.string().catch(""),
    contactEmail: z.string().nullable().catch(null),
  })
  .nullable();
const publicContactSchema = z.object({ email: z.string().nullable().catch(null) });

const teamSchema = z.array(
  z.object({
    userId: z.string(),
    name: z.string(),
    orgRole: z.string(),
    isSelf: z.boolean(),
    level: z
      .string()
      .transform((level) =>
        level === "owner"
          ? "manager"
          : ["manager", "full", "door", "event_door"].includes(level)
            ? (level as "manager" | "full" | "door" | "event_door")
            : "none",
      ),
    doorEventIds: z.array(z.string()).optional().default([]),
    pending: z.boolean().optional().default(false),
  }),
);

const roleSchema = z.object({ category: z.string(), role: z.string().catch("") });
const wizardOptionsSchema = z.object({
  readiness: z
    .record(
      z.string(),
      z.array(z.object({ phase: z.string(), task: z.string(), templateKey: z.string() })),
    )
    .catch({}),
  team: z
    .array(
      z.object({
        userId: z.string(),
        name: z.string(),
        title: z
          .string()
          .nullable()
          .catch("")
          .transform((v) => v || ""),
        role: z.string(),
      }),
    )
    .catch([]),
  contacts: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        category: z.string(),
        role: z
          .string()
          .nullable()
          .transform((v) => v || ""),
        roles: z.array(roleSchema).catch([]),
        linkedUserId: z.string().nullable().catch(null),
        linkedRole: z.string().nullable().catch(null),
        sortOrder: z.number().catch(0),
      }),
    )
    .catch([]),
  venues: z.array(z.object({ id: z.string(), name: z.string(), city: z.string() })).catch([]),
});

const emptySnapshot = (): TicketingSnapshot => ({
  version: MIN_SCHEMA_VERSION,
  schemaVersion: MIN_SCHEMA_VERSION,
  access: NO_ACCESS,
  events: [],
  customers: [],
  tickets: [],
  orders: [],
  campaigns: [],
  automations: [],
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
});

/** The Covert OS event type ("Fourth Rope" is the old spelling). */
const eventTypeOf = (value: string | null): NonNullable<Event["eventType"]> => {
  const normalized = (value || "").toLowerCase();
  if (normalized.includes("concert") || normalized.includes("westside")) return "Concert";
  if (normalized.includes("pop")) return "Pop-up";
  if (normalized.includes("general") || normalized.includes("after")) return "General";
  return "4th Rope";
};

const CATEGORY_FOR_TYPE: Record<NonNullable<Event["eventType"]>, Event["category"]> = {
  "4th Rope": "4th Rope Wrestling",
  Concert: "Concert",
  "Pop-up": "Pop-Up",
  General: "General",
};
const eventCategory = (value: string | null): Event["category"] =>
  CATEGORY_FOR_TYPE[eventTypeOf(value)];

const toPayoutRecord = (row: {
  id: string;
  amount_minor: number;
  currency: string;
  method: "standard" | "instant";
  status: "pending" | "in_transit" | "paid" | "failed" | "canceled";
  arrival_date?: string | null;
  failure_message?: string | null;
  created_at: string;
}) => ({
  id: row.id,
  amount: row.amount_minor / 100,
  currency: row.currency,
  method: row.method,
  status: row.status,
  createdAt: row.created_at,
  ...(row.arrival_date ? { arrivalDate: row.arrival_date } : {}),
  ...(row.failure_message ? { failureMessage: row.failure_message } : {}),
});

const unavailable = (feature: string): never => {
  throw new Error(`${feature} is disabled in the first production phase.`);
};

/** Edge functions answer errors as JSON { error }; surface that text instead of "non-2xx status code". */
async function edgeError(error: unknown): Promise<Error> {
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === "function") {
    const payload = await context
      .clone()
      .json()
      .catch(() => null);
    if (payload && typeof payload.error === "string") return new Error(payload.error);
  }
  // Database errors and anything else keep their original shape and message.
  return error as Error;
}

export class SupabaseTicketingService implements TicketingService {
  readonly mode = "supabase" as const;
  private snapshot = emptySnapshot();
  private schemaVersion = MIN_SCHEMA_VERSION;

  static create(): TicketingService {
    requireSupabase();
    return new SupabaseTicketingService();
  }

  private async assertSchema() {
    const { data, error } = await requireSupabase().rpc("get_ticketing_schema_version");
    if (error) throw error;
    const version = schemaVersionSchema.parse(data);
    if (version < MIN_SCHEMA_VERSION) {
      throw new Error(
        `Incompatible ticketing schema. Expected at least ${MIN_SCHEMA_VERSION}, received ${version}.`,
      );
    }
    this.schemaVersion = version;
  }

  /** Stops a feature cleanly when the shared database hasn't been upgraded for it yet. */
  private requireSchema(min: number, feature: string) {
    if (this.schemaVersion < min) {
      throw new Error(
        `${feature} needs the latest database update. Apply the EventLink migrations first.`,
      );
    }
  }

  private async invoke<T>(
    fn: string,
    body: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const response = await requireSupabase().functions.invoke(fn, { body, headers: orgHeaders() });
    if (response.error) throw await edgeError(response.error);
    return schema.parse(response.data);
  }

  private async rpc<T>(
    fn: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const client = requireSupabase();
    const call = client.rpc.bind(client) as unknown as (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
    const { data, error } = await call(fn, args);
    if (error) throw new Error(error.message);
    return schema.parse(data);
  }

  async getLegalDocuments(): Promise<LegalDocumentVersion[]> {
    return this.rpc("ticketing_current_legal_documents", {}, legalDocumentsSchema);
  }

  async getLegalStatus(): Promise<LegalStatus | null> {
    const org = getCurrentOrgId();
    if (!org) return null;
    return this.rpc("ticketing_legal_status", { p_org: org }, legalStatusSchema).catch(() => null);
  }

  async acceptLegal(documents: OrganizationSignupInput["documents"]): Promise<LegalStatus> {
    const org = getCurrentOrgId();
    if (!org) throw new Error("Choose an organization first.");
    return this.rpc(
      "ticketing_accept_legal",
      { p_org: org, p_documents: documents, p_evidence: { source: "staff_prompt" } },
      legalStatusSchema,
    );
  }

  async createOrganization(input: OrganizationSignupInput) {
    const created = await this.rpc(
      "ticketing_create_organization",
      {
        p_name: input.name,
        p_slug: input.slug,
        p_logo_url: input.logoUrl || null,
        p_documents: input.documents,
      },
      createdOrganizationSchema,
    );
    setCurrentOrgId(created.id);
    return created;
  }

  private async queryAccess(): Promise<TicketingSnapshot["access"]> {
    if (this.schemaVersion >= ACCESS_SCHEMA_VERSION) {
      // The check always answers (level "none" included), so no answer means it failed: a network
      // blip or a sign-in still settling. Retry, and never report a failure as "no access".
      // Invitations are never accepted here: the person accepts or declines each one themselves.
      let mine = null;
      for (const wait of [0, 600, 1500]) {
        if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
        mine = await this.rpc(
          "ticketing_my_access",
          { p_org: getCurrentOrgId() },
          myAccessSchema,
        ).catch(() => null);
        if (mine) break;
      }
      if (!mine) {
        throw new AccessCheckError(
          "Couldn't check your EventLink access. Check your connection and try again.",
        );
      }
      // Work in the organization the database confirmed (a stale or foreign choice falls back).
      setCurrentOrgId(mine.organizationId ?? null);
      return {
        level: mine.level,
        finance: mine.finance,
        platformAdmin: mine.platformOwner,
        canManageTeam: mine.canManageTeam,
        doorOnly: mine.doorOnly,
        doorScope: mine.doorScope ?? null,
      };
    }
    // Databases before access levels: owners/admins manage everything, everyone else scans.
    if (this.schemaVersion < PAYMENTS_SCHEMA_VERSION) return { ...NO_ACCESS, level: "manager" };
    const [finance, platformAdmin] = await Promise.all([
      this.rpc("ticketing_finance_org", { p_org: getCurrentOrgId() }, z.string().nullable()).catch(
        () => null,
      ),
      this.rpc("ticketing_is_platform_admin", {}, z.boolean()).catch(() => false),
    ]);
    return {
      level: platformAdmin ? "owner" : "manager",
      finance: Boolean(finance),
      platformAdmin,
      canManageTeam: false,
      doorOnly: false,
    };
  }

  /** Paginated event-domain query. This intentionally does not load fans, commerce or door data. */
  async queryEvents(page = 0, pageSize = 50): Promise<Event[]> {
    const client = requireSupabase();
    const { data: sessionData } = await client.auth.getSession();
    // Staff pages see drafts; fan pages (a manager's preview included) see published and past events.
    const staffSurface = !isFanPath(window.location.pathname, window.location.search);
    let rows: unknown[];

    if (sessionData.session && staffSurface) {
      let catalogQuery = client.from("ticketing_event_catalog").select("*");
      const org = getCurrentOrgId();
      if (org) catalogQuery = catalogQuery.eq("organization_id", org);
      const response = await catalogQuery
        .order("event_date", { ascending: true })
        .range(page * pageSize, page * pageSize + pageSize - 1);
      if (response.error) throw await edgeError(response.error);
      rows = response.data || [];
    } else {
      const rpc = client.rpc.bind(client) as unknown as (
        fn: string,
        args: Record<string, unknown>,
      ) => Promise<{ data: unknown[] | null; error: { message: string } | null }>;
      const path = window.location.pathname;
      const orgSlug = storefrontSlug(path);
      // Lists only exist on a promoter's page; other fan pages start empty and load what they show.
      const [liveResponse, archiveResponse] = orgSlug
        ? await Promise.all([
            rpc("ticketing_public_catalog", { p_slug: null, p_org_slug: orgSlug }),
            rpc("ticketing_public_archive", { p_slug: null, p_org_slug: orgSlug }),
          ])
        : [
            { data: [], error: null },
            { data: [], error: null },
          ];
      if (liveResponse.error) throw await edgeError(liveResponse.error);
      if (archiveResponse.error) throw await edgeError(archiveResponse.error);
      // The public catalog only returns events on sale (published) and calls its text "description".
      const onSale = (row: unknown) => {
        const r = row as Record<string, unknown>;
        return {
          ...r,
          publication_status: r.publication_status ?? "published",
          public_description: r.public_description ?? r.description ?? "",
        };
      };
      const live = (liveResponse.data || []).map(onSale);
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
      // An event's own link (/events/<link>) opens it, even when it's hidden from its promoter's page.
      const key = eventLinkFromPath(path) || "";
      const listed = (row: unknown) => {
        const r = row as Record<string, unknown>;
        return r.event_id === key || r.public_slug === key;
      };
      if (key && !rows.some(listed)) {
        const [one, past] = await Promise.all([
          rpc("ticketing_public_catalog", { p_slug: key }),
          rpc("ticketing_public_archive", { p_slug: key }),
        ]);
        const extra = (one.data || []).length
          ? (one.data || []).map(onSale)
          : (past.data || []).map((row) => ({
              ...(row as Record<string, unknown>),
              public_description: (row as Record<string, unknown>).description ?? "",
              publication_status: "ended",
              products: [],
              sales_start_at: null,
              sales_end_at: null,
            }));
        rows = [...rows, ...extra];
      }
      // The wallet: every event the fan has tickets for, from any promoter.
      if (isWalletPath(path) && sessionData.session) {
        const mine = await rpc("ticketing_fan_events", {});
        if (mine.error) throw await edgeError(mine.error);
        const known = new Set(
          rows.map((row) => String((row as Record<string, unknown>).event_id || "")),
        );
        const today = new Date().toISOString().slice(0, 10);
        rows = [
          ...rows,
          ...(mine.data || [])
            .filter((row) => !known.has(String((row as Record<string, unknown>).event_id || "")))
            .map((row) => {
              const r = row as Record<string, unknown>;
              const date = String(r.event_date || "").slice(0, 10);
              return {
                ...r,
                public_description: r.description ?? "",
                publication_status: date && date < today ? "ended" : "published",
                products: [],
                sales_start_at: null,
                sales_end_at: null,
              };
            }),
        ];
      }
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

    const flags = new Map<string, { listed: boolean; settings: Record<string, unknown> }>();
    if (
      sessionData.session &&
      staffSurface &&
      ids.length &&
      this.schemaVersion >= EVENT_SCREEN_SCHEMA_VERSION
    ) {
      const response = await client
        .from("ticketing_events")
        .select("event_id,listed,settings")
        .in("event_id", ids);
      if (response.error) throw await edgeError(response.error);
      z.array(
        z.object({
          event_id: z.string(),
          listed: z.boolean().catch(true),
          settings: z.record(z.string(), z.unknown()).nullable().catch(null),
        }),
      )
        .parse(response.data || [])
        .forEach((row) =>
          flags.set(row.event_id, { listed: row.listed, settings: row.settings || {} }),
        );
    }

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
          // Every column: archived_at (migration 0086) is read when the database has it.
          .select("*")
          .in("event_id", ids),
        client
          .from("ticketing_reserved_units")
          .select("product_id,label,party_size,status")
          .in("event_id", ids),
      ]);
      if (summaryResponse.error) throw await edgeError(summaryResponse.error);
      if (productResponse.error) throw await edgeError(productResponse.error);
      if (poolResponse.error) throw await edgeError(poolResponse.error);
      if (policyResponse.error) throw await edgeError(policyResponse.error);
      if (releaseResponse.error) throw await edgeError(releaseResponse.error);
      if (promoResponse.error) throw await edgeError(promoResponse.error);
      if (unitResponse.error) throw await edgeError(unitResponse.error);
      z.array(eventSummaryRowSchema)
        .parse(summaryResponse.data || [])
        .forEach((row) => summaries.set(row.event_id, row));
      z.array(poolRowSchema)
        .parse(poolResponse.data || [])
        .forEach((row) => pools.set(row.id, row));
      z.array(productRowSchema)
        .parse(productResponse.data || [])
        .forEach((row) => {
          // A ticket removed in setup but kept for its orders is retired: never listed again.
          if (row.status === "retired") return;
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
          archived_at: z.string().nullable().optional(),
        }),
      )
        .parse(promoResponse.data || [])
        .forEach((row) => {
          // A code removed in setup but used by orders is archived: kept, never listed again.
          if (row.archived_at) return;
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
          // "blocked" tables were removed in setup (kept only because a hold or order points at them).
          if (!row.product_id || row.status === "blocked") return;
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
                description:
                  typeof link.ticketing_entitlements.metadata?.description === "string"
                    ? link.ticketing_entitlements.metadata.description
                    : "",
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
            // The public page shows the type (RSVPs are free), the description and the perks.
            kind: typeof product.kind === "string" ? product.kind : undefined,
            description: typeof product.description === "string" ? product.description : "",
            entitlements: Array.isArray(product.entitlements)
              ? product.entitlements.map((perk) => ({
                  code: String(perk?.code ?? ""),
                  name: String(perk?.name ?? ""),
                  kind: perk?.kind ?? "other",
                  quantity: Number(perk?.quantity ?? 1),
                  description: typeof perk?.description === "string" ? perk.description : "",
                }))
              : [],
          }));
      const flag = flags.get(row.event_id);
      const capacityLimit = Number(flag?.settings.capacityLimit);
      const passwordCode = flag?.settings.passwordCode;
      return {
        id: row.event_id,
        name: row.name || "Untitled event",
        category: eventCategory(row.event_type),
        eventType: eventTypeOf(row.event_type),
        organizationId: row.organization_id,
        listed: flag ? flag.listed : true,
        screenSettings: {
          ...(Number.isInteger(capacityLimit) && capacityLimit > 0 ? { capacityLimit } : {}),
          ...(typeof passwordCode === "string" && passwordCode ? { passwordCode } : {}),
        },
        date: row.event_date || "",
        time: row.show_time || row.doors_time || "",
        doorsTime: row.doors_time || undefined,
        showTime: row.show_time || undefined,
        timezone: row.timezone || undefined,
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
        // Covert OS changed the date, time or venue of a published event: sales paused for review.
        pausedForReview: row.publication_status === "paused" || row.change_review_required === true,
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
    // Databases before migration 0085 don't have the counts yet: the event screen shows "—".
    if (sessionData.session && staffSurface && mapped.length) {
      const visits = await this.rpc(
        "ticketing_event_page_visit_counts",
        { p_events: mapped.map((event) => event.id) },
        z.array(z.object({ event_id: z.string(), visits: z.coerce.number() })),
      ).catch(() => null);
      if (visits) {
        const byEvent = new Map(visits.map((row) => [row.event_id, row.visits]));
        for (const event of mapped) event.pageVisits = byEvent.get(event.id) ?? 0;
      }
    }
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
    const client = requireSupabase();
    // On fan pages everyone sees only their own orders, even staff who can read the team's.
    const ownerId = isFanSurface(window.location.pathname)
      ? ((await client.auth.getSession()).data.session?.user.id ?? null)
      : null;
    if (isFanSurface(window.location.pathname) && !ownerId) return { orders: [], tickets: [] };
    let query = client
      .from("ticketing_orders")
      .select(
        `
      *,
      ticketing_order_items(id,product_id,product_snapshot,quantity,unit_price_minor,line_total_minor),
      ticketing_tickets(id,order_item_id,event_id,status,admission_number,attendee_name,issued_at)
    `,
      )
      .order("created_at", { ascending: false })
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (ownerId) query = query.eq("auth_user_id", ownerId);
    else if (getCurrentOrgId()) query = query.eq("organization_id", getCurrentOrgId());
    const response = await query;
    if (response.error) throw await edgeError(response.error);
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
      refunded_minor: z.coerce.number().optional().default(0),
      fee_refunded_minor: z.coerce.number().optional().default(0),
      purchaser_snapshot: z.record(z.string(), z.unknown()),
      fan_id: z.string().nullable().optional(),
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
      if (scans.error) throw await edgeError(scans.error);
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
      const snap = purchaserSnapshotSchema
        .catch({ name: "Guest", email: "", phone: "" })
        .parse(row.purchaser_snapshot);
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
      const knownPayment = ["paid", "free", "refunded", "failed", "partially_refunded", "disputed"];
      const paymentStatus: Order["paymentStatus"] = knownPayment.includes(row.payment_status)
        ? (row.payment_status as Order["paymentStatus"])
        : "pending";
      const status: Order["status"] =
        row.status === "refunded"
          ? "refunded"
          : row.status === "cancelled"
            ? "cancelled"
            : row.status === "partially_refunded"
              ? "partially_refunded"
              : "confirmed";
      const channel: Order["channel"] =
        row.channel === "comp" ? "comp" : row.channel === "door" ? "door" : "online";
      return {
        id: row.id,
        eventId: row.event_id,
        eventName: event?.name || "Event",
        customerId: row.fan_id || "",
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
        refundedAmount: row.refunded_minor / 100,
        feeRefunded: row.fee_refunded_minor / 100,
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
    let devicesQuery = requireSupabase()
      .from("ticketing_scanner_devices")
      .select("id,user_id,name,status,last_seen_at,revoked_at,created_at");
    const org = getCurrentOrgId();
    if (org) devicesQuery = devicesQuery.eq("organization_id", org);
    const response = await devicesQuery.order("created_at", { ascending: false });
    if (response.error) throw await edgeError(response.error);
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
    let assignmentsQuery = requireSupabase()
      .from("ticketing_event_assignments")
      .select("event_id,user_id,valid_from,valid_until")
      .eq("assignment_role", "scanner");
    const org = getCurrentOrgId();
    if (org) assignmentsQuery = assignmentsQuery.eq("organization_id", org);
    const response = await assignmentsQuery;
    if (response.error) throw await edgeError(response.error);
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
      p_org: getCurrentOrgId(),
      p_search: search,
      p_limit: 100,
      p_offset: page * 100,
    });
    if (response.error) throw await edgeError(response.error);
    return z
      .array(crmRowSchema)
      .parse(response.data || [])
      .map((row) => ({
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
    let campaignsQuery = requireSupabase().from("ticketing_campaigns").select("*");
    const org = getCurrentOrgId();
    if (org) campaignsQuery = campaignsQuery.eq("organization_id", org);
    const response = await campaignsQuery.order("created_at", { ascending: false }).limit(100);
    if (response.error) throw await edgeError(response.error);
    return z
      .array(campaignRowSchema)
      .parse(response.data || [])
      .map((row) => ({
        id: row.id,
        name: row.name,
        channel: row.channel,
        segment: String(
          row.audience_definition["label"] ||
            row.audience_definition["kind"] ||
            "All consented fans",
        ),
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
        emailSentCount: row.email_sent_count,
        confirmedCount: row.confirmed_count,
        openCount: row.open_count,
        clickCount: row.click_count,
        version: row.version,
        lastError: row.last_error || undefined,
      }));
  }

  async queryAutomations(): Promise<AutomationRule[]> {
    let rulesQuery = requireSupabase().from("ticketing_automation_rules").select("*");
    const org = getCurrentOrgId();
    if (org) rulesQuery = rulesQuery.eq("organization_id", org);
    const response = await rulesQuery.order("created_at", { ascending: false }).limit(100);
    if (response.error) throw await edgeError(response.error);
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
    return z
      .array(automationRowSchema)
      .parse(response.data || [])
      .map((row) => ({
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
        sentCount: row.sent_count ?? 0,
        template: row.template,
        subject: row.subject || undefined,
        eventId: row.event_id || undefined,
        conditions: row.conditions,
        version: row.version,
        ...(row.system_key ? { systemKey: row.system_key } : {}),
      }));
  }

  async queryRefunds(): Promise<RefundRecord[]> {
    const history = this.schemaVersion >= PAYMENTS_SCHEMA_VERSION;
    const response = await requireSupabase().rpc(
      history ? "ticketing_query_refund_history" : "ticketing_query_refunds",
      { p_event: null, p_limit: 200, p_offset: 0, p_org: getCurrentOrgId() },
    );
    if (response.error) throw await edgeError(response.error);
    return z
      .array(refundRowSchema)
      .parse(response.data || [])
      .map((row) => ({
        id: row.refund_id,
        orderId: row.order_id,
        eventId: row.event_id,
        amount: row.amount_minor / 100,
        reason: row.reason,
        status: row.status,
        providerReference: row.provider_reference || undefined,
        purchaserName: String(
          row.purchaser_snapshot["name"] || row.purchaser_snapshot["email"] || "Guest",
        ),
        orderTotal: row.order_total_minor / 100,
        orderRefunded: row.order_refunded_minor / 100,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        ...(row.fee_refund_minor != null ? { feeRefund: row.fee_refund_minor / 100 } : {}),
        ...(row.ticket_count != null ? { ticketCount: row.ticket_count } : {}),
        ...(row.failure_message ? { failureMessage: row.failure_message } : {}),
        ...(row.requested_by_name ? { requestedBy: row.requested_by_name } : {}),
      }));
  }

  async bootstrap(): Promise<TicketingSnapshot> {
    // Independent first steps run together instead of one after another (the version check still
    // blocks everything below, which may depend on it).
    const [, events, { data: sessionData }] = await Promise.all([
      this.assertSchema(),
      this.queryEvents(),
      requireSupabase().auth.getSession(),
    ]);
    // Fan pages (the store, event pages, My tickets, passes) skip staff data.
    const staffSurface = !isFanSurface(window.location.pathname);
    const commerceSurface =
      Boolean(sessionData.session) && !window.location.pathname.startsWith("/scan");
    const [
      commerce,
      scannerDevices,
      scannerAssignments,
      operationalStatus,
      cancellationRequests,
      customers,
      campaigns,
      automations,
      refunds,
      access,
    ] = await Promise.all([
      commerceSurface ? this.queryOrders(events) : Promise.resolve({ orders: [], tickets: [] }),
      sessionData.session && staffSurface ? this.queryScannerDevices() : Promise.resolve([]),
      sessionData.session && staffSurface ? this.queryScannerAssignments() : Promise.resolve([]),
      sessionData.session && staffSurface ? this.queryOperationalStatus() : Promise.resolve([]),
      sessionData.session && staffSurface ? this.queryCancellationRequests() : Promise.resolve([]),
      sessionData.session && staffSurface
        ? this.queryCustomers().catch(() => [])
        : Promise.resolve([]),
      sessionData.session && staffSurface
        ? this.queryCampaigns().catch(() => [])
        : Promise.resolve([]),
      sessionData.session && staffSurface
        ? this.queryAutomations().catch(() => [])
        : Promise.resolve([]),
      sessionData.session && staffSurface
        ? this.queryRefunds().catch(() => [])
        : Promise.resolve([]),
      // Fan pages check too, so a signed-in manager or door crew member can be sent to their
      // screens; a failed check there just means the fan store, never an error.
      !sessionData.session
        ? Promise.resolve(NO_ACCESS)
        : staffSurface
          ? this.queryAccess()
          : this.queryAccess().catch(() => NO_ACCESS),
    ]);
    // Build customer event attendance history from orders: one pass to group orders by email, so
    // thousands of fans and orders don't mean millions of comparisons at startup.
    const ordersByEmail = new Map<string, typeof commerce.orders>();
    for (const order of commerce.orders) {
      if (!order.customerEmail) continue;
      const list = ordersByEmail.get(order.customerEmail);
      if (list) list.push(order);
      else ordersByEmail.set(order.customerEmail, [order]);
    }
    const enrichedCustomers = customers.map((customer) => {
      const customerOrders = ordersByEmail.get(customer.email) ?? [];
      const history = customerOrders.map((o) => ({
        eventId: o.eventId,
        eventName: o.eventName,
        date: o.createdAt,
        tickets: o.lineItems.reduce((s, li) => s + li.quantity, 0),
        amount: o.total,
      }));
      return { ...customer, history };
    });
    const legalStatus =
      sessionData.session && staffSurface && access.canManageTeam
        ? await this.getLegalStatus()
        : null;

    // Synthesize notifications from live data
    const readIds = new Set<string>(
      (() => {
        try {
          return JSON.parse(localStorage.getItem("covert-notif-read") || "[]");
        } catch {
          return [];
        }
      })(),
    );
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
          isRead: readIds.has(`order-${o.id}`),
        })),
      ...cancellationRequests
        .filter((r) => r.status === "requested")
        .map((r) => ({
          id: `refund-${r.id}`,
          type: "alert" as const,
          title: "Refund request",
          message: r.reason || "No reason given",
          timestamp: r.createdAt,
          isRead: readIds.has(`refund-${r.id}`),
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
            isRead: readIds.has(`inv-${e.id}`),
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
      access,
      ...(legalStatus ? { legalStatus } : {}),
      schemaVersion: this.schemaVersion,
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
    if (response.error) throw await edgeError(response.error);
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
    if (response.error) throw await edgeError(response.error);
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
    if (response.error) throw await edgeError(response.error);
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
    const response = await requireSupabase().rpc("ticketing_operational_status", {
      p_event: null,
      p_org: getCurrentOrgId(),
    });
    if (response.error) throw await edgeError(response.error);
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
    let requestsQuery = requireSupabase()
      .from("ticketing_order_requests")
      .select("id,order_id,event_id,reason,status,created_at");
    const org = getCurrentOrgId();
    if (org) requestsQuery = requestsQuery.eq("organization_id", org);
    const response = await requestsQuery.order("created_at", { ascending: false }).limit(100);
    if (response.error) throw await edgeError(response.error);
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

  async resetDemo() {
    return unavailable("Demo reset");
  }
  async createEvent(_event: Event) {
    return unavailable("Event creation; use the New event wizard");
  }

  async getEventWizardOptions(): Promise<EventWizardOptions> {
    this.requireSchema(EVENT_CREATE_SCHEMA_VERSION, "New event");
    return this.rpc(
      "ticketing_event_wizard_options",
      { p_org: getCurrentOrgId() },
      wizardOptionsSchema,
    ) as Promise<EventWizardOptions>;
  }

  /** The database builds and saves the Covert OS event, then ticketing gets its draft. */
  async createCanonicalEvent(draft: NewEventDraft) {
    this.requireSchema(EVENT_CREATE_SCHEMA_VERSION, "New event");
    const created = await this.rpc(
      "ticketing_create_event",
      { p_draft: draft, p_org: getCurrentOrgId() },
      z.object({ eventId: z.string(), codename: z.string().optional() }),
    );
    const snapshot = await this.refreshEventData().catch(() => this.snapshot);
    return { eventId: created.eventId, snapshot };
  }

  async updateEvent(input: Event): Promise<TicketingSnapshot> {
    const event = normalizeSetup(input);
    // Checked here first so problems come back in plain words, then saved straight through the
    // database function (it checks permission, version and every rule again).
    const problems = setupProblems(event);
    if (problems.length) throw new Error(problems.join(" "));
    const client = requireSupabase();
    const call = client.rpc.bind(client) as unknown as (
      name: string,
      params: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
    const { error } = await call("ticketing_save_event_setup", {
      p_event: event.id,
      p_expected_version: event.ticketingVersion ?? 0,
      p_config: {
        publicSlug: slugify(event.publicSlug || ""),
        artworkUrl: event.image || "",
        description: event.description || "",
        salesStartAt: event.salesStartAt,
        salesEndAt: event.salesEndAt,
        // Read by databases from migration 0103 on; older ones ignore them.
        listed: event.listed !== false,
        settings: event.screenSettings || {},
      },
      p_policy: event.ticketingPolicy,
      p_products: event.tiers.map((tier) => ({
        id: tier.id,
        name: tier.name.trim(),
        price: tier.price,
        quantity: tier.quantity,
        inventoryPoolId: tier.inventoryPoolId,
        kind: tier.kind || "admission",
        visibility: tier.visibility || "public",
        zone: tier.zone || "",
        description: tier.description || "",
        accessibility: tier.accessibility || false,
        admissionCount: tier.admissionCount ?? 1,
        purchaseLimit: tier.purchaseLimit || 8,
        releaseName: tier.releaseName?.trim() || tier.name.trim(),
        releaseSequence: tier.releaseSequence,
        saleStartAt: tier.releaseStartAt,
        saleEndAt: tier.releaseEndAt,
        releaseLimit: tier.releaseLimit,
        entitlements: (tier.entitlements || []).map((perk) => ({
          code: perk.code,
          name: perk.name.trim(),
          kind: perk.kind,
          quantity: perk.quantity,
          metadata: perk.description?.trim() ? { description: perk.description.trim() } : {},
        })),
        reservedUnits: tier.reservedUnits || [],
      })),
      p_codes: event.promoCodes || [],
      p_publish: event.status === "Live",
    });
    if (error) {
      // A newer copy exists: load it so the screen shows what's really saved.
      if (/setup changed/i.test(error.message)) {
        this.snapshot = { ...this.snapshot, events: await this.queryEvents() };
      }
      throw new Error(friendlySaveError(error.message));
    }
    this.snapshot = { ...this.snapshot, events: await this.queryEvents() };
    return this.snapshot;
  }

  async saveEventScreen({ event, isNew, basicsChanged, readinessAutofill }: EventScreenSave) {
    this.requireSchema(EVENT_SCREEN_SCHEMA_VERSION, "Event screen");
    // Checked first, so nothing is created when the tickets couldn't be saved anyway.
    const problems = setupProblems(normalizeSetup(event));
    if (problems.length) throw new Error(problems.join(" "));
    const basics = {
      name: event.name,
      type: event.eventType || "General",
      date: event.date,
      venue: event.venue,
      city: event.city,
      timezone: resolveTimezone(event.city),
      doors: event.doorsTime || "",
    };
    let eventId = event.id;
    if (isNew) {
      const created = await this.createCanonicalEvent(
        draftForCreate({
          ...EMPTY_EVENT_DRAFT,
          ...basics,
          type: basics.type,
          brief: basics.doors ? { doors: basics.doors } : {},
          ...(readinessAutofill ? {} : { readinessKeys: [] }),
        }),
      );
      eventId = created.eventId;
    } else if (basicsChanged) {
      await this.rpc(
        "ticketing_update_event_basics",
        { p_event: eventId, p_basics: basics },
        z.unknown(),
      );
      this.snapshot = { ...this.snapshot, events: await this.queryEvents() };
    }
    // A date, time or venue change bumps the ticketing version: save on top of the current one.
    const current = this.snapshot.events.find((candidate) => candidate.id === eventId);
    try {
      await this.updateEvent({
        ...event,
        id: eventId,
        ticketingVersion: current?.ticketingVersion ?? 0,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The tickets weren't saved.";
      if (isNew)
        throw new EventCreatedError(
          eventId,
          `The event was created, but its tickets weren't saved: ${message}`,
        );
      throw error;
    }
    return { eventId, snapshot: this.snapshot };
  }

  async uploadEventFlyer(image: Blob, eventId: string | null) {
    this.requireSchema(EVENT_SCREEN_SCHEMA_VERSION, "Flyer upload");
    const organizationId =
      this.snapshot.events.find((candidate) => candidate.id === eventId)?.organizationId ||
      this.snapshot.events.find((candidate) => candidate.organizationId)?.organizationId ||
      getCurrentOrgId() ||
      (await this.rpc("ticketing_finance_org", {}, z.string().nullable()).catch(() => null));
    if (!organizationId)
      throw new Error("Couldn't tell which team this flyer belongs to. Try again.");
    const extension =
      image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
    const path = `${organizationId}/${eventId || "new"}/${crypto.randomUUID()}.${extension}`;
    const storage = requireSupabase().storage.from("event-flyers");
    const { error } = await storage.upload(path, image, {
      contentType: image.type || "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });
    if (error)
      throw new Error(
        /row-level security|not authorized|unauthorized/i.test(error.message)
          ? "You don't have permission to add flyers for this team."
          : `The flyer couldn't be uploaded: ${error.message}`,
      );
    return storage.getPublicUrl(path).data.publicUrl;
  }

  async recordPageVisit(eventId: string): Promise<void> {
    // Arrived through a tracking link: the visit is credited to it.
    const ref = trackingRefFor(
      this.snapshot.events.find((event) => event.id === eventId) || { id: eventId },
    );
    if (ref && this.schemaVersion >= LINKS_SCHEMA_VERSION) {
      await this.rpc(
        "ticketing_record_link_visit",
        { p_event: eventId, p_visitor: pageVisitorId(), p_ref: ref },
        z.unknown(),
      ).catch(() => undefined);
      return;
    }
    await this.rpc(
      "ticketing_record_page_visit",
      { p_event: eventId, p_visitor: pageVisitorId() },
      z.unknown(),
    ).catch(() => undefined);
  }

  async unlockEvent(eventId: string, accessCode: string): Promise<TicketingSnapshot> {
    const event = this.snapshot.events.find((candidate) => candidate.id === eventId);
    if (!event?.publicSlug) throw new Error("This event does not have a public ticket link.");
    const response = await requireSupabase().functions.invoke("ticketing-checkout", {
      body: { action: "unlock", publicSlug: event.publicSlug, accessCode: accessCode.trim() },
    });
    if (response.error) throw await edgeError(response.error);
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
    if (tier.price > 0) {
      if (this.schemaVersion < PAYMENTS_SCHEMA_VERSION)
        throw new Error("Paid checkout is not available for this event yet.");
      return this.startPaidCheckout(input, event, tier);
    }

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
        ...(trackingRefFor(event) ? { trackingRef: trackingRefFor(event) } : {}),
      },
    });
    if (reserve.error) throw await edgeError(reserve.error);
    const hold = reserveResultSchema.parse(reserve.data);
    return this.finishFreeOrder(input, event, tier, hold, mutationId);
  }

  /** A $0 hold (free tickets, or fully discounted): the server issues the order only if its total is $0. */
  private async finishFreeOrder(
    input: CheckoutInput,
    event: Event,
    tier: Event["tiers"][number],
    hold: z.infer<typeof reserveResultSchema>,
    mutationId: string,
  ): Promise<CheckoutResult> {
    const client = requireSupabase();
    const finalize = await client.functions.invoke("ticketing-checkout", {
      body: {
        action: "finalize-free",
        holdId: hold.holdId,
        customer: { ...input.customerInfo, marketingConsent: input.marketingConsent },
        buyerTermsVersion: input.buyerTermsVersion,
        idempotencyKey: `order-${mutationId}`,
      },
    });
    if (finalize.error) throw await edgeError(finalize.error);
    const confirmed = freeOrderResultSchema.parse(finalize.data);
    const retrieval = await client.functions.invoke("ticketing-retrieve", {
      body: { token: confirmed.retrievalToken },
    });
    if (retrieval.error) throw await edgeError(retrieval.error);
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
        e.id === input.eventId ? { ...e, ticketsSold: e.ticketsSold + input.quantity } : e,
      ),
      orders: [order, ...this.snapshot.orders],
      tickets: [...tickets, ...this.snapshot.tickets],
    };
    return { snapshot: this.snapshot, tickets, order };
  }

  /** Reserve, then hand the buyer to Stripe Checkout. The order is created by the verified webhook. */
  private async startPaidCheckout(
    input: CheckoutInput,
    event: Event,
    tier: Event["tiers"][number],
  ): Promise<CheckoutResult> {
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
        ...(trackingRefFor(event) ? { trackingRef: trackingRefFor(event) } : {}),
      },
    });
    if (reserve.error) throw await edgeError(reserve.error);
    const hold = reserveResultSchema.parse(reserve.data);
    // A promo code can bring a paid ticket to $0: no payment step, the free path issues it.
    if (hold.totalMinor <= 0) return this.finishFreeOrder(input, event, tier, hold, mutationId);
    const orderKey = `order-${mutationId}`;
    const session = await this.invoke(
      "ticketing-checkout",
      {
        action: "create-provider-checkout",
        holdId: hold.holdId,
        customer: { ...input.customerInfo, marketingConsent: input.marketingConsent },
        buyerTermsVersion: input.buyerTermsVersion,
        idempotencyKey: orderKey,
        returnUrl: `${window.location.origin}/tickets`,
        cancelUrl: `${window.location.origin}/events/${encodeURIComponent(event.id)}`,
      },
      providerCheckoutSchema,
    );
    try {
      // The return page proves it started this checkout with the key, so keep it for this tab only.
      sessionStorage.setItem(`covert-checkout:${session.sessionId}`, orderKey);
    } catch {
      // Without storage the buyer still gets their tickets by email.
    }
    return {
      snapshot: this.snapshot,
      tickets: [],
      order: undefined as unknown as Order,
      redirectUrl: session.redirectUrl,
    };
  }

  async confirmPaidCheckout(sessionId: string) {
    let key: string | null = null;
    try {
      key = sessionStorage.getItem(`covert-checkout:${sessionId}`);
    } catch {
      key = null;
    }
    if (!key) throw new Error("Payment received. Your tickets are on the way by email.");
    const status = await this.invoke(
      "ticketing-checkout",
      { action: "checkout-status", sessionId, idempotencyKey: key },
      paidCheckoutStatusSchema,
    );
    if (status.status === "confirmed" && status.retrievalToken) {
      const snapshot = await this.claimOrder(status.retrievalToken);
      try {
        sessionStorage.removeItem(`covert-checkout:${sessionId}`);
      } catch {
        // ignore
      }
      return { status: "confirmed" as const, snapshot };
    }
    return {
      status: status.status === "expired" ? ("expired" as const) : ("pending" as const),
      snapshot: this.snapshot,
    };
  }

  async getFeeConfig(eventId: string) {
    if (this.schemaVersion < PAYMENTS_SCHEMA_VERSION)
      return { bps: 0, fixed: 0, paidCheckout: false };
    const data = await this.rpc(
      "ticketing_public_fee_config",
      { p_event: eventId },
      z
        .object({
          bps: z.coerce.number(),
          fixedMinor: z.coerce.number(),
          capMinor: z.coerce.number().nullable(),
          paidCheckout: z.boolean(),
        })
        .nullable(),
    );
    if (!data) return { bps: 0, fixed: 0, paidCheckout: false };
    return {
      bps: data.bps,
      fixed: data.fixedMinor / 100,
      ...(data.capMinor != null ? { cap: data.capMinor / 100 } : {}),
      paidCheckout: data.paidCheckout,
    };
  }

  async previewAudience(
    definition: AudienceDefinition,
    channel: "sms" | "email" | "both",
  ): Promise<AudiencePreview> {
    if (this.schemaVersion < MESSAGING_SCHEMA_VERSION) {
      // Older databases ignore the audience and send to every subscriber; say so honestly.
      const reachable = this.snapshot.customers.filter((c) =>
        channel === "sms"
          ? c.smsOptIn
          : channel === "email"
            ? c.emailOptIn
            : c.smsOptIn || c.emailOptIn,
      ).length;
      return {
        email: reachable,
        sms: reachable,
        unique: reachable,
        matched: this.snapshot.customers.length,
      };
    }
    return this.rpc(
      "ticketing_preview_audience",
      { p_definition: definition, p_channel: channel, p_org: getCurrentOrgId() },
      z.object({
        email: z.coerce.number(),
        sms: z.coerce.number(),
        unique: z.coerce.number(),
        matched: z.coerce.number(),
      }),
    );
  }

  async refundOrder(input: RefundOrderInput) {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Refunds");
    const result = await this.invoke(
      "ticketing-refund",
      {
        action: "refund",
        orderId: input.orderId,
        ...(input.amount != null ? { amountMinor: Math.round(input.amount * 100) } : {}),
        ticketIds: input.ticketIds || [],
        reason: input.reason.trim(),
        requestId: input.requestId,
        idempotencyKey: `refund-${crypto.randomUUID()}`,
      },
      refundResultSchema,
    );
    await this.reloadCommerce();
    return { snapshot: this.snapshot, refundId: result.refundId, status: result.status };
  }

  private async reloadCommerce() {
    const [commerce, refunds, cancellationRequests] = await Promise.all([
      this.queryOrders(this.snapshot.events),
      this.queryRefunds(),
      this.queryCancellationRequests(),
    ]);
    this.snapshot = { ...this.snapshot, ...commerce, refunds, cancellationRequests };
  }

  private toFinanceOverview(data: z.infer<typeof financeOverviewSchema>): FinanceOverview {
    return {
      stripeMode: data.stripeMode,
      configured: data.configured,
      account: {
        status: data.account.status,
        stripeAccount: data.account.stripeAccount || undefined,
        chargesEnabled: data.account.chargesEnabled,
        payoutsEnabled: data.account.payoutsEnabled,
        detailsSubmitted: data.account.detailsSubmitted,
        requirementsDue: data.account.requirementsDue,
        disabledReason: data.account.disabledReason || undefined,
        bankName: data.account.bankName || undefined,
        bankLast4: data.account.bankLast4 || undefined,
        instantEligible: data.account.instantEligible,
        currency: data.account.currency,
      },
      balance: {
        available: data.balance.availableMinor / 100,
        pending: data.balance.pendingMinor / 100,
        instantAvailable: data.balance.instantAvailableMinor / 100,
        currency: data.balance.currency,
      },
      payouts: data.payouts.map(toPayoutRecord),
      fee: {
        bps: data.fee.bps,
        fixed: data.fee.fixedMinor / 100,
        ...(data.fee.capMinor != null ? { cap: data.fee.capMinor / 100 } : {}),
        shareBps: data.fee.shareBps,
        stripeBps: data.fee.stripeBps,
        stripeFixedMinor: data.fee.stripeFixedMinor,
        instantBps: data.fee.instantBps,
        instantMinMinor: data.fee.instantMinMinor,
        instantPassThrough: data.fee.instantPassThrough,
      },
      payoutsInEventLink: data.payoutsInEventLink,
    };
  }

  async getFinanceOverview(): Promise<FinanceOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Finances");
    return this.toFinanceOverview(
      await this.invoke("ticketing-finance", { action: "overview" }, financeOverviewSchema),
    );
  }

  async getFinanceSummary(range: FinanceRange): Promise<FinanceSummary> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Finances");
    const data = await this.rpc(
      "ticketing_finance_summary",
      {
        p_from: range.from || null,
        p_to: range.to || null,
        p_event: range.eventId || null,
        p_org: getCurrentOrgId(),
      },
      financeSummarySchema,
    );
    const names = new Map(this.snapshot.events.map((e) => [e.id, e.name]));
    return {
      gross: data.grossMinor,
      fees: data.feesMinor,
      refunds: data.refundsMinor,
      net: data.netMinor,
      card: data.cardMinor,
      cash: data.cashMinor,
      orders: data.orders,
      disputed: data.disputed,
      eventLinkFees: data.eventLinkFeesMinor,
      stripeFees: data.stripeFeesMinor,
      recentOrders: data.recentOrders.map((o) => ({
        orderId: o.orderId,
        eventId: o.eventId,
        at: o.at,
        buyer: o.buyer,
        total: o.totalMinor,
        serviceFee: o.serviceFeeMinor,
        eventLinkFee: o.eventLinkFeeMinor,
        stripeFee: o.stripeFeeMinor,
        stripeFeeEstimated: o.stripeFeeEstimated,
        youReceive: o.youReceiveMinor,
        refunded: o.refundedMinor,
      })),
      daily: data.daily.map((d) => ({ date: d.day, gross: d.grossMinor, refunds: d.refundsMinor })),
      events: data.events.map((e) => ({
        eventId: e.eventId,
        name: names.get(e.eventId) || e.eventId,
        gross: e.grossMinor,
        refunds: e.refundsMinor,
        orders: e.orders,
      })),
    };
  }

  async startPayoutOnboarding(): Promise<string> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Payouts");
    const data = await this.invoke(
      "ticketing-finance",
      { action: "onboard", returnUrl: `${window.location.origin}/app/finances` },
      z.object({ url: z.string().url() }),
    );
    return data.url;
  }

  async openPayoutDashboard(): Promise<string> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Payouts");
    const data = await this.invoke(
      "ticketing-finance",
      { action: "manage" },
      z.object({ url: z.string().url() }),
    );
    return data.url;
  }

  async requestPayout(input: {
    amount: number;
    method: "standard" | "instant";
  }): Promise<FinanceOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Payouts");
    return this.toFinanceOverview(
      await this.invoke(
        "ticketing-finance",
        {
          action: "payout",
          amountMinor: Math.round(input.amount * 100),
          method: input.method,
          idempotencyKey: `payout-${crypto.randomUUID()}`,
        },
        financeOverviewSchema,
      ),
    );
  }

  private toPlatformOverview(data: z.infer<typeof platformOverviewSchema>): PlatformOverview {
    const s = data.overview.settings;
    return {
      settings: {
        bps: s.service_fee_bps,
        fixed: s.service_fee_fixed_minor / 100,
        ...(s.service_fee_cap_minor != null ? { cap: s.service_fee_cap_minor / 100 } : {}),
        currency: s.currency,
        stripeMode: s.stripe_mode,
        version: s.version,
        shareBps: s.platform_fee_share_bps,
        stripeBps: s.stripe_fee_estimate_bps,
        stripeFixed: s.stripe_fee_estimate_fixed_minor / 100,
        instantBps: s.instant_payout_fee_bps,
        instantMin: s.instant_payout_fee_min_minor / 100,
        instantPassThrough: s.instant_payout_pass_through,
        smsIncluded: s.sms_included_segments,
        smsOverageCents: s.sms_overage_price_centicents / 100,
        postalAddress: s.postal_address,
      },
      configured: data.configured,
      balance: {
        available: data.balance.availableMinor / 100,
        pending: data.balance.pendingMinor / 100,
        instantAvailable: data.balance.instantAvailableMinor / 100,
        currency: data.balance.currency,
      },
      fees: {
        fees: data.fees.feesMinor,
        feesRefunded: data.fees.feesRefundedMinor,
        netFees: data.fees.netFeesMinor,
        byOrganization: data.fees.byOrganization.map((o) => ({
          organizationId: o.organizationId,
          name: o.name,
          fees: o.feesMinor,
          orders: o.orders,
        })),
        byEvent: data.fees.byEvent.map((e) => ({
          eventId: e.eventId,
          name: e.name || e.eventId,
          fees: e.feesMinor,
          orders: e.orders,
        })),
      },
      organizations: data.overview.organizations.map((o) => ({
        organizationId: o.organizationId,
        name: o.name,
        status: !o.stripeAccount
          ? "not_connected"
          : o.chargesEnabled && o.payoutsEnabled
            ? "ready"
            : o.requirementsDue.length
              ? "restricted"
              : "onboarding",
        ...(o.feeOverrideBps != null ? { feeOverrideBps: o.feeOverrideBps } : {}),
        ...(o.smsCapOverride != null ? { smsCapOverride: o.smsCapOverride } : {}),
        smsUsedThisMonth: o.smsUsedThisMonth,
        smsPausedThisMonth: o.smsPausedThisMonth,
        smsOwnAccount: o.smsOwnAccount,
        smsCredits: o.smsCredits,
      })),
      webhookFailures: data.overview.webhookFailures,
      payouts: data.overview.payouts.map(toPayoutRecord),
      disputes: data.disputes.map((row) => ({
        organizationId: row.organizationId,
        name: row.name,
        paidOrders: row.paidOrders,
        disputes: row.disputes,
        open: row.open,
        won: row.won,
        lost: row.lost,
        disputedAmount: row.disputedAmountMinor / 100,
        disputeRate: row.disputeRate,
        ...(row.lastDisputeAt ? { lastDisputeAt: row.lastDisputeAt } : {}),
      })),
    };
  }

  async getPlatformOverview(range: FinanceRange): Promise<PlatformOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "The platform console");
    return this.toPlatformOverview(
      await this.invoke(
        "ticketing-platform-admin",
        { action: "overview", from: range.from, to: range.to },
        platformOverviewSchema,
      ),
    );
  }

  async updatePlatformFees(settings: PlatformFeeSettings): Promise<PlatformOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "The platform console");
    return this.toPlatformOverview(
      await this.invoke(
        "ticketing-platform-admin",
        {
          action: "update-fees",
          bps: Math.round(settings.bps),
          fixedMinor: Math.round(settings.fixed * 100),
          capMinor: settings.cap != null ? Math.round(settings.cap * 100) : null,
          stripeMode: settings.stripeMode,
          shareBps: Math.round(settings.shareBps),
          stripeBps: Math.round(settings.stripeBps),
          stripeFixedMinor: Math.round(settings.stripeFixed * 100),
          instantBps: Math.round(settings.instantBps),
          instantMinMinor: Math.round(settings.instantMin * 100),
          instantPassThrough: settings.instantPassThrough,
          smsIncluded: Math.round(settings.smsIncluded),
          smsOverageCenticents: Math.round(settings.smsOverageCents * 100),
          version: settings.version,
        },
        platformOverviewSchema,
      ),
    );
  }

  async setOrganizationFeeOverride(
    organizationId: string,
    bps: number | null,
  ): Promise<PlatformOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "The platform console");
    return this.toPlatformOverview(
      await this.invoke(
        "ticketing-platform-admin",
        { action: "org-fee", organizationId, bps },
        platformOverviewSchema,
      ),
    );
  }

  async setOrganizationSmsCap(
    organizationId: string,
    segments: number | null,
  ): Promise<PlatformOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "The platform console");
    return this.toPlatformOverview(
      await this.invoke(
        "ticketing-platform-admin",
        { action: "org-sms-cap", organizationId, segments },
        platformOverviewSchema,
      ),
    );
  }

  async getSmsUsage(): Promise<SmsUsage> {
    return this.rpc("ticketing_sms_usage_summary", { p_org: getCurrentOrgId() }, smsUsageSchema);
  }

  async buyTexts(segments: number): Promise<{ redirectUrl?: string }> {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    return this.invoke(
      "ticketing-finance",
      { action: "buy_texts", segments, returnUrl: url.toString() },
      z.object({ redirectUrl: z.string().url() }),
    );
  }

  async confirmTextPurchase(sessionId: string) {
    return this.invoke(
      "ticketing-finance",
      { action: "texts_status", sessionId },
      z.object({ status: z.enum(["paid", "pending"]), segments: z.coerce.number() }),
    );
  }

  async requestPlatformPayout(input: {
    amount: number;
    method: "standard" | "instant";
  }): Promise<PlatformOverview> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "The platform console");
    return this.toPlatformOverview(
      await this.invoke(
        "ticketing-platform-admin",
        {
          action: "payout",
          amountMinor: Math.round(input.amount * 100),
          method: input.method,
          idempotencyKey: `platform-payout-${crypto.randomUUID()}`,
        },
        platformOverviewSchema,
      ),
    );
  }

  async submitVipInquiry(rawInput: VipInquiryInput): Promise<TicketingSnapshot> {
    const input = vipInquirySchema.parse(rawInput);
    const response = await requireSupabase().functions.invoke("ticketing-vip-inquiry", {
      body: input,
    });
    if (response.error) throw await edgeError(response.error);
    return this.snapshot;
  }

  async scan(rawInput: ScanInput): Promise<{ snapshot: TicketingSnapshot; outcome: ScanOutcome }> {
    const input = scanInputSchema.parse(rawInput);
    if (!input.codeOrPayload && !input.ticketId && !input.externalTicketId)
      throw new Error("Scan a ticket or pick a guest from the list.");
    const deviceId = await ensureScannerDevice(input.eventId);
    const offline = input.offline || !navigator.onLine;
    if (offline) {
      if (!input.codeOrPayload)
        throw new Error("Checking in by name needs a connection. Scan the guest's code instead.");
      const queued = await acceptOffline(input.eventId, input.codeOrPayload, deviceId);
      return {
        snapshot: this.snapshot,
        outcome: {
          status: "success",
          title: "Provisional admission",
          subtitle: "Queued securely for reconciliation.",
          provisional: true,
          platform: queued.platform || "eventlink",
          externalTicketId: queued.externalTicketId,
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
    // Exactly one of: what the camera read, an imported guest, or an EventLink ticket picked by name.
    const presented = input.codeOrPayload
      ? { codeOrPayload: input.codeOrPayload }
      : input.externalTicketId
        ? { externalTicketId: input.externalTicketId }
        : { ticketId: input.ticketId };
    const response = await requireSupabase().functions.invoke("ticketing-scan", {
      body: {
        eventId: input.eventId,
        ...presented,
        deviceId,
        offline: false,
        clientEventRef,
        occurredAt,
        deviceSignature,
      },
    });
    if (response.error) throw await edgeError(response.error);
    const result = doorScanResultSchema.parse(response.data);
    const accepted = result.result === "accepted";
    const platform = result.platform || "eventlink";
    let admitted: TicketRecord | undefined;
    if (result.ticket) {
      const event = this.snapshot.events.find((item) => item.id === result.ticket!.eventId);
      const existing = this.snapshot.tickets.find((ticket) => ticket.id === result.ticket!.id);
      admitted = {
        id: result.ticket.id,
        code: existing?.code || input.codeOrPayload || "",
        qrPayload: existing?.qrPayload || input.codeOrPayload || "",
        eventId: result.ticket.eventId,
        eventName: event?.name || "Event",
        tierName: result.ticket.tierName,
        quantity: 1,
        pricePaid: existing?.pricePaid || 0,
        customerId: existing?.customerId || "",
        customerName: result.ticket.attendeeName,
        customerPhone: existing?.customerPhone || "",
        customerEmail: existing?.customerEmail || "",
        purchasedAt: result.ticket.issuedAt,
        checkedIn: accepted || result.result === "duplicate",
        checkedInAt: accepted ? new Date().toISOString() : existing?.checkedInAt,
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
    const text = describeDoorResult({
      result: result.result,
      platform,
      admitted: result.admitted,
      admissions: result.admissions,
      holderName: result.holderName || result.ticket?.attendeeName,
    });
    return {
      snapshot: this.snapshot,
      outcome: {
        status: text.status,
        title: text.title,
        subtitle: text.subtitle,
        provisional: false,
        ticket: admitted,
        platform,
        externalOrderRef: result.externalOrderRef || undefined,
        externalTicketId: result.externalTicketId || undefined,
        holderName: result.holderName || undefined,
        ticketType: result.ticketType || undefined,
        admissions: result.admissions ?? undefined,
        admitted: result.admitted ?? undefined,
        unknownCode: text.unknownCode,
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
        const result = doorScanResultSchema.parse(response.data);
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
    if (response.error) throw await edgeError(response.error);
    z.object({ result: z.literal("reversed"), ticketId: z.string() }).parse(response.data);
    this.snapshot = {
      ...this.snapshot,
      tickets: this.snapshot.tickets.map((item) =>
        item.id === ticketId ? { ...item, checkedIn: false, checkedInAt: undefined } : item,
      ),
    };
    return this.snapshot;
  }

  async reverseExternalCheckIn(eventId: string, externalTicketId: string) {
    const deviceId = await ensureScannerDevice(eventId);
    const clientEventRef = crypto.randomUUID();
    const occurredAt = new Date().toISOString();
    const deviceSignature = await signScannerRequest(deviceId, eventId, clientEventRef, occurredAt);
    const response = await requireSupabase().functions.invoke("ticketing-reverse-scan", {
      body: { externalTicketId, eventId, deviceId, clientEventRef, occurredAt, deviceSignature },
    });
    if (response.error) throw await edgeError(response.error);
    z.object({ result: z.string() }).parse(response.data);
  }

  async listExternalTickets(eventId: string): Promise<ExternalTicket[]> {
    const rows = await this.rpc(
      "ticketing_list_external_tickets",
      { p_event: eventId },
      externalTicketListSchema,
    );
    return rows.map((row) => ({ ...row, eventId, barcode: row.barcode ?? undefined }));
  }

  async importExternalTickets(
    eventId: string,
    platform: "eventbrite" | "posh",
    rows: ExternalTicketInput[],
    source: string,
  ): Promise<ImportSummary> {
    return this.rpc(
      "ticketing_import_external_tickets",
      { p_event: eventId, p_platform: platform, p_rows: rows, p_source: source.slice(0, 200) },
      importSummarySchema,
    );
  }

  async getEventbriteStatus(): Promise<EventbriteStatus> {
    const status = await this.invoke(
      "ticketing-eventbrite",
      { action: "status" },
      eventbriteStatusSchema,
    );
    return { ...status, connectedAt: status.connectedAt ?? undefined };
  }

  async connectEventbrite(returnUrl: string) {
    return this.invoke(
      "ticketing-eventbrite",
      { action: "start", returnUrl },
      z.object({ url: z.string().url() }),
    );
  }

  async completeEventbrite(code: string, state: string) {
    await this.invoke("ticketing-eventbrite", { action: "complete", code, state }, z.unknown());
  }

  async disconnectEventbrite(): Promise<EventbriteStatus> {
    await this.invoke("ticketing-eventbrite", { action: "disconnect" }, z.unknown());
    return this.getEventbriteStatus();
  }

  async listEventbriteEvents(): Promise<EventbriteEventSummary[]> {
    return (await this.invoke("ticketing-eventbrite", { action: "events" }, eventbriteEventsSchema))
      .events;
  }

  async importEventbriteEvent(eventId: string, eventbriteEventId: string): Promise<ImportSummary> {
    return this.invoke(
      "ticketing-eventbrite",
      { action: "import", eventId, eventbriteEventId },
      importSummarySchema,
    );
  }

  async getScanLog(
    eventId: string,
    options: { platform?: DoorPlatform; limit?: number; offset?: number } = {},
  ): Promise<ScanLogEntry[]> {
    const rows = await this.rpc(
      "ticketing_scan_log",
      {
        p_event: eventId,
        p_limit: options.limit ?? 500,
        p_offset: options.offset ?? 0,
        p_platform: options.platform ?? null,
      },
      scanLogSchema,
    );
    return rows.map((row) => ({
      ...row,
      ticketId: row.ticketId ?? undefined,
      externalTicketId: row.externalTicketId ?? undefined,
    }));
  }

  async getOrderEvidence(target: {
    ticketId?: string;
    externalTicketId?: string;
  }): Promise<OrderEvidence> {
    const evidence = await this.rpc(
      "ticketing_order_evidence",
      { p_ticket: target.ticketId ?? null, p_external: target.externalTicketId ?? null },
      orderEvidenceSchema,
    );
    return {
      ...evidence,
      purchasedAt: evidence.purchasedAt ?? undefined,
      totalMinor: evidence.totalMinor ?? undefined,
    };
  }

  async getPoshCapture() {
    const org = getCurrentOrgId();
    const [token, captures] = await Promise.all([
      this.rpc("ticketing_capture_token", { p_org: org }, z.string()),
      this.rpc("ticketing_list_captures", { p_org: org, p_limit: 5 }, webhookCaptureListSchema),
    ]);
    const base = (import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/$/, "");
    return { url: `${base}/functions/v1/ticketing-posh-capture?token=${token}`, captures };
  }

  // --- Fan list -------------------------------------------------------------------------------

  async queryFans(
    filter: FanFilter,
    options: { sort?: FanSort; limit?: number; offset?: number } = {},
  ): Promise<FanPage> {
    return this.rpc(
      "ticketing_query_fans",
      {
        p_filter: filter,
        p_sort: options.sort ?? "spent",
        p_limit: options.limit ?? 100,
        p_offset: options.offset ?? 0,
        p_org: getCurrentOrgId(),
      },
      fanPageSchema,
    ) as Promise<FanPage>;
  }

  async exportFans(filter: FanFilter, sort: FanSort = "spent"): Promise<FanRow[]> {
    const rows: FanRow[] = [];
    for (let offset = 0; offset < 200_000; offset += 1000) {
      const page = await this.queryFans(filter, { sort, limit: 1000, offset });
      rows.push(...page.rows);
      if (page.rows.length < 1000 || rows.length >= page.total) break;
    }
    return rows;
  }

  async getFanProfile(fanId: string): Promise<FanProfile> {
    return this.rpc(
      "ticketing_fan_profile",
      { p_fan: fanId },
      fanProfileSchema,
    ) as Promise<FanProfile>;
  }

  async saveFanDetails(input: {
    id: string;
    version: number;
    stage: FanStage;
    tags: string[];
    notes: string;
    tableNumber?: string;
  }): Promise<FanProfile> {
    const response = await requireSupabase().rpc("ticketing_save_fan_profile", {
      p_fan: input.id,
      p_version: input.version,
      p_stage: input.stage,
      p_tags: input.tags,
      p_notes: input.notes,
      p_preferences: input.tableNumber ? { tableNumber: input.tableNumber } : {},
    });
    if (response.error) throw await edgeError(response.error);
    return this.getFanProfile(input.id);
  }

  async setFanConsent(fanId: string, channel: "email" | "sms", state: "granted" | "revoked") {
    await this.rpc(
      "ticketing_set_fan_consent",
      { p_fan: fanId, p_channel: channel, p_state: state },
      z.unknown(),
    );
    return this.getFanProfile(fanId);
  }

  async mergeFans(keepId: string, mergeId: string) {
    await this.rpc("ticketing_merge_fans", { p_keep: keepId, p_merge: mergeId }, z.unknown());
    return this.getFanProfile(keepId);
  }

  async listSegments(): Promise<FanSegment[]> {
    return this.rpc(
      "ticketing_list_segments",
      { p_org: getCurrentOrgId() },
      z.array(fanSegmentSchema),
    ) as Promise<FanSegment[]>;
  }

  async saveSegment(name: string, filter: FanFilter, id?: string): Promise<FanSegment> {
    return this.rpc(
      "ticketing_save_segment",
      { p_name: name, p_filter: filter, p_id: id ?? null, p_org: getCurrentOrgId() },
      fanSegmentSchema,
    ) as Promise<FanSegment>;
  }

  async deleteSegment(id: string) {
    await this.rpc("ticketing_delete_segment", { p_id: id, p_org: getCurrentOrgId() }, z.unknown());
  }

  async getUnsubscribeInfo(token: string) {
    return this.invoke(
      "ticketing-unsubscribe",
      { action: "info", token },
      z.object({ organizationName: z.string().catch(""), unsubscribed: z.boolean().catch(false) }),
    );
  }

  async unsubscribe(token: string) {
    return this.invoke(
      "ticketing-unsubscribe",
      { action: "unsubscribe", token },
      z.object({ organizationName: z.string().catch("") }),
    );
  }

  async setPlatformPostalAddress(address: string) {
    await this.rpc("ticketing_set_platform_postal_address", { p_address: address }, z.unknown());
  }

  // --- Promoter page -----------------------------------------------------------------------

  async getPublicOrganization(slug: string): Promise<PublicOrganization | null> {
    const data = await this.rpc("ticketing_public_organization", { p_org_slug: slug }, z.unknown());
    return data ? (publicOrganizationSchema.parse(data) as PublicOrganization) : null;
  }

  async getPublicExternalListings(slug: string): Promise<ExternalListing[]> {
    return this.rpc(
      "ticketing_public_external_listings",
      { p_org_slug: slug },
      z.array(externalListingSchema.omit({ hidden: true, externalRef: true })),
    ).then((rows) => rows.map((row) => ({ ...row, hidden: false }))) as Promise<ExternalListing[]>;
  }

  async getMyOrganization(): Promise<MyOrganization> {
    const orgs = await this.rpc("ticketing_my_orgs", {}, myOrgsSchema);
    const current = orgs.find((o) => o.id === getCurrentOrgId()) || orgs[0];
    if (!current) throw new Error("You're not on a team yet.");
    const profile = await this.getPublicOrganization(current.slug);
    if (!profile) throw new Error("Couldn't load your page.");
    const canManage = ["owner", "manager", "full"].includes(current.level);
    return {
      ...profile,
      canEditProfile: current.role === "owner_admin" || current.level === "owner",
      canManageListings: canManage,
    };
  }

  async updateOrganization(changes: {
    name?: string;
    slug?: string;
    logoUrl?: string | null;
    bio?: string;
    links?: ProfileLink[];
  }): Promise<MyOrganization> {
    const me = await this.getMyOrganization();
    await this.rpc("update_organization", { p_org: me.id, p_changes: changes }, z.unknown());
    return this.getMyOrganization();
  }

  async checkSlugAvailable(slug: string) {
    return this.rpc("organization_slug_available", { p_slug: slug }, z.boolean());
  }

  async listExternalListings(): Promise<ExternalListing[]> {
    return this.rpc(
      "ticketing_list_external_listings",
      { p_org: getCurrentOrgId() },
      z.array(externalListingSchema),
    ) as Promise<ExternalListing[]>;
  }

  async saveExternalListing(listing: ExternalListingInput): Promise<ExternalListing> {
    return this.rpc(
      "ticketing_save_external_listing",
      { p_listing: listing, p_org: getCurrentOrgId() },
      externalListingSchema,
    ) as Promise<ExternalListing>;
  }

  async deleteExternalListing(id: string) {
    await this.rpc(
      "ticketing_delete_external_listing",
      { p_id: id, p_org: getCurrentOrgId() },
      z.unknown(),
    );
  }

  async uploadBrandImage(image: Blob) {
    const me = await this.getMyOrganization();
    if (!["image/jpeg", "image/png", "image/webp"].includes(image.type))
      throw new Error("Use a JPG, PNG or WebP image.");
    if (image.size > 5 * 1024 * 1024) throw new Error("Use an image under 5 MB.");
    const extension =
      image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
    const path = `${me.id}/brand/${crypto.randomUUID()}.${extension}`;
    const storage = requireSupabase().storage.from("event-flyers");
    const { error } = await storage.upload(path, image, {
      contentType: image.type,
      cacheControl: "31536000",
      upsert: false,
    });
    if (error)
      throw new Error(
        /row-level security|not authorized|unauthorized/i.test(error.message)
          ? "You don't have permission to add images for this team."
          : `The image couldn't be uploaded: ${error.message}`,
      );
    return storage.getPublicUrl(path).data.publicUrl;
  }

  async revokeScannerDevice(deviceId: string) {
    const response = await requireSupabase().functions.invoke("ticketing-device", {
      body: { action: "revoke", deviceId },
    });
    if (response.error) throw await edgeError(response.error);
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
    if (response.error) throw await edgeError(response.error);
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
    if (response.error) throw await edgeError(response.error);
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
    return unavailable(
      "CRM lead creation; fan records are created from verified checkout identities",
    );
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
      // The table number lives in the profile's preferences (there's no separate parameter).
      p_preferences: customer.tableNumber ? { tableNumber: customer.tableNumber } : {},
    });
    if (response.error) throw await edgeError(response.error);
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
    const selected = this.snapshot.customers.filter((customer) =>
      _input.customerIds.includes(customer.id),
    );
    for (const customer of selected) {
      const tags =
        _input.action === "add-tag" && _input.tag
          ? [...new Set([...customer.tags, _input.tag])]
          : customer.tags;
      const lifecycleStage =
        _input.action === "set-stage" && _input.lifecycleStage
          ? _input.lifecycleStage
          : customer.lifecycleStage;
      await this.updateCustomer({ ...customer, tags, lifecycleStage });
    }
    return this.snapshot;
  }
  async createCampaign(campaign: Campaign) {
    const response = await requireSupabase().rpc("ticketing_save_campaign", {
      p_org: getCurrentOrgId(),
      p_campaign: {
        id: campaign.id && !campaign.id.startsWith("cmp-") ? campaign.id : undefined,
        eventId: campaign.eventId,
        name: campaign.name,
        channel: campaign.channel,
        // Older saved drafts may carry a free-text segment; anything unknown means everyone subscribed.
        audienceDefinition: campaign.audienceDefinition || {
          kind: "all_subscribers",
          label: campaign.segment,
        },
        subject: campaign.subject || "",
        message: campaign.message,
        status: "draft",
        idempotencyKey: `campaign-${crypto.randomUUID()}`,
      },
    });
    if (response.error) throw await edgeError(response.error);
    const saved = z.object({ id: z.string().uuid() }).passthrough().parse(response.data);
    if (
      campaign.status === "scheduled" ||
      campaign.status === "queued" ||
      campaign.status === "sent"
    ) {
      const schedule = await requireSupabase().rpc("ticketing_schedule_campaign", {
        p_campaign: saved.id,
        p_scheduled_at: campaign.scheduledFor
          ? new Date(campaign.scheduledFor).toISOString()
          : new Date().toISOString(),
      });
      if (schedule.error) throw await edgeError(schedule.error);
      if (!campaign.scheduledFor || new Date(campaign.scheduledFor).getTime() <= Date.now())
        this.kickDelivery();
    }
    this.snapshot = { ...this.snapshot, campaigns: await this.queryCampaigns() };
    return this.snapshot;
  }
  async dispatchCampaign(id: string) {
    const response = await requireSupabase().rpc("ticketing_schedule_campaign", {
      p_campaign: id,
      p_scheduled_at: new Date().toISOString(),
    });
    if (response.error) throw await edgeError(response.error);
    this.kickDelivery();
    this.snapshot = { ...this.snapshot, campaigns: await this.queryCampaigns() };
    return this.snapshot;
  }
  async deleteCampaign(id: string) {
    const response = await requireSupabase().rpc("ticketing_cancel_campaign", { p_campaign: id });
    if (response.error) throw await edgeError(response.error);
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
      p_org: getCurrentOrgId(),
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
    if (response.error) throw await edgeError(response.error);
    this.snapshot = { ...this.snapshot, automations: await this.queryAutomations() };
    return this.snapshot;
  }
  async createAutomation(rule: Omit<AutomationRule, "id" | "sentCount">) {
    const response = await requireSupabase().rpc("ticketing_save_automation", {
      p_org: getCurrentOrgId(),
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
    if (response.error) throw await edgeError(response.error);
    this.snapshot = { ...this.snapshot, automations: await this.queryAutomations() };
    return this.snapshot;
  }
  async deleteAutomation(id: string) {
    const response = await requireSupabase().rpc("ticketing_delete_automation", { p_rule: id });
    if (response.error) throw await edgeError(response.error);
    this.snapshot = { ...this.snapshot, automations: await this.queryAutomations() };
    return this.snapshot;
  }
  async getIntegrations(): Promise<IntegrationsStatus> {
    this.requireSchema(INTEGRATIONS_SCHEMA_VERSION, "Integrations");
    return this.invoke(
      "ticketing-integrations",
      { action: "status" },
      integrationsSchema,
    ) as Promise<IntegrationsStatus>;
  }
  async connectEmailIntegration(input: ConnectEmailInput): Promise<IntegrationsStatus> {
    this.requireSchema(INTEGRATIONS_SCHEMA_VERSION, "Integrations");
    await this.invoke("ticketing-integrations", { action: "connect_email", ...input }, z.unknown());
    return this.getIntegrations();
  }
  async connectSmsIntegration(input: ConnectSmsInput): Promise<IntegrationsStatus> {
    this.requireSchema(INTEGRATIONS_SCHEMA_VERSION, "Integrations");
    await this.invoke("ticketing-integrations", { action: "connect_sms", ...input }, z.unknown());
    return this.getIntegrations();
  }
  async testIntegration(channel: "email" | "sms", to: string): Promise<IntegrationsStatus> {
    this.requireSchema(INTEGRATIONS_SCHEMA_VERSION, "Integrations");
    await this.invoke("ticketing-integrations", { action: "test", channel, to }, z.unknown());
    return this.getIntegrations();
  }
  async disconnectIntegration(channel: "email" | "sms"): Promise<IntegrationsStatus> {
    this.requireSchema(INTEGRATIONS_SCHEMA_VERSION, "Integrations");
    await this.invoke("ticketing-integrations", { action: "disconnect", channel }, z.unknown());
    return this.getIntegrations();
  }
  async listEventLinks(eventId: string): Promise<EventLink[]> {
    this.requireSchema(LINKS_SCHEMA_VERSION, "Tracking links");
    const rows = await this.rpc(
      "ticketing_event_link_stats",
      { p_event: eventId },
      z.array(
        z.object({
          id: z.string(),
          code: z.string(),
          name: z.string(),
          utmSource: z.string().catch(""),
          utmMedium: z.string().catch(""),
          utmCampaign: z.string().catch(""),
          createdAt: z.string(),
          archivedAt: z.string().nullable(),
          visits: z.coerce.number(),
          orders: z.coerce.number(),
          tickets: z.coerce.number(),
          salesMinor: z.coerce.number(),
        }),
      ),
    );
    return rows.map(({ salesMinor, ...row }) => ({ ...row, sales: salesMinor / 100 }));
  }
  async saveEventLink(eventId: string, link: EventLinkInput): Promise<EventLink[]> {
    this.requireSchema(LINKS_SCHEMA_VERSION, "Tracking links");
    await this.rpc("ticketing_save_event_link", { p_event: eventId, p_link: link }, z.unknown());
    return this.listEventLinks(eventId);
  }
  async getOrderSources(orderIds: string[]): Promise<Record<string, OrderSource>> {
    if (this.schemaVersion < LINKS_SCHEMA_VERSION || !orderIds.length) return {};
    const out: Record<string, OrderSource> = {};
    for (let i = 0; i < orderIds.length; i += 500) {
      const rows = await this.rpc(
        "ticketing_order_sources",
        { p_orders: orderIds.slice(i, i + 500) },
        z.array(
          z.object({
            order_id: z.string(),
            promo_code: z.string().nullable(),
            link_name: z.string().nullable(),
            link_code: z.string().nullable(),
          }),
        ),
      );
      for (const row of rows) {
        out[row.order_id] = {
          promoCode: row.promo_code,
          linkName: row.link_name,
          linkCode: row.link_code,
        };
      }
    }
    return out;
  }
  async getOrderDetails(orderId: string): Promise<OrderDetails> {
    this.requireSchema(LINKS_SCHEMA_VERSION, "Order details");
    const data = await this.rpc(
      "ticketing_order_details",
      { p_order: orderId },
      z.object({
        createdAt: z.string(),
        confirmedAt: z.string().nullable(),
        source: z
          .object({
            promoCode: z.string().nullable(),
            linkName: z.string().nullable(),
            linkCode: z.string().nullable(),
          })
          .nullable(),
        deliveries: z.array(
          z.object({
            status: z.string(),
            attempts: z.coerce.number(),
            lastError: z.string().nullable(),
            createdAt: z.string(),
            updatedAt: z.string(),
            resend: z.boolean().catch(false),
          }),
        ),
        refunds: z.array(
          z.object({
            amountMinor: z.coerce.number(),
            status: z.string(),
            reason: z.string(),
            createdAt: z.string(),
          }),
        ),
        fees: z
          .object({
            serviceFeeMinor: z.coerce.number(),
            eventLinkFeeMinor: z.coerce.number(),
            stripeFeeMinor: z.coerce.number(),
            stripeFeeEstimated: z.boolean(),
            youReceiveMinor: z.coerce.number(),
          })
          .nullable()
          .optional()
          .catch(null),
      }),
    );
    const { fees, ...rest } = data;
    return {
      ...rest,
      refunds: data.refunds.map(({ amountMinor, ...refund }) => ({
        ...refund,
        amount: amountMinor / 100,
      })),
      fees: fees
        ? {
            serviceFee: fees.serviceFeeMinor / 100,
            eventLinkFee: fees.eventLinkFeeMinor / 100,
            stripeFee: fees.stripeFeeMinor / 100,
            stripeFeeEstimated: fees.stripeFeeEstimated,
            youReceive: fees.youReceiveMinor / 100,
          }
        : null,
    };
  }
  async resendOrderTickets(orderIds: string[]): Promise<ResendResult> {
    this.requireSchema(LINKS_SCHEMA_VERSION, "Resend tickets");
    const result = await this.rpc(
      "ticketing_resend_order_tickets",
      { p_orders: orderIds },
      z.object({
        queued: z.coerce.number(),
        skipped: z.array(z.object({ orderId: z.string(), reason: z.string() })),
      }),
    );
    if (result.queued > 0) this.kickDelivery();
    return result;
  }
  async sendTestMessage(input: {
    channel: "email" | "sms";
    to: string;
    subject: string;
    message: string;
  }) {
    this.requireSchema(INTEGRATIONS_SCHEMA_VERSION, "Test messages");
    await this.invoke(
      "ticketing-integrations",
      { action: "send_test_message", ...input },
      z.unknown(),
    );
  }
  /** Send now: ask the delivery function to run right away instead of at the next minute. */
  private kickDelivery() {
    if (this.schemaVersion < INTEGRATIONS_SCHEMA_VERSION) return;
    void requireSupabase()
      .functions.invoke("ticketing-outbox", { body: {}, headers: orgHeaders() })
      .catch(() => undefined);
  }
  async listTeam(): Promise<TeamMember[]> {
    this.requireSchema(ACCESS_SCHEMA_VERSION, "Team & access");
    return this.rpc("ticketing_list_team", { p_org: getCurrentOrgId() }, teamSchema);
  }
  async addTeamMember(input: NewTeamMemberInput): Promise<TeamMember[]> {
    this.requireSchema(NEW_MEMBER_SCHEMA_VERSION, "Adding team members");
    await this.invoke("ticketing-team", { action: "add_member", ...input }, z.unknown());
    return this.listTeam();
  }
  async listMyInvitations(): Promise<TeamInvitation[]> {
    return this.rpc("ticketing_my_invitations", {}, teamInvitationsSchema);
  }
  async acceptInvitation(organizationId: string): Promise<void> {
    await this.rpc("accept_team_invitation", { p_org: organizationId }, z.unknown());
    setCurrentOrgId(organizationId);
  }
  async declineInvitation(organizationId: string): Promise<void> {
    await this.rpc("decline_team_invitation", { p_org: organizationId }, z.unknown());
  }
  async getPublicEventDetails(eventId: string): Promise<PublicEventDetails | null> {
    // Fans may load the page before (or without) the schema check; an older database simply has no details.
    return this.rpc(
      "ticketing_public_event_details",
      { p_event: eventId },
      publicEventDetailsSchema,
    ).catch(() => null);
  }
  async getPublicContactEmail(): Promise<string | null> {
    this.requireSchema(EVENT_DETAILS_SCHEMA_VERSION, "Fan contact email");
    return (
      await this.rpc("ticketing_public_contact", { p_org: getCurrentOrgId() }, publicContactSchema)
    ).email;
  }
  async setPublicContactEmail(email: string): Promise<string | null> {
    this.requireSchema(EVENT_DETAILS_SCHEMA_VERSION, "Fan contact email");
    return (
      await this.rpc(
        "ticketing_set_public_contact",
        { p_email: email, p_org: getCurrentOrgId() },
        publicContactSchema,
      )
    ).email;
  }
  async listDisputes(): Promise<Dispute[]> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Disputes");
    return this.rpc("ticketing_list_disputes", { p_org: getCurrentOrgId() }, disputeListSchema);
  }
  async submitDisputeEvidence(disputeId: string, note: string): Promise<Dispute[]> {
    this.requireSchema(PAYMENTS_SCHEMA_VERSION, "Disputes");
    await this.invoke(
      "ticketing-finance",
      { action: "submit_dispute", disputeId, note },
      z.unknown(),
    );
    return this.listDisputes();
  }
  async setStaffAccess(userId: string, level: StaffAccessChoice): Promise<TeamMember[]> {
    this.requireSchema(ACCESS_SCHEMA_VERSION, "Team & access");
    await this.rpc(
      "ticketing_set_staff_access",
      { p_user: userId, p_level: level, p_org: getCurrentOrgId() },
      z.unknown(),
    );
    return this.listTeam();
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
