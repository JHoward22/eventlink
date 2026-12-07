import { z } from "https://esm.sh/zod@4";
import {
  corsHeaders,
  errorResponse,
  json,
  serviceClient,
} from "../_shared/http.ts";

const inputSchema = z.object({
  eventId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(32),
  email: z.string().email().optional().or(z.literal("")),
  guests: z.number().int().min(1).max(40),
  notes: z.string().max(1000).optional(),
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });
  try {
    const input = inputSchema.parse(await request.json());
    const admin = serviceClient();
    const { data: event, error } = await admin
      .from("ticketing_events")
      .select("organization_id,publication_status")
      .eq("event_id", input.eventId)
      .single();
    if (error || !event || event.publication_status !== "published")
      throw new Error("Event is not accepting inquiries");
    const insert = await admin.from("ticketing_vip_inquiries").insert({
      event_id: input.eventId,
      organization_id: event.organization_id,
      contact: {
        name: input.name,
        phone: input.phone,
        email: input.email || null,
      },
      guests: input.guests,
      notes: input.notes || "",
    });
    if (insert.error) throw insert.error;
    return json({ ok: true }, 201);
  } catch (error) {
    return errorResponse(error);
  }
});
