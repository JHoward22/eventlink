import { z } from "https://esm.sh/zod@4";
import { authenticatedUser, corsHeaders, errorResponse, json, serviceClient } from "../_shared/http.ts";
import { safeAppUrl, stripe, stripeConfigured, stripeErrorResponse, stripeKeyMode, withQuery } from "../_shared/stripe.ts";
import { canSaveCards, cardSummary, fanCustomer, ownsPaymentMethod } from "../_shared/fanPayments.ts";

/**
 * Fan profile › Payment methods. A signed-in fan sees the cards they saved at checkout, adds one on
 * Stripe's own page (we never handle card numbers), and removes cards. Cards live on one platform
 * Stripe Customer per fan (charges are destination charges, so they work for every organizer).
 */
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("add"), returnUrl: z.string().url().max(500) }),
  z.object({ action: z.literal("remove"), paymentMethodId: z.string().regex(/^pm_[A-Za-z0-9]+$/).max(100) }),
]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const user = await authenticatedUser(request);
    if (!canSaveCards(user)) return json({ error: "Sign in to your fan profile to manage payment methods." }, 403);
    const input = inputSchema.parse(await request.json());
    const mode = stripeKeyMode();
    if (!stripeConfigured() || !mode) {
      if (input.action === "list") return json({ available: false, methods: [] });
      return json({ error: "Card payments aren't set up yet." }, 503);
    }
    const admin = serviceClient();
    const client = stripe();

    if (input.action === "list") {
      const customer = await fanCustomer(admin, client, user, mode, false);
      if (!customer) return json({ available: true, methods: [] });
      const methods = await client.customers.listPaymentMethods(customer, { type: "card", limit: 20 });
      return json({
        available: true,
        methods: methods.data.map((m) => cardSummary(m)).filter(Boolean),
      });
    }

    if (input.action === "add") {
      const returnUrl = safeAppUrl(input.returnUrl, request);
      const customer = await fanCustomer(admin, client, user, mode, true);
      const session = await client.checkout.sessions.create({
        mode: "setup",
        currency: "usd",
        customer: customer!,
        payment_method_types: ["card"],
        // Shown again at checkout: the fan saved it on purpose from their profile.
        setup_intent_data: { metadata: { eventlink_user_id: user.id, source: "fan_profile" } },
        success_url: withQuery(returnUrl, "cards=saved"),
        cancel_url: withQuery(returnUrl, "cards=cancelled"),
      });
      return json({ redirectUrl: session.url });
    }

    // remove
    const customer = await fanCustomer(admin, client, user, mode, false);
    const method = await client.paymentMethods.retrieve(input.paymentMethodId);
    if (!ownsPaymentMethod(method, customer)) return json({ error: "That card isn't on your profile." }, 404);
    await client.paymentMethods.detach(method.id);
    return json({ removed: method.id });
  } catch (error) {
    return stripeErrorResponse(error) ?? errorResponse(error);
  }
});
