import { z } from "https://esm.sh/zod@4";
import {
  authenticatedUser,
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";
import { sha256 } from "../_shared/credentials.ts";

const inputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("enroll"),
    eventId: z.string().min(1),
    name: z.string().min(1).max(120),
    publicKeyJwk: z.record(z.string(), z.unknown()),
  }),
  z.object({
    action: z.literal("manifest"),
    eventId: z.string().min(1),
    deviceId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("reconcile"),
    eventId: z.string().min(1),
    deviceId: z.string().uuid(),
    manifestVersion: z.number().int().positive(),
    clientBatchRef: z.string().uuid(),
    acceptedCount: z.number().int().nonnegative(),
    conflictCount: z.number().int().nonnegative(),
  }),
  z.object({ action: z.literal("revoke"), deviceId: z.string().uuid() }),
]);

// One rule for who may scan an event, kept in the database (ticketing_actor_can_scan, 0088): managers,
// full-access and every-event door staff scan every event of their organization; chosen-event door
// staff scan the events a manager gave them. The scan itself (ticketing_accept_scan) checks the same.
async function access(admin: ReturnType<typeof serviceClient>, eventId: string, userId: string) {
  const event = await admin
    .from("ticketing_events")
    .select("organization_id")
    .eq("event_id", eventId)
    .single();
  if (event.error) throw event.error;
  const allowed = await admin.rpc("ticketing_actor_can_scan", {
    p_event: eventId,
    p_actor: userId,
  });
  if (allowed.error) throw allowed.error;
  if (allowed.data !== true) throw new Error("Access denied");
  return { organizationId: event.data.organization_id };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const admin = serviceClient();
    if (input.action === "enroll") {
      const allowed = await access(admin, input.eventId, user.id);
      const insert = await admin
        .from("ticketing_scanner_devices")
        .insert({
          organization_id: allowed.organizationId,
          user_id: user.id,
          name: input.name,
          public_key_jwk: input.publicKeyJwk,
        })
        .select("id")
        .single();
      if (insert.error) throw insert.error;
      return json({ deviceId: insert.data.id }, 201);
    }
    if (input.action === "manifest") {
      await access(admin, input.eventId, user.id);
      const device = await admin
        .from("ticketing_scanner_devices")
        .select("id,status,user_id")
        .eq("id", input.deviceId)
        .single();
      if (device.error || device.data.status !== "active" || device.data.user_id !== user.id)
        throw new Error("Scanner device is revoked");
      const settings = await admin
        .from("ticketing_events")
        .select("organization_id")
        .eq("event_id", input.eventId)
        .single();
      const gate = await admin
        .from("ticketing_settings")
        .select("door_enabled")
        .eq("organization_id", settings.data!.organization_id)
        .single();
      if (!gate.data?.door_enabled) throw new Error("Door operations are disabled");
      const [tickets, keys, externalTickets] = await Promise.all([
        admin
          .from("ticketing_tickets")
          .select(
            "id,status,credential_nonce_hash,ticketing_order_items(ticketing_products(ticketing_product_entitlements(quantity,ticketing_entitlements(code,name,entitlement_kind))))",
          )
          .eq("event_id", input.eventId),
        admin
          .from("ticketing_credential_keys")
          .select("id,public_jwk,status,valid_from,valid_until")
          .in("status", ["active", "retired"]),
        // Imported Eventbrite/Posh tickets with a code: barcode hashes and admissions left, for offline scans.
        admin.rpc("ticketing_external_manifest", { p_event: input.eventId }),
      ]);
      if (tickets.error) throw tickets.error;
      if (keys.error) throw keys.error;
      if (externalTickets.error) throw externalTickets.error;
      const latest = await admin
        .from("ticketing_manifests")
        .select("version")
        .eq("event_id", input.eventId)
        .eq("device_id", input.deviceId)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latest.error) throw latest.error;
      const version = (latest.data?.version || 0) + 1;
      const payload = {
        eventId: input.eventId,
        deviceId: input.deviceId,
        version,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
        tickets: tickets.data,
        externalTickets: externalTickets.data ?? [],
        keys: keys.data,
      };
      const manifest = await admin.from("ticketing_manifests").insert({
        event_id: input.eventId,
        device_id: input.deviceId,
        version,
        payload_hash: await sha256(JSON.stringify(payload)),
        expires_at: payload.expiresAt,
      });
      if (manifest.error) throw manifest.error;
      await admin
        .from("ticketing_scanner_devices")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", input.deviceId);
      return json(payload);
    }
    if (input.action === "reconcile") {
      await access(admin, input.eventId, user.id);
      const device = await admin
        .from("ticketing_scanner_devices")
        .select("id,user_id,status")
        .eq("id", input.deviceId)
        .single();
      if (device.error || device.data.user_id !== user.id || device.data.status !== "active")
        throw new Error("Scanner device is revoked");
      const existing = await admin
        .from("ticketing_reconciliation_batches")
        .select("id")
        .eq("device_id", input.deviceId)
        .eq("client_batch_ref", input.clientBatchRef)
        .maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) return json({ batchId: existing.data.id, idempotent: true });
      const batch = await admin
        .from("ticketing_reconciliation_batches")
        .insert({
          event_id: input.eventId,
          device_id: input.deviceId,
          created_by: user.id,
          client_batch_ref: input.clientBatchRef,
          manifest_version: input.manifestVersion,
          accepted_count: input.acceptedCount,
          conflict_count: input.conflictCount,
        })
        .select("id")
        .single();
      if (batch.error) throw batch.error;
      return json({ batchId: batch.data.id, idempotent: false }, 201);
    }
    const device = await admin
      .from("ticketing_scanner_devices")
      .select("organization_id,user_id")
      .eq("id", input.deviceId)
      .single();
    if (device.error) throw device.error;
    const membership = await admin
      .from("organization_memberships")
      .select("role,active,status")
      .eq("organization_id", device.data.organization_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (
      !membership.data?.active ||
      membership.data.status !== "active" ||
      !["owner_admin", "manager_producer"].includes(membership.data.role)
    )
      throw new Error("Access denied");
    const revoke = await admin
      .from("ticketing_scanner_devices")
      .update({ status: "revoked", revoked_at: new Date().toISOString(), revoked_by: user.id })
      .eq("id", input.deviceId);
    if (revoke.error) throw revoke.error;
    const manifests = await admin
      .from("ticketing_manifests")
      .update({ revoked_at: new Date().toISOString() })
      .eq("device_id", input.deviceId)
      .is("revoked_at", null);
    if (manifests.error) throw manifests.error;
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
});
