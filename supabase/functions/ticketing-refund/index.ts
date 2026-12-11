import { z } from "https://esm.sh/zod@4";
import {
  authenticatedClient,
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import { stripe, stripeErrorResponse } from "../_shared/stripe.ts";
import { refundParams } from "../_shared/stripeParams.ts";

const refundSchema = z.object({
  orderId: z.string().uuid(),
  amountMinor: z.number().int().positive().optional(),
  ticketIds: z.array(z.string().uuid()).max(500).default([]),
  // Ignored: refunds always include the fee part, which the organization covers (EventLink keeps its own fee).
  refundFees: z.boolean().optional(),
  reason: z.string().trim().min(3).max(1000),
  requestId: z.string().uuid().optional(),
  idempotencyKey: z.string().min(16).max(200),
});

const inputSchema = z.discriminatedUnion("action", [
  refundSchema.extend({ action: z.literal("refund") }),
  // Older clients sent "request" with just an amount.
  refundSchema.extend({ action: z.literal("request"), amountMinor: z.number().int().positive() }),
]);

type CreatedRefund = {
  refundId: string;
  status: string;
  amountMinor: number;
  feeRefundMinor: number;
  provider: string;
  providerReference: string;
  idempotent: boolean;
};

const STRIPE_STATUS: Record<string, "succeeded" | "failed" | "cancelled" | undefined> = {
  succeeded: "succeeded",
  failed: "failed",
  canceled: "cancelled",
};

/**
 * Card refunds on direct charges. The payment was made on the promoter's own Stripe account, so the
 * refund comes from that account's balance. The buyer gets back what they paid for the refunded
 * tickets, service fee included; EventLink keeps its application fee (refund_application_fee:
 * false), the way Posh and other ticketing platforms work. One idempotent call, nothing to undo.
 */
async function refundStripePayment(admin: ReturnType<typeof serviceClient>, refund: CreatedRefund) {
  const { data: payment, error } = await admin
    .from("ticketing_payments")
    .select("destination_account")
    .eq("provider", "stripe")
    .eq("provider_reference", refund.providerReference)
    .maybeSingle();
  if (error) throw error;
  const account = payment?.destination_account as string | null | undefined;
  if (!account)
    throw new Error("This payment isn't linked to a Stripe account, so it can't be refunded here.");
  return await stripe().refunds.create(
    refundParams({
      paymentIntent: refund.providerReference,
      amountMinor: refund.amountMinor,
      refundId: refund.refundId,
    }),
    { stripeAccount: account, idempotencyKey: `refund-${refund.refundId}` },
  );
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const created = await authenticatedClient(request).rpc("ticketing_create_refund", {
      p_order: input.orderId,
      p_amount_minor: input.amountMinor ?? null,
      p_ticket_ids: input.ticketIds,
      p_refund_fees: true,
      p_reason: input.reason,
      p_idempotency_key: input.idempotencyKey,
      p_request: input.requestId ?? null,
    });
    if (created.error) throw created.error;
    const refund = created.data as CreatedRefund;
    if (refund.provider !== "stripe" || refund.status !== "requested") {
      return json({
        refundId: refund.refundId,
        status: refund.status,
        amountMinor: refund.amountMinor,
      });
    }

    const admin = serviceClient();
    try {
      const stripeRefund = await refundStripePayment(admin, refund);
      const processing = await admin.rpc("ticketing_mark_refund_processing", {
        p_refund: refund.refundId,
        p_provider_reference: stripeRefund.id,
      });
      if (processing.error) throw processing.error;
      const outcome = STRIPE_STATUS[stripeRefund.status || ""];
      if (!outcome) {
        // Pending: the refund.updated webhook finishes it.
        return json({
          refundId: refund.refundId,
          status: "processing",
          amountMinor: refund.amountMinor,
        });
      }
      const applied = await admin.rpc("ticketing_apply_refund_result", {
        p_refund: refund.refundId,
        p_status: outcome,
        p_provider_reference: stripeRefund.id,
        p_failure: stripeRefund.failure_reason ?? null,
      });
      if (applied.error) throw applied.error;
      return json({ refundId: refund.refundId, status: outcome, amountMinor: refund.amountMinor });
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Stripe could not process the refund";
      // Close the attempt so the order can be refunded again once the problem is fixed.
      await admin.rpc("ticketing_apply_refund_result", {
        p_refund: refund.refundId,
        p_status: "failed",
        p_provider_reference: null,
        p_failure: message.slice(0, 500),
      });
      throw error;
    }
  } catch (error) {
    return stripeErrorResponse(error) ?? errorResponse(error);
  }
});
