import type { Stripe } from "./stripe.ts";

/** A saved card as the fan profile shows it (never the full number; Stripe keeps that). */
export type SavedCard = {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  /** "apple_pay" / "google_pay" when the card was saved from a wallet. */
  wallet: string | null;
  expired: boolean;
};

type Admin = {
  from: (table: string) => any;
};

/** A real, non-anonymous login can have saved cards; guest checkouts cannot. */
export function canSaveCards(user: { id?: string; email?: string | null; is_anonymous?: boolean } | null | undefined) {
  return Boolean(user?.id && user.email && !user.is_anonymous);
}

export function cardSummary(method: Stripe.PaymentMethod, now = new Date()): SavedCard | null {
  const card = method.card;
  if (method.type !== "card" || !card) return null;
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  return {
    id: method.id,
    brand: card.display_brand || card.brand || "card",
    last4: card.last4,
    expMonth: card.exp_month,
    expYear: card.exp_year,
    wallet: card.wallet?.type ?? null,
    expired: card.exp_year < year || (card.exp_year === year && card.exp_month < month),
  };
}

/** The payment method must belong to this fan's customer before it can be removed. */
export function ownsPaymentMethod(method: Pick<Stripe.PaymentMethod, "customer">, customerRef: string | null) {
  if (!customerRef) return false;
  const owner = typeof method.customer === "string" ? method.customer : method.customer?.id;
  return owner === customerRef;
}

/** The fan's Stripe Customer in this mode; created on first need when `create` is set. */
export async function fanCustomer(
  admin: Admin,
  client: Stripe,
  user: { id: string; email?: string | null },
  mode: "test" | "live",
  create: boolean,
): Promise<string | null> {
  const lookup = async () => {
    const { data, error } = await admin
      .from("ticketing_fan_payment_customers")
      .select("stripe_customer_ref")
      .eq("user_id", user.id)
      .eq("stripe_mode", mode)
      .maybeSingle();
    if (error) throw error;
    return (data?.stripe_customer_ref as string | undefined) ?? null;
  };
  const existing = await lookup();
  if (existing || !create) return existing;
  const customer = await client.customers.create(
    { email: user.email || undefined, metadata: { eventlink_user_id: user.id } },
    { idempotencyKey: `fan-customer-${mode}-${user.id}` },
  );
  const { error } = await admin
    .from("ticketing_fan_payment_customers")
    .upsert(
      { user_id: user.id, stripe_mode: mode, stripe_customer_ref: customer.id },
      { onConflict: "user_id,stripe_mode", ignoreDuplicates: true },
    );
  if (error) throw error;
  // Two requests at once: whichever row landed first is the fan's customer.
  return (await lookup()) ?? customer.id;
}
