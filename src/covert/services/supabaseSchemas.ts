// @ts-nocheck -- ported prototype code; strict types pending
import { z } from "@/lib/zod";

export const schemaVersionSchema = z.number().int().min(1);

export const crmRowSchema = z.object({
  fan_id: z.string().uuid(),
  display_name: z.string(),
  city: z.string(),
  lifecycle_stage: z.string(),
  tags: z.array(z.string()),
  internal_notes: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  email_opt_in: z.boolean(),
  sms_opt_in: z.boolean(),
  total_tickets: z.coerce.number(),
  lifetime_value_minor: z.coerce.number(),
  last_event_date: z.string().nullable(),
  profile_version: z.coerce.number(),
  total_count: z.coerce.number(),
});

export const campaignRowSchema = z.object({
  id: z.string().uuid(),
  event_id: z.string().nullable(),
  name: z.string(),
  channel: z.enum(["email", "sms", "both"]),
  audience_definition: z.record(z.string(), z.unknown()),
  subject: z.string(),
  message: z.string(),
  status: z.enum(["draft", "scheduled", "queued", "sending", "sent", "cancelled", "failed"]),
  scheduled_at: z.string().nullable(),
  sent_at: z.string().nullable(),
  recipient_count: z.coerce.number(),
  delivered_count: z.coerce.number(),
  failed_count: z.coerce.number(),
  email_sent_count: z.coerce.number().optional().default(0),
  confirmed_count: z.coerce.number().optional().default(0),
  open_count: z.coerce.number().optional().default(0),
  click_count: z.coerce.number().optional().default(0),
  version: z.coerce.number(),
  last_error: z.string().nullable(),
  created_at: z.string(),
});

export const automationRowSchema = z.object({
  id: z.string().uuid(),
  event_id: z.string().nullable(),
  name: z.string(),
  trigger_kind: z.enum([
    "order_confirmed",
    "event_published",
    "inventory_threshold",
    "before_doors",
    "event_changed",
    "event_rescheduled",
    "event_cancelled",
    "refund_updated",
    "after_event",
  ]),
  delay_seconds: z.coerce.number(),
  channel: z.enum(["email", "sms", "both"]),
  conditions: z.record(z.string(), z.unknown()),
  subject: z.string(),
  template: z.string(),
  enabled: z.boolean(),
  version: z.coerce.number(),
  sent_count: z.coerce.number().optional(),
  system_key: z
    .enum(["refund_receipt", "event_cancelled", "event_rescheduled", "event_changed"])
    .nullable()
    .optional(),
});

export const refundRowSchema = z.object({
  refund_id: z.string().uuid(),
  order_id: z.string().uuid(),
  event_id: z.string(),
  amount_minor: z.coerce.number(),
  reason: z.string(),
  status: z.enum(["requested", "processing", "succeeded", "failed", "cancelled"]),
  provider_reference: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  order_total_minor: z.coerce.number(),
  order_refunded_minor: z.coerce.number(),
  purchaser_snapshot: z.record(z.string(), z.unknown()),
  fee_refund_minor: z.coerce.number().nullable().optional(),
  ticket_count: z.coerce.number().nullable().optional(),
  failure_message: z.string().nullable().optional(),
  requested_by_name: z.string().nullable().optional(),
});

export const eventCatalogRowSchema = z.object({
  event_id: z.string(),
  organization_id: z.string().optional(),
  public_slug: z.string().nullable().optional(),
  publication_status: z.enum(["draft", "published", "paused", "ended", "cancelled", "archived"]),
  change_review_required: z.boolean().optional(),
  artwork_url: z.string().nullable().optional(),
  public_description: z.string().nullable().optional(),
  version: z.coerce.number().optional(),
  name: z.string().nullable(),
  event_type: z.string().nullable(),
  event_date: z.string().nullable(),
  venue: z.string().nullable(),
  city: z.string().nullable(),
  timezone: z.string().nullable().optional(),
  doors_time: z.string().nullable().optional(),
  show_time: z.string().nullable().optional(),
  sales_start_at: z.string().nullable().optional(),
  sales_end_at: z.string().nullable().optional(),
  products: z.array(z.record(z.string(), z.unknown())).optional(),
});

