import { z } from 'https://esm.sh/zod@4';
import { authenticatedClient, authenticatedUser, errorResponse, json, serviceClient, corsHeaders } from '../_shared/http.ts';
import { publicPart, sha256, signCredential } from '../_shared/credentials.ts';

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { token, claim } = z.object({
      token: z.string().min(32).max(256), claim: z.boolean().default(false)
    }).parse(await request.json());
    if (claim) {
      await authenticatedUser(request);
      const claimed = await authenticatedClient(request).rpc('ticketing_claim_order', { p_token: token });
      if (claimed.error) throw claimed.error;
    }
    const privateJwk = JSON.parse(Deno.env.get('TICKETING_CREDENTIAL_PRIVATE_JWK') || '') as JsonWebKey;
    const keyId = Deno.env.get('TICKETING_CREDENTIAL_KEY_ID') || '';
    if (!keyId || !privateJwk.d) throw new Error('Ticket credential signing is not configured');
    const admin = serviceClient();
    const retrieval = await admin.rpc('ticketing_retrieve_order', { p_token: token });
    if (retrieval.error || !retrieval.data) throw new Error('Pass retrieval link is invalid or expired');
    const payload = z.object({
      order: z.object({ id: z.string(), eventId: z.string() }).passthrough(),
      tickets: z.array(z.object({ id: z.string(), eventId: z.string() }).passthrough())
    }).parse(retrieval.data);
    await admin.from('ticketing_credential_keys').upsert({
      id: keyId, public_jwk: publicPart(privateJwk), algorithm: 'ES256', status: 'active'
    });
    const now = Math.floor(Date.now() / 1000);
    const tickets = [];
    for (const ticket of payload.tickets) {
      const existing = await admin.from('ticketing_tickets').select('credential_payload').eq('id', ticket.id).single();
      if (existing.error) throw existing.error;
      if (existing.data.credential_payload) {
        tickets.push({ ...ticket, credential: existing.data.credential_payload });
        continue;
      }
      const nonce = crypto.randomUUID();
      const credential = await signCredential({
        v: 1, kid: keyId, eventId: ticket.eventId, ticketId: ticket.id,
        nonce, iat: now, exp: now + 60 * 60 * 24 * 180
      }, privateJwk);
      const update = await admin.from('ticketing_tickets').update({
        credential_nonce_hash: await sha256(nonce), credential_payload: credential
      }).eq('id', ticket.id).is('credential_payload', null).select('credential_payload').maybeSingle();
      if (update.error) throw update.error;
      if (update.data?.credential_payload) tickets.push({ ...ticket, credential: update.data.credential_payload });
      else {
        const raced = await admin.from('ticketing_tickets').select('credential_payload').eq('id', ticket.id).single();
        if (raced.error || !raced.data.credential_payload) throw raced.error || new Error('Credential issuance failed');
        tickets.push({ ...ticket, credential: raced.data.credential_payload });
      }
    }
    return json({ ...payload, tickets });
  } catch (error) {
    return errorResponse(error);
  }
});
