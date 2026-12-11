import { z } from "https://esm.sh/zod@4";
import {
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";

// Undo a check-in: an EventLink ticket (ticketId) or one admission of an imported guest (externalTicketId).
const inputSchema = z
  .object({
    ticketId: z.string().uuid().optional(),
    externalTicketId: z.string().uuid().optional(),
    eventId: z.string().min(1),
    deviceId: z.string().uuid(),
    clientEventRef: z.string().uuid(),
    occurredAt: z.string().datetime(),
    deviceSignature: z.string().min(40).max(500),
  })
  .refine((input) => Boolean(input.ticketId) !== Boolean(input.externalTicketId), {
    message: "Send one ticket to undo",
  });

const decode = (value: string) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4)), (char) =>
    char.charCodeAt(0),
  );
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const occurred = new Date(input.occurredAt).getTime();
    if (occurred > Date.now() + 5 * 60 * 1000 || occurred < Date.now() - 24 * 60 * 60 * 1000)
      throw new Error("Reversal timestamp is invalid");
    const admin = serviceClient();
    const device = await admin
      .from("ticketing_scanner_devices")
      .select("public_key_jwk,status,user_id")
      .eq("id", input.deviceId)
      .single();
    if (device.error || device.data.status !== "active" || device.data.user_id !== user.id)
      throw new Error("Scanner device is revoked");
    const key = await crypto.subtle.importKey(
      "jwk",
      device.data.public_key_jwk as JsonWebKey,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const payload = `${input.deviceId}.${input.eventId}.${input.clientEventRef}.${input.occurredAt}`;
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      decode(input.deviceSignature),
      new TextEncoder().encode(payload),
    );
    if (!valid) throw new Error("Scanner device proof is invalid");
    const reversal = input.externalTicketId
      ? await admin.rpc("ticketing_reverse_external_scan", {
          p_external: input.externalTicketId,
          p_device: input.deviceId,
          p_actor: user.id,
          p_client_ref: input.clientEventRef,
          p_occurred_at: input.occurredAt,
        })
      : await admin.rpc("ticketing_reverse_scan", {
          p_ticket: input.ticketId,
          p_device: input.deviceId,
          p_actor: user.id,
          p_client_event_ref: input.clientEventRef,
          p_occurred_at: input.occurredAt,
        });
    if (reversal.error) throw reversal.error;
    return json(reversal.data);
  } catch (error) {
    return errorResponse(error);
  }
});
