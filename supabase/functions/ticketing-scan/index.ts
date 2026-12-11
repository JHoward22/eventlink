import { z } from "https://esm.sh/zod@4";
import {
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import { credentialKeyId, sha256, verifyCredential } from "../_shared/credentials.ts";
import { isEventLinkCredential } from "../_shared/externalTickets.ts";

// One door for every platform. The scanner sends exactly one of:
//   codeOrPayload     what the camera read: a signed EventLink credential, an Eventbrite barcode, or anything else
//                     (a Posh QR, say), which is kept in the scan log as evidence
//   ticketId          an EventLink ticket staff picked from the guest list (manual check-in)
//   externalTicketId  an imported Eventbrite or Posh guest staff picked from the guest list
// EventLink never writes anything back to Eventbrite or Posh.
const inputSchema = z
  .object({
    eventId: z.string().min(1),
    codeOrPayload: z.string().trim().min(1).max(4000).optional(),
    ticketId: z.string().uuid().optional(),
    externalTicketId: z.string().uuid().optional(),
    deviceId: z.string().uuid(),
    offline: z.boolean().default(false),
    clientEventRef: z.string().uuid(),
    occurredAt: z.string().datetime(),
    deviceSignature: z.string().min(40).max(500),
  })
  .refine(
    (input) =>
      [input.codeOrPayload, input.ticketId, input.externalTicketId].filter(Boolean).length === 1,
    { message: "Send one scanned code or one picked ticket" },
  );

const decodeSignature = (value: string) => {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4)), (char) =>
    char.charCodeAt(0),
  );
};

type Admin = ReturnType<typeof serviceClient>;

/** A verified EventLink QR credential → the ticket it admits (throws if forged, revoked or replaced). */
async function ticketFromCredential(admin: Admin, code: string) {
  const keyResponse = await admin
    .from("ticketing_credential_keys")
    .select("public_jwk,status,valid_from,valid_until")
    .eq("id", credentialKeyId(code))
    .maybeSingle();
  if (
    keyResponse.error ||
    !keyResponse.data ||
    !["active", "retired"].includes(keyResponse.data.status)
  ) {
    throw new Error("Ticket signing key is not trusted");
  }
  if (keyResponse.data.valid_until && new Date(keyResponse.data.valid_until) <= new Date())
    throw new Error("Ticket signing key expired");
  const credential = await verifyCredential(code, keyResponse.data.public_jwk as JsonWebKey);
  const ticket = await admin
    .from("ticketing_tickets")
    .select("credential_nonce_hash")
    .eq("id", credential.ticketId)
    .maybeSingle();
  if (
    ticket.error ||
    !ticket.data ||
    ticket.data.credential_nonce_hash !== (await sha256(credential.nonce))
  ) {
    throw new Error("Ticket credential has been revoked or replaced");
  }
  return credential.ticketId;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const admin = serviceClient();
    const occurred = new Date(input.occurredAt).getTime();
    if (occurred > Date.now() + 5 * 60 * 1000 || occurred < Date.now() - 7 * 24 * 60 * 60 * 1000)
      throw new Error("Scanner request timestamp is invalid");
    const device = await admin
      .from("ticketing_scanner_devices")
      .select("public_key_jwk,status,user_id")
      .eq("id", input.deviceId)
      .single();
    if (device.error || device.data.status !== "active" || device.data.user_id !== user.id)
      throw new Error("Scanner device is revoked");
    const deviceKey = await crypto.subtle.importKey(
      "jwk",
      device.data.public_key_jwk as JsonWebKey,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const devicePayload = `${input.deviceId}.${input.eventId}.${input.clientEventRef}.${input.occurredAt}`;
    const validDevice = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      deviceKey,
      decodeSignature(input.deviceSignature),
      new TextEncoder().encode(devicePayload),
    );
    if (!validDevice) throw new Error("Scanner device proof is invalid");

    // Work out what was presented. A code shaped like an EventLink credential must verify; it never
    // falls back to the plain-code path, so a forged credential is refused rather than logged as unknown.
    let ticketId: string | null = input.ticketId ?? null;
    let code: string | null = null;
    const method = input.codeOrPayload ? "scan" : "manual";
    if (input.codeOrPayload) {
      if (isEventLinkCredential(input.codeOrPayload))
        ticketId = await ticketFromCredential(admin, input.codeOrPayload);
      else code = input.codeOrPayload;
    }
    const scan = await admin.rpc("ticketing_accept_door_scan", {
      p_event: input.eventId,
      p_code: code,
      p_ticket: ticketId,
      p_external: input.externalTicketId ?? null,
      p_device: input.deviceId,
      p_actor: user.id,
      p_client_ref: input.clientEventRef,
      p_occurred_at: input.occurredAt,
      p_offline: input.offline,
      p_method: method,
    });
    if (scan.error) throw scan.error;
    const outcome = scan.data as Record<string, unknown>;
    const admittedTicket = typeof outcome.ticketId === "string" ? outcome.ticketId : null;
    if (!admittedTicket) return json(outcome);

    const detail = await admin
      .from("ticketing_tickets")
      .select("id,event_id,order_id,order_item_id,attendee_name,admission_number,status,issued_at")
      .eq("id", admittedTicket)
      .single();
    if (detail.error) throw detail.error;
    const item = await admin
      .from("ticketing_order_items")
      .select("product_snapshot")
      .eq("id", detail.data.order_item_id)
      .single();
    if (item.error) throw item.error;
    return json({
      ...outcome,
      ticket: {
        id: detail.data.id,
        eventId: detail.data.event_id,
        orderId: detail.data.order_id,
        attendeeName: detail.data.attendee_name,
        admissionNumber: detail.data.admission_number,
        status: detail.data.status,
        issuedAt: detail.data.issued_at,
        tierName: String(item.data.product_snapshot?.name || "Admission"),
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
});