export const eventSummaryRowSchema = z.object({
  event_id: z.string(),
  capacity: z.coerce.number(),
  held: z.coerce.number(),
  sold: z.coerce.number(),
  gross_minor: z.coerce.number(),
  refunded_minor: z.coerce.number(),
  checked_in: z.coerce.number(),
  unresolved_alerts: z.coerce.number(),
});

export const productRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  inventory_pool_id: z.string().nullable(),
  name: z.string(),
  price_minor: z.coerce.number(),
  admission_count: z.coerce.number(),
  purchase_limit: z.coerce.number(),
  sale_start_at: z.string().nullable(),
  sale_end_at: z.string().nullable(),
  status: z.string(),
  visibility: z.string(),
  product_kind: z.enum([
    "admission",
    "rsvp",
    "table",
    "deposit",
    "comp",
    "walk_up",
    "addon",
    "bundle",
  ]),
  zone: z.string(),
  description: z.string(),
  accessibility: z.boolean(),
  metadata: z.record(z.string(), z.unknown()),
  ticketing_product_entitlements: z
    .array(
      z.object({
        quantity: z.coerce.number(),
        ticketing_entitlements: z.object({
          code: z.string(),
          name: z.string(),
          entitlement_kind: z.enum([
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
          metadata: z.record(z.string(), z.unknown()),
        }),
      }),
    )
    .default([]),
});

export const releaseRowSchema = z.object({
  product_id: z.string(),
  name: z.string(),
  sequence: z.coerce.number(),
  starts_at: z.string().nullable(),
  ends_at: z.string().nullable(),
  allocation_limit: z.coerce.number().nullable(),
});

export const operationalStatusRowSchema = z.object({
  event_id: z.string(),
  pending_outbox: z.coerce.number(),
  failed_outbox: z.coerce.number(),
  expiring_holds: z.coerce.number(),
  inventory_violations: z.coerce.number(),
  scan_conflicts: z.coerce.number(),
  webhook_failures: z.coerce.number(),
  provider_mismatches: z.coerce.number(),
  unresolved_alerts: z.coerce.number(),
});

export const poolRowSchema = z.object({
  id: z.string(),
  capacity: z.coerce.number(),
  held: z.coerce.number(),
  sold: z.coerce.number(),
  reserved: z.coerce.number(),
});

export const reserveResultSchema = z.object({
  holdId: z.string(),
  expiresAt: z.string(),
  totalMinor: z.coerce.number(),
  subtotalMinor: z.coerce.number().optional(),
  discountMinor: z.coerce.number().optional(),
  currency: z.string(),
});

export const providerCheckoutSchema = z.object({
  redirectUrl: z.string().url(),
  sessionId: z.string(),
});

export const paidCheckoutStatusSchema = z.object({
  status: z.enum(["pending", "confirmed", "expired"]),
  orderId: z.string().optional(),
  retrievalToken: z.string().optional(),
});

const minor = z.coerce
  .number()
  .nullable()
  .optional()
  .transform((v) => (v ?? 0) / 100);

export const payoutRowSchema = z.object({
  id: z.string(),
  amount_minor: z.coerce.number(),
  currency: z.string(),
  method: z.enum(["standard", "instant"]),
  status: z.enum(["pending", "in_transit", "paid", "failed", "canceled"]),
  arrival_date: z.string().nullable().optional(),
  failure_message: z.string().nullable().optional(),
  created_at: z.string(),
});

export const financeOverviewSchema = z.object({
  stripeMode: z.enum(["off", "test", "live"]),
  configured: z.boolean(),
  account: z.object({
    status: z.enum(["not_connected", "onboarding", "restricted", "ready"]),
    stripeAccount: z.string().nullable().optional(),
    chargesEnabled: z.boolean(),
    payoutsEnabled: z.boolean(),
    detailsSubmitted: z.boolean(),
    requirementsDue: z.array(z.string()).default([]),
    disabledReason: z.string().nullable().optional(),
    bankName: z.string().nullable().optional(),
    bankLast4: z.string().nullable().optional(),
    instantEligible: z.boolean(),
    currency: z.string(),
  }),
  balance: z.object({
    availableMinor: z.coerce.number(),
    pendingMinor: z.coerce.number(),
    instantAvailableMinor: z.coerce.number(),
    currency: z.string(),
  }),
  payouts: z.array(payoutRowSchema),
  fee: z.object({
    bps: z.coerce.number(),
    fixedMinor: z.coerce.number(),
    capMinor: z.coerce.number().nullable().optional(),
    shareBps: z.coerce.number().catch(6000),
    stripeBps: z.coerce.number().catch(290),
    stripeFixedMinor: z.coerce.number().catch(30),
    instantBps: z.coerce.number().catch(100),
    instantMinMinor: z.coerce.number().catch(50),
    instantPassThrough: z.boolean().catch(true),
  }),
  payoutsInEventLink: z.boolean().catch(true),
});

