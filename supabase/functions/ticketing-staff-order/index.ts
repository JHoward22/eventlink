import { z } from 'https://esm.sh/zod@4';
import { authenticatedClient, authenticatedUser, corsHeaders, errorResponse, json, serviceClient } from '../_shared/http.ts';
import { publicPart, sha256, signCredential } from '../_shared/credentials.ts';

const inputSchema = z.object({
  eventId: z.string().min(1), productId: z.string().uuid(), quantity: z.number().int().min(1).max(100),
  customer: z.object({ name: z.string().min(1).max(200), phone: z.string().max(50).default(''), email: z.string().email().optional() }),
  unitPriceMinor: z.number().int().min(0), isComp: z.boolean(), idempotencyKey: z.string().min(16).max(200)
});

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    await authenticatedUser(request);
    const input = inputSchema.parse(await request.json());
    const client = authenticatedClient(request);
    const issued = await client.rpc('ticketing_issue_staff_order', {
      p_event: input.eventId, p_product: input.productId, p_quantity: input.quantity,
      p_customer: input.customer, p_unit_price_minor: input.unitPriceMinor,
      p_is_comp: input.isComp, p_idempotency_key: input.idempotencyKey
    });
    if (issued.error) throw issued.error;
    const result = z.object({
      orderId: z.string().uuid(), status: z.string(), idempotent: z.boolean(),
      tickets: z.array(z.object({
        id: z.string().uuid(), eventId: z.string(), status: z.string(), admissionNumber: z.coerce.number(),
        attendeeName: z.string(), issuedAt: z.string()
      }))
    }).parse(issued.data);
    const privateJwk = JSON.parse(Deno.env.get('TICKETING_CREDENTIAL_PRIVATE_JWK') || '') as JsonWebKey;
    const keyId = Deno.env.get('TICKETING_CREDENTIAL_KEY_ID') || '';
    if (!keyId || !privateJwk.d) throw new Error('Ticket credential signing is not configured');
    const admin = serviceClient();
    await admin.from('ticketing_credential_keys').upsert({
      id: keyId, public_jwk: publicPart(privateJwk), algorithm: 'ES256', status: 'active'
    });
    const now = Math.floor(Date.now() / 1000);
    const tickets = [];
    for (const ticket of result.tickets) {
      const existing = await admin.from('ticketing_tickets').select('credential_payload').eq('id', ticket.id).single();
      if (existing.error) throw existing.error;
      let credential = existing.data.credential_payload as string | null;
      if (!credential) {
        const nonce = crypto.randomUUID();
        const proposed = await signCredential({
          v: 1, kid: keyId, eventId: ticket.eventId, ticketId: ticket.id,
          nonce, iat: now, exp: now + 60 * 60 * 24 * 180
        }, privateJwk);
        const update = await admin.from('ticketing_tickets').update({
          credential_nonce_hash: await sha256(nonce), credential_payload: proposed
        }).eq('id', ticket.id).is('credential_payload', null).select('credential_payload').maybeSingle();
        if (update.error) throw update.error;
        if (update.data?.credential_payload) credential = update.data.credential_payload;
        else {
          const raced = await admin.from('ticketing_tickets').select('credential_payload').eq('id', ticket.id).single();
          if (raced.error || !raced.data.credential_payload) throw raced.error || new Error('Credential issuance failed');
          credential = raced.data.credential_payload;
        }
      }
      tickets.push({ ...ticket, credential });
    }
    return json({ ...result, tickets });
  } catch (error) { return errorResponse(error); }
});
