import { z } from "https://esm.sh/zod@4";
import {
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import { credentialKeyId, sha256, verifyCredential } from "../_shared/credentials.ts";

const inputSchema = z.object({
  eventId: z.string().min(1),
  codeOrPayload: z.string().min(40).max(4000),
  deviceId: z.string().uuid(),
  offline: z.boolean().default(false),
  clientEventRef: z.string().uuid(),
  occurredAt: z.string().datetime(),
  deviceSignature: z.string().min(40).max(500),
});

const decodeSignature = (value: string) => {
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
    const keyId = credentialKeyId(input.codeOrPayload);
    const keyResponse = await admin
      .from("ticketing_credential_keys")
      .select("public_jwk,status,valid_from,valid_until")
      .eq("id", keyId)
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
    const credential = await verifyCredential(
      input.codeOrPayload,
      keyResponse.data.public_jwk as JsonWebKey,
    );
    if (credential.eventId !== input.eventId) {
      return json({ result: "wrong_event", ticketId: credential.ticketId });
    }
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
    const scan = await admin.rpc("ticketing_accept_scan", {
      p_event: input.eventId,
      p_ticket: credential.ticketId,
      p_device: input.deviceId,
      p_actor: user.id,
      p_client_event_ref: input.clientEventRef,
      p_occurred_at: input.occurredAt,
      p_offline: input.offline,
    });
    if (scan.error) throw scan.error;
    const detail = await admin
      .from("ticketing_tickets")
      .select("id,event_id,order_id,order_item_id,attendee_name,admission_number,status,issued_at")
      .eq("id", credential.ticketId)
      .single();
    if (detail.error) throw detail.error;
    const item = await admin
      .from("ticketing_order_items")
      .select("product_snapshot")
      .eq("id", detail.data.order_item_id)
      .single();
    if (item.error) throw item.error;
    return json({
      ...scan.data,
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
