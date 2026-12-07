import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { z } from 'https://esm.sh/zod@4';
import { authenticatedUser, corsHeaders, errorResponse, json } from '../_shared/http.ts';

const policySchema = z.object({
  cancellation: z.string().trim().min(1), reschedule: z.string().trim().min(1),
  refund: z.string().trim().min(1), transfer: z.string().trim().min(1),
  reentry: z.string().trim().min(1), age: z.string().trim().min(1),
  accessibility: z.string().trim().min(1), feeTaxDisplay: z.string().trim().min(1),
  delivery: z.string().trim().min(1)
});
const inputSchema = z.object({
  action: z.literal('update'),
  event: z.object({
    id: z.string().min(1), image: z.string().max(2048), description: z.string().max(10000).optional(),
    status: z.enum(['Draft', 'Live', 'Ended']), ticketingVersion: z.number().int().min(0),
    publicSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), ticketingPolicy: policySchema,
    salesStartAt: z.string().datetime().optional(), salesEndAt: z.string().datetime().optional(),
    tiers: z.array(z.object({
      id: z.string(), name: z.string().trim().min(1).max(180), price: z.number().min(0),
      quantity: z.number().int().min(0), sold: z.number().int().min(0), inventoryPoolId: z.string().uuid().optional(),
      purchaseLimit: z.number().int().min(1).max(100).optional(), admissionCount: z.number().int().min(1).max(100).optional(),
      releaseName: z.string().trim().min(1).max(180).optional(), releaseSequence: z.number().int().min(1).optional(),
      releaseStartAt: z.string().datetime().optional(), releaseEndAt: z.string().datetime().optional(),
      releaseLimit: z.number().int().min(0).optional(),
      kind: z.enum(['admission','rsvp','table','deposit','comp','walk_up','addon','bundle']).optional(),
      visibility: z.enum(['public','code','staff','hidden']).optional(), zone: z.string().max(120).optional(),
      description: z.string().max(2000).optional(), accessibility: z.boolean().optional(),
      entitlements: z.array(z.object({
        code: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(180),
        kind: z.enum(['admission','early_entry','skip_line','meet_greet','vip_area','open_bar','merchandise','chair','parking','accessibility','other']),
        quantity: z.number().int().min(1).max(100)
      })).max(30).optional(),
      reservedUnits: z.array(z.object({
        label: z.string().trim().min(1).max(120), partySize: z.number().int().min(1).max(100)
      })).max(200).optional()
    })).min(1).max(100),
    promoCodes: z.array(z.object({
      code: z.string().trim().min(3).max(40), codeKind: z.enum(['discount','access']).optional(),
      discountType: z.enum(['percent','fixed']), value: z.number().min(0), maxUsage: z.number().int().min(1).optional(),
      validFrom: z.string().datetime().optional(), validUntil: z.string().datetime().optional(), active: z.boolean().optional()
    })).max(100).optional()
  })
});

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    await authenticatedUser(request);
    const { event } = inputSchema.parse(await request.json());
    const authorization = request.headers.get('Authorization');
    if (!authorization) throw new Error('Authentication required');
    const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false }
    });
    const { data, error } = await client.rpc('ticketing_save_event_setup', {
      p_event: event.id,
      p_expected_version: event.ticketingVersion,
      p_config: {
        publicSlug: event.publicSlug,
        artworkUrl: event.image,
        description: event.description || '',
        salesStartAt: event.salesStartAt,
        salesEndAt: event.salesEndAt
      },
      p_policy: event.ticketingPolicy,
      p_products: event.tiers.map((tier) => ({
        id: tier.id,
        name: tier.name,
        price: tier.price,
        quantity: tier.quantity,
        inventoryPoolId: tier.inventoryPoolId,
        kind: tier.kind || 'admission',
        visibility: tier.visibility || 'public',
        zone: tier.zone || '',
        description: tier.description || '',
        accessibility: tier.accessibility || false,
        admissionCount: tier.admissionCount ?? 1,
        purchaseLimit: tier.purchaseLimit || 8,
        releaseName: tier.releaseName || tier.name,
        releaseSequence: tier.releaseSequence,
        saleStartAt: tier.releaseStartAt,
        saleEndAt: tier.releaseEndAt,
        releaseLimit: tier.releaseLimit,
        entitlements: tier.entitlements || [],
        reservedUnits: tier.reservedUnits || []
      })),
      p_codes: event.promoCodes || [],
      p_publish: event.status === 'Live'
    });
    if (error) throw error;
    return json(data);
  } catch (error) {
    return errorResponse(error);
  }
});
