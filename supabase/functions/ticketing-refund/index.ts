import { z } from "https://esm.sh/zod@4";
import {
  authenticatedClient,
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import { stripe, stripeErrorResponse, type Stripe } from "../_shared/stripe.ts";

const refundSchema = z.object({
  orderId: z.string().uuid(),
  amountMinor: z.number().int().positive().optional(),
  ticketIds: z.array(z.string().uuid()).max(500).default([]),
  refundFees: z.boolean().default(false),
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
 * Card refunds on destination charges. The promoter got the ticket money and the platform kept the
 * service fee, so each side pays back its own part: the ticket part is pulled back from the
 * promoter's Stripe balance, then the buyer is refunded from the platform. The service fee is only
 * returned when the promoter chose "also refund the service fee" (then the platform pays that part).
 * Stripe's own reverse_transfer is not used: it splits the refund in proportion, which would take
 * part of every ticket refund out of the platform's fee.
 */
async function refundStripePayment(refund: CreatedRefund) {
  const client = stripe();
  const intent = await client.paymentIntents.retrieve(refund.providerReference, {
    expand: ["latest_charge"],
  });
  const charge =
    intent.latest_charge && typeof intent.latest_charge !== "string" ? intent.latest_charge : null;
  if (!charge) throw new Error("Stripe has no charge for this payment");
  const transferId = typeof charge.transfer === "string" ? charge.transfer : charge.transfer?.id;
  const ticketPart = refund.amountMinor - refund.feeRefundMinor;
  const metadata = { refund_id: refund.refundId };

  let reversal: Stripe.TransferReversal | null = null;
  if (transferId && ticketPart > 0) {
    reversal = await client.transfers.createReversal(
      transferId,
      { amount: ticketPart, metadata },
      { idempotencyKey: `reversal-${refund.refundId}` },
    );
  }
  try {
    return await client.refunds.create(
      { payment_intent: intent.id, amount: refund.amountMinor, metadata },
      { idempotencyKey: `refund-${refund.refundId}` },
    );
  } catch (error) {
    // The buyer was not refunded, so give the promoter their money back.
    if (reversal && transferId) {
      const target = charge.transfer_data?.destination;
      const destination = typeof target === "string" ? target : target?.id;
      if (destination) {
        await client.transfers
          .create(
            {
              amount: ticketPart,
              currency: charge.currency,
              destination,
              source_transaction: charge.id,
              metadata: { ...metadata, reason: "refund_failed_restore" },
            },
            { idempotencyKey: `restore-${refund.refundId}` },
          )
          .catch((restoreError) =>
            console.error(`Could not restore reversal ${reversal?.id}`, restoreError),
          );
      }
    }
    throw error;
  }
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
      p_refund_fees: input.refundFees,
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
      const stripeRefund = await refundStripePayment(refund);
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
