// Run: npx deno test --no-config --node-modules-dir=none --allow-env supabase/functions/_shared/
import { canSaveCards, cardSummary, fanCustomer, ownsPaymentMethod } from "./fanPayments.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const method = (patch: Record<string, unknown> = {}) =>
  ({
    id: "pm_1",
    type: "card",
    customer: "cus_A",
    card: { brand: "visa", display_brand: "visa", last4: "4242", exp_month: 3, exp_year: 2027, wallet: null },
    ...patch,
  }) as never;

Deno.test("only real logins can save cards", () => {
  assert(canSaveCards({ id: "u", email: "a@b.co" }), "a signed-in fan can save cards");
  assert(!canSaveCards({ id: "u", email: "a@b.co", is_anonymous: true }), "anonymous sessions can't");
  assert(!canSaveCards({ id: "u", email: null }), "a login without email can't");
  assert(!canSaveCards(null), "guests can't");
});

Deno.test("cards are summarised without the number, with expiry and wallet", () => {
  const card = cardSummary(method(), new Date(Date.UTC(2026, 11, 8)));
  assert(card && card.last4 === "4242" && card.brand === "visa" && !card.expired, "a valid card");
  const old = cardSummary(method(), new Date(Date.UTC(2027, 3, 1)));
  assert(old?.expired, "an expired card is marked");
  const sameMonth = cardSummary(method(), new Date(Date.UTC(2027, 2, 20)));
  assert(sameMonth && !sameMonth.expired, "a card is good through its expiry month");
  const wallet = cardSummary(
    method({ card: { brand: "mastercard", last4: "1111", exp_month: 1, exp_year: 2030, wallet: { type: "apple_pay" } } }),
  );
  assert(wallet?.wallet === "apple_pay" && wallet.brand === "mastercard", "wallet cards say so");
  assert(cardSummary(method({ type: "us_bank_account", card: null })) === null, "non-cards are skipped");
});

Deno.test("a fan can only remove their own cards", () => {
  assert(ownsPaymentMethod(method(), "cus_A"), "own card");
  assert(ownsPaymentMethod(method({ customer: { id: "cus_A" } }), "cus_A"), "expanded customer");
  assert(!ownsPaymentMethod(method(), "cus_B"), "someone else's card");
  assert(!ownsPaymentMethod(method({ customer: null }), "cus_A"), "a detached card");
  assert(!ownsPaymentMethod(method(), null), "a fan with no customer");
});

function fakeAdmin(rows: { user_id: string; stripe_mode: string; stripe_customer_ref: string }[]) {
  return {
    from: () => {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filters[column] = value;
          return query;
        },
        maybeSingle: async () => ({
          data: rows.find((r) => r.user_id === filters.user_id && r.stripe_mode === filters.stripe_mode) ?? null,
          error: null,
        }),
        upsert: async (row: { user_id: string; stripe_mode: string; stripe_customer_ref: string }) => {
          if (!rows.some((r) => r.user_id === row.user_id && r.stripe_mode === row.stripe_mode)) rows.push(row);
          return { error: null };
        },
      };
      return query;
    },
  };
}

Deno.test("each fan gets one customer per mode, created only when asked", async () => {
  const rows: { user_id: string; stripe_mode: string; stripe_customer_ref: string }[] = [];
  let created = 0;
  const client = {
    customers: {
      create: async (_params: unknown, options: { idempotencyKey: string }) => {
        created += 1;
        assert(options.idempotencyKey === "fan-customer-test-u1", "creation is idempotent per fan and mode");
        return { id: `cus_${created}` };
      },
    },
  } as never;
  const admin = fakeAdmin(rows);
  assert((await fanCustomer(admin, client, { id: "u1", email: "a@b.co" }, "test", false)) === null, "no customer yet");
  assert(created === 0, "looking doesn't create");
  assert((await fanCustomer(admin, client, { id: "u1", email: "a@b.co" }, "test", true)) === "cus_1", "created");
  assert((await fanCustomer(admin, client, { id: "u1", email: "a@b.co" }, "test", true)) === "cus_1", "reused");
  assert(Number(created) === 1, "only one customer was made");
});