export const financeSummarySchema = z.object({
  grossMinor: minor,
  feesMinor: minor,
  refundsMinor: minor,
  netMinor: minor,
  cardMinor: minor,
  cashMinor: minor,
  orders: z.coerce.number(),
  disputed: z.coerce.number(),
  eventLinkFeesMinor: minor.catch(0),
  stripeFeesMinor: minor.catch(0),
  recentOrders: z
    .array(
      z.object({
        orderId: z.string(),
        eventId: z.string(),
        at: z.string(),
        buyer: z.string().catch(""),
        totalMinor: minor,
        serviceFeeMinor: minor,
        eventLinkFeeMinor: minor,
        stripeFeeMinor: minor,
        stripeFeeEstimated: z.boolean().catch(true),
        youReceiveMinor: minor,
        refundedMinor: minor,
      }),
    )
    .catch([]),
  daily: z.array(z.object({ day: z.string(), grossMinor: minor, refundsMinor: minor })),
  events: z.array(
    z.object({
      eventId: z.string(),
      grossMinor: minor,
      refundsMinor: minor,
      orders: z.coerce.number(),
    }),
  ),
});

export const refundResultSchema = z.object({
  refundId: z.string().uuid(),
  status: z.string(),
  amountMinor: z.coerce.number().optional(),
});

export const platformOverviewSchema = z.object({
  configured: z.boolean(),
  balance: z.object({
    availableMinor: z.coerce.number(),
    pendingMinor: z.coerce.number(),
    instantAvailableMinor: z.coerce.number(),
    currency: z.string(),
  }),
  overview: z.object({
    settings: z.object({
      service_fee_bps: z.coerce.number(),
      service_fee_fixed_minor: z.coerce.number(),
      service_fee_cap_minor: z.coerce.number().nullable(),
      currency: z.string(),
      stripe_mode: z.enum(["off", "test", "live"]),
      version: z.coerce.number(),
      platform_fee_share_bps: z.coerce.number().catch(6000),
      stripe_fee_estimate_bps: z.coerce.number().catch(290),
      stripe_fee_estimate_fixed_minor: z.coerce.number().catch(30),
      instant_payout_fee_bps: z.coerce.number().catch(100),
      instant_payout_fee_min_minor: z.coerce.number().catch(50),
      instant_payout_pass_through: z.boolean().catch(true),
      sms_included_segments: z.coerce.number().catch(4000),
      sms_overage_price_centicents: z.coerce.number().catch(150),
      postal_address: z.string().catch(""),
    }),
    organizations: z.array(
      z.object({
        organizationId: z.string(),
        name: z.string(),
        feeOverrideBps: z.coerce.number().nullable().optional(),
        stripeAccount: z.string().nullable().optional(),
        chargesEnabled: z.boolean(),
        payoutsEnabled: z.boolean(),
        requirementsDue: z.array(z.unknown()).default([]),
        smsCapOverride: z.coerce.number().nullable().optional(),
        smsUsedThisMonth: z.coerce.number().catch(0),
        smsPausedThisMonth: z.coerce.number().catch(0),
        smsOwnAccount: z.boolean().catch(false),
        smsCredits: z.coerce.number().catch(0),
      }),
    ),
    webhookFailures: z.coerce.number(),
    payouts: z.array(payoutRowSchema),
  }),
  fees: z.object({
    feesMinor: minor,
    feesRefundedMinor: minor,
    netFeesMinor: minor,
    byOrganization: z.array(
      z.object({
        organizationId: z.string(),
        name: z.string(),
        feesMinor: minor,
        orders: z.coerce.number(),
      }),
    ),
    byEvent: z.array(
      z.object({
        eventId: z.string(),
        name: z.string().nullable(),
        feesMinor: minor,
        orders: z.coerce.number(),
      }),
    ),
  }),
  disputes: z
    .array(
      z.object({
        organizationId: z.string().uuid(),
        name: z.string(),
        paidOrders: z.coerce.number(),
        disputes: z.coerce.number(),
        open: z.coerce.number(),
        won: z.coerce.number(),
        lost: z.coerce.number(),
        disputedAmountMinor: minor,
        disputeRate: z.coerce.number().nullable(),
        lastDisputeAt: z.string().nullable(),
      }),
    )
    .catch([]),
});

