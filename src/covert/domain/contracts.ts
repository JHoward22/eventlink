// @ts-nocheck -- ported prototype code; strict types pending
import { z } from "@/lib/zod";

export const idSchema = z.string().trim().min(1).max(160);

export const customerInfoSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(32),
});

export const checkoutInputSchema = z.object({
  eventId: idSchema,
  tierId: idSchema,
  quantity: z.number().int().min(1).max(8),
  accessCode: z.string().trim().max(40).optional(),
  promoCode: z.string().trim().max(40).optional(),
  customerInfo: customerInfoSchema,
  buyerTermsVersion: z.string().trim().min(1).max(80),
  demoPaymentResult: z.enum(["success", "cancelled", "failed"]).default("success"),
  marketingConsent: z
    .object({ email: z.boolean(), sms: z.boolean() })
    .default({ email: false, sms: false }),
});

export const vipInquirySchema = z.object({
  eventId: idSchema,
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(32),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  guests: z.number().int().min(1).max(40),
  notes: z.string().trim().max(1000).optional(),
});

export const scanInputSchema = z.object({
  eventId: idSchema,
  codeOrPayload: z.string().trim().min(1).max(600).optional(),
  ticketId: idSchema.optional(),
  /** An imported Eventbrite/Posh guest picked from the guest list (manual check-in). */
  externalTicketId: idSchema.optional(),
  deviceId: z.string().trim().min(1).max(160).default("mock-door-01"),
  offline: z.boolean().default(false),
});

export const directMessageSchema = z.object({
  channel: z.enum(["sms", "email"]),
  subject: z.string().trim().max(180).optional(),
  message: z.string().trim().min(1).max(4000),
});

export const roleCapabilitySchema = z.enum([
  "ticketing.manage",
  "ticketing.orders",
  "ticketing.crm",
  "ticketing.campaigns",
  "ticketing.reports",
  "ticketing.scan",
]);

export type CheckoutInput = z.infer<typeof checkoutInputSchema>;
export type VipInquiryInput = z.infer<typeof vipInquirySchema>;
export type ScanInput = z.infer<typeof scanInputSchema>;
export type DirectMessageInput = z.infer<typeof directMessageSchema>;
export type RoleCapability = z.infer<typeof roleCapabilitySchema>;

export const CONTRACT_VERSION = 1;
