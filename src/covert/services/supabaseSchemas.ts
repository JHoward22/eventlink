// @ts-nocheck -- ported prototype code; strict types pending
import { z } from "zod";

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
  version: z.coerce.number(),
  last_error: z.string().nullable(),
  created_at: z.string(),
});

export const automationRowSchema = z.object({
  id: z.string().uuid(),
  event_id: z.string().nullable(),
  name: z.string(),
  trigger_kind: z.enum([
    "order_confirmed", "event_published", "inventory_threshold", "before_doors",
    "event_changed", "event_rescheduled", "event_cancelled", "refund_updated", "after_event",
  ]),
  delay_seconds: z.coerce.number(),
  channel: z.enum(["email", "sms", "both"]),
  conditions: z.record(z.string(), z.unknown()),
  subject: z.string(),
  template: z.string(),
  enabled: z.boolean(),
  version: z.coerce.number(),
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
});

export const eventCatalogRowSchema = z.object({
  event_id: z.string(),
  organization_id: z.string().optional(),
  public_slug: z.string().nullable().optional(),
  publication_status: z.enum(["draft", "published", "paused", "ended", "cancelled", "archived"]),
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