export const legalDocumentsSchema = z.array(
  z.object({
    document: z.enum(["promoter_agreement", "platform_terms", "buyer_terms"]),
    version: z.string(),
    title: z.string(),
    publishedAt: z.string(),
  }),
);

export const legalStatusSchema = z.object({
  organizationId: z.string().uuid(),
  required: z.boolean(),
  missing: z.array(
    z.object({
      document: z.enum(["promoter_agreement", "platform_terms"]),
      version: z.string(),
      title: z.string(),
    }),
  ),
});

export const createdOrganizationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
});

export const freeOrderResultSchema = z.object({
  orderId: z.string(),
  status: z.string(),
  retrievalToken: z.string(),
});

export const retrievedOrderSchema = z.object({
  order: z.object({
    id: z.string(),
    eventId: z.string(),
    status: z.string(),
    currency: z.string(),
    totalMinor: z.coerce.number(),
    purchaser: z.record(z.string(), z.unknown()),
    createdAt: z.string(),
  }),
  tickets: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      status: z.string(),
      admissionNumber: z.coerce.number(),
      attendeeName: z.string(),
      issuedAt: z.string(),
      credential: z.string().optional(),
      appleWalletUrl: z.string().url().optional(),
      googleWalletUrl: z.string().url().optional(),
    }),
  ),
});

export const staffOrderResultSchema = z.object({
  orderId: z.string().uuid(),
  status: z.string(),
  idempotent: z.boolean(),
  tickets: z.array(
    z.object({
      id: z.string().uuid(),
      eventId: z.string(),
      status: z.string(),
      admissionNumber: z.coerce.number(),
      attendeeName: z.string(),
      issuedAt: z.string(),
      credential: z.string(),
    }),
  ),
});

export const teamInvitationsSchema = z.array(
  z.object({
    organizationId: z.string().uuid(),
    organizationName: z.string(),
    organizationSlug: z.string(),
    logoUrl: z.string().nullable(),
    invitedBy: z.string(),
    invitedAt: z.string(),
    expiresAt: z.string(),
  }),
);

export const disputeListSchema = z.array(
  z.object({
    id: z.string().uuid(),
    orderId: z.string().nullable(),
    amountMinor: z.coerce.number(),
    currency: z.string(),
    reason: z.string(),
    status: z.string(),
    evidenceDueBy: z.string().nullable(),
    evidenceStaged: z.boolean(),
    evidenceSubmittedAt: z.string().nullable(),
    note: z.string().catch(""),
    outcome: z.enum(["won", "lost"]).nullable(),
    buyer: z.string().catch(""),
    eventName: z.string().catch(""),
    createdAt: z.string(),
  }),
);

export const smsUsageSchema = z.object({
  month: z.string(),
  used: z.coerce.number(),
  messages: z.coerce.number(),
  paused: z.coerce.number(),
  included: z.coerce.number(),
  remaining: z.coerce.number(),
  credits: z.coerce.number().catch(0),
  creditsUsed: z.coerce.number().catch(0),
  pricePerTextCenticents: z.coerce.number().catch(150),
  capped: z.boolean(),
  overCap: z.boolean(),
});

// --- Door: imported guests, scan log, evidence (Phase 5) ---------------------------------------

const doorPlatformSchema = z.enum(["eventlink", "eventbrite", "posh", "unknown"]).catch("unknown");
const scanResultSchema = z
  .enum(["accepted", "duplicate", "revoked", "wrong_event", "invalid", "reversed"])
  .catch("invalid");
const scanActionSchema = z.enum(["check_in", "reversal", "entitlement"]).catch("check_in");
const scanMethodSchema = z.enum(["scan", "manual"]).catch("scan");

export const externalTicketListSchema = z.array(
  z.object({
    id: z.string().uuid(),
    platform: z.enum(["eventbrite", "posh"]),
    orderRef: z.string().catch(""),
    barcode: z.string().nullable().catch(null),
    holderName: z.string().catch(""),
    email: z.string().catch(""),
    phone: z.string().catch(""),
    ticketType: z.string().catch(""),
    admissions: z.coerce.number(),
    admitted: z.coerce.number(),
    status: z.enum(["valid", "cancelled", "refunded"]).catch("valid"),
    importedAt: z.string(),
  }),
);

export const importSummarySchema = z.object({
  added: z.coerce.number(),
  updated: z.coerce.number(),
  unchanged: z.coerce.number(),
  fetched: z.coerce.number().optional(),
  complete: z.boolean().optional(),
});

export const scanLogSchema = z.array(
  z.object({
    id: z.string().uuid(),
    occurredAt: z.string(),
    action: scanActionSchema,
    result: scanResultSchema,
    platform: doorPlatformSchema,
    method: scanMethodSchema,
    offline: z.boolean().catch(false),
    staff: z.string().catch("Staff"),
    device: z.string().catch(""),
    code: z.string().catch(""),
    orderRef: z.string().catch(""),
    holderName: z.string().catch(""),
    ticketId: z.string().nullable().catch(null),
    externalTicketId: z.string().nullable().catch(null),
  }),
);

export const orderEvidenceSchema = z.object({
  platform: doorPlatformSchema,
  event: z
    .object({ id: z.string(), name: z.string(), date: z.string(), venue: z.string() })
    .nullable()
    .catch(null),
  orderRef: z.string().catch(""),
  purchasedAt: z.string().nullable().catch(null),
  holderName: z.string().catch(""),
  email: z.string().catch(""),
  ticketType: z.string().catch(""),
  admissions: z.coerce.number().catch(1),
  status: z.string().catch(""),
  totalMinor: z.coerce.number().nullable().catch(null),
  scans: z.array(
    z.object({
      occurredAt: z.string(),
      action: scanActionSchema,
      result: scanResultSchema,
      method: scanMethodSchema,
      offline: z.boolean().catch(false),
      staff: z.string().catch("Staff"),
      device: z.string().catch(""),
    }),
  ),
});

export const eventbriteStatusSchema = z.object({
  available: z.boolean().catch(false),
  connected: z.boolean(),
  account: z.string().catch(""),
  connectedAt: z.string().nullable().catch(null),
});

export const eventbriteEventsSchema = z.object({
  events: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      start: z.string().catch(""),
      status: z.string().catch(""),
      url: z.string().catch(""),
    }),
  ),
});

export const webhookCaptureListSchema = z.array(
  z.object({
    id: z.string().uuid(),
    platform: z.string(),
    receivedAt: z.string(),
    payload: z.unknown(),
  }),
);

export const doorScanResultSchema = z.object({
  result: z.string(),
  platform: doorPlatformSchema.optional(),
  ticketId: z.string().nullable().optional(),
  externalTicketId: z.string().nullable().optional(),
  externalOrderRef: z.string().nullable().optional(),
  holderName: z.string().nullable().optional(),
  ticketType: z.string().nullable().optional(),
  admissions: z.coerce.number().nullable().optional(),
  admitted: z.coerce.number().nullable().optional(),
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
});

// --- Fan list (Phase 6) --------------------------------------------------------------------------

const consentStateSchema = z
  .enum(["opted_in", "not_asked", "declined", "unsubscribed", "stopped", "turned_off"])
  .catch("not_asked");
const fanPlatformSchema = z.enum(["eventlink", "eventbrite", "posh"]);
const optionalText = z
  .string()
  .nullable()
  .optional()
  .transform((value) => value || undefined);

export const fanRowSchema = z.object({
  id: z.string().uuid(),
  name: z.string().catch(""),
  city: z.string().catch(""),
  stage: z.enum(["lead", "ticket_buyer", "repeat_fan", "vip"]).catch("ticket_buyer"),
  tags: z.array(z.string()).catch([]),
  notes: z.string().catch(""),
  version: z.coerce.number().catch(0),
  tableNumber: optionalText,
  email: optionalText,
  phone: optionalText,
  emailState: consentStateSchema,
  smsState: consentStateSchema,
  eventsCount: z.coerce.number().catch(0),
  tickets: z.coerce.number().catch(0),
  eventLinkSpentMinor: z.coerce.number().catch(0),
  otherSpentMinor: z.coerce.number().catch(0),
  attendedCount: z.coerce.number().catch(0),
  noShowCount: z.coerce.number().catch(0),
  platforms: z.array(fanPlatformSchema).catch([]),
  firstSource: z
    .enum(["eventlink", "door", "eventbrite", "posh"])
    .nullable()
    .optional()
    .transform((value) => value || undefined),
  firstLinkName: optionalText,
  firstLinkCode: optionalText,
  lastEventDate: optionalText,
  createdAt: z.string(),
});

export const fanPageSchema = z.object({
  total: z.coerce.number(),
  rows: z.array(fanRowSchema),
});

export const fanProfileSchema = fanRowSchema.extend({
  identifiers: z.array(
    z.object({
      kind: z.enum(["email", "phone"]),
      value: z.string(),
      verified: z.boolean().catch(false),
    }),
  ),
  consents: z.array(
    z.object({
      channel: z.enum(["email", "sms"]),
      state: z.enum(["granted", "denied", "revoked"]),
      source: z.string().catch(""),
      occurredAt: z.string(),
    }),
  ),
  events: z.array(
    z.object({
      eventId: z.string(),
      name: z.string().catch(""),
      date: z.string().catch(""),
      platforms: z.array(fanPlatformSchema).catch([]),
      tickets: z.coerce.number().catch(0),
      spentMinor: z.coerce.number().catch(0),
      attended: z.boolean().catch(false),
    }),
  ),
  orders: z.array(
    z.object({
      id: z.string(),
      eventId: z.string(),
      eventName: z.string().catch(""),
      createdAt: z.string(),
      status: z.string(),
      channel: z.string().catch("online"),
      totalMinor: z.coerce.number().catch(0),
      refundedMinor: z.coerce.number().catch(0),
      linkName: optionalText,
    }),
  ),
  imported: z.array(
    z.object({
      id: z.string(),
      platform: z.enum(["eventbrite", "posh"]),
      eventId: z.string(),
      eventName: z.string().catch(""),
      orderRef: z.string().catch(""),
      ticketType: z.string().catch(""),
      admissions: z.coerce.number().catch(1),
      admitted: z.coerce.number().catch(0),
      amountMinor: z.coerce
        .number()
        .nullable()
        .optional()
        .transform((value) => (value === null ? undefined : value)),
      currency: optionalText,
      status: z.string(),
    }),
  ),
  suggestions: z.array(
    z.object({
      fanId: z.string(),
      name: z.string().catch(""),
      email: optionalText,
      phone: optionalText,
      reason: z.enum(["same_phone", "same_name"]).catch("same_name"),
    }),
  ),
});

export const fanSegmentSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  filter: z.record(z.string(), z.unknown()).catch({}),
  updatedAt: z.string(),
});

// --- Promoter page (Phase 7) ---------------------------------------------------------------------

const profileLinkSchema = z.object({
  kind: z.enum(["instagram", "tiktok", "x", "youtube", "spotify", "website"]),
  url: z.string().url(),
});

export const publicOrganizationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  logoUrl: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value || undefined),
  contactEmail: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value || undefined),
  bio: z.string().catch(""),
  links: z.array(profileLinkSchema).catch([]),
});

export const myOrgsSchema = z.array(
  z.object({
    id: z.string().uuid(),
    slug: z.string(),
    role: z.string().catch(""),
    level: z.string().catch("none"),
  }),
);

export const externalListingSchema = z.object({
  id: z.string().uuid(),
  platform: z.enum(["posh", "eventbrite", "other"]),
  title: z.string(),
  startsAt: z.string(),
  venue: z.string().catch(""),
  city: z.string().catch(""),
  imageUrl: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value || undefined),
  // Only https links are ever shown or opened (the database refuses anything else too).
  ticketUrl: z.string().regex(/^https:\/\//),
  externalRef: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value || undefined),
  hidden: z.boolean().catch(false),
});
