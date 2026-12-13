import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  Banknote,
  CheckCircle2,
  ExternalLink,
  Landmark,
  RefreshCcw,
  Search,
  X,
} from "lucide-react";
import type {
  CancellationRequest,
  Event,
  FinanceOverview,
  FinanceSummary,
  Order,
  PayoutRecord,
  RefundOrderInput,
  TicketRecord,
} from "../types";
import { getTicketingService } from "../services";
import {
  Button,
  Card,
  MobileHeader,
  MobileScreen,
  RevealStack,
  StickySectionHeader,
} from "./MobileShell";
import { RefundSheet, isRefundable } from "./RefundSheet";
import { HelpButton } from "./HelpButton";
import { DisputesCard, PerTicketCard, RecentOrdersCard } from "./FinanceSplit";
import { instantPayoutFeeMinor, toMinor } from "../fees";
import { formatDay, formatEventDate } from "../dates";

const money = (value: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);

const RANGES = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "all", label: "All time", days: 0 },
] as const;

const PAYOUT_STATUS: Record<PayoutRecord["status"], { label: string; tone: string }> = {
  pending: { label: "Pending", tone: "text-[#F5A524]" },
  in_transit: { label: "On the way", tone: "text-sky-300" },
  paid: { label: "Paid", tone: "text-emerald-300" },
  failed: { label: "Failed", tone: "text-red-300" },
  canceled: { label: "Canceled", tone: "text-white/40" },
};

export function FinancesView({
  events,
  orders,
  tickets,
  cancellationRequests,
  onRefundOrder,
  onResolveCancellation,
  showToast,
  bottomNav,
  onBack,
}: {
  events: Event[];
  orders: Order[];
  tickets: TicketRecord[];
  cancellationRequests: CancellationRequest[];
  onRefundOrder: (input: RefundOrderInput) => Promise<{ status: string }>;
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  showToast: (message: string) => void;
  bottomNav?: React.ReactNode;
  onBack?: () => void;
}) {
  const service = useMemo(() => getTicketingService(), []);
  const [overview, setOverview] = useState<FinanceOverview | null>(null);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30d");
  const [eventId, setEventId] = useState("");
  const [linking, setLinking] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [refunding, setRefunding] = useState<{
    order: Order;
    requestId?: string;
    reason?: string;
  } | null>(null);
  const [orderQuery, setOrderQuery] = useState("");
  const [declining, setDeclining] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await service.getFinanceOverview());
      setLoadError(null);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Couldn't load your balance.");
    }
  }, [service]);

  useEffect(() => {
    void loadOverview();
    // Coming back from Stripe onboarding: drop the marker so a refresh doesn't repeat it.
    const params = new URLSearchParams(window.location.search);
    if (params.has("onboarding")) {
      params.delete("onboarding");
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}`,
      );
    }
  }, [loadOverview]);

  useEffect(() => {
    const days = RANGES.find((r) => r.id === range)?.days || 0;
    const from = days ? new Date(Date.now() - days * 86400000).toISOString() : undefined;
    let cancelled = false;
    service
      .getFinanceSummary({ from, eventId: eventId || undefined })
      .then((result) => !cancelled && setSummary(result))
      .catch(() => !cancelled && setSummary(null));
    return () => {
      cancelled = true;
    };
  }, [service, range, eventId, orders]);

  const openStripe = async (kind: "onboard" | "manage") => {
    setLinking(true);
    try {
      const url =
        kind === "onboard"
          ? await service.startPayoutOnboarding()
          : await service.openPayoutDashboard();
      if (kind === "onboard") window.location.assign(url);
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't open Stripe.");
    } finally {
      setLinking(false);
    }
  };

  const refund = async (input: RefundOrderInput) => {
    const result = await onRefundOrder(input);
    void loadOverview();
    return result;
  };

  const currency = overview?.balance.currency || "USD";
  const account = overview?.account;
  const openRequests = cancellationRequests.filter((r) => r.status === "requested");
  const matches = orderQuery.trim()
    ? orders
        .filter((o) =>
          `${o.id} ${o.customerName} ${o.customerEmail} ${o.eventName}`
            .toLowerCase()
            .includes(orderQuery.trim().toLowerCase()),
        )
        .slice(0, 8)
    : [];

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Finances"
          subtitle="Balance, withdrawals and refunds"
          onBack={onBack}
          rightAction={
            <button
              type="button"
              aria-label="Refresh"
              onClick={() => void loadOverview()}
              className="grid size-10 place-items-center rounded-full text-white/60 hover:text-white"
            >
              <RefreshCcw size={17} />
            </button>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <RevealStack className="max-w-[760px] space-y-5">
        {loadError && (
          <div
            className="flex items-start gap-2 rounded-2xl border border-red-400/20 bg-red-500/10 p-4 text-[13px] text-red-200"
            role="alert"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {overview && (
          <AccountBanner
            overview={overview}
            linking={linking}
            onConnect={() => void openStripe("onboard")}
            onManage={() => void openStripe("manage")}
          />
        )}

        <Card className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[12px] text-[#8C92A0]">Available to withdraw</p>
              <p className="mt-1 text-[26px] font-bold tabular-nums text-[#F0F1F5]">
                {overview ? money(overview.balance.available, currency) : "—"}
              </p>
            </div>
            <div>
              <p className="text-[12px] text-[#8C92A0]">On the way</p>
              <p className="mt-1 text-[26px] font-bold tabular-nums text-[#8C92A0]">
                {overview ? money(overview.balance.pending, currency) : "—"}
              </p>
              <p className="text-[11px] text-[#676C7A]">
                Recent sales settle in about 2 business days.
              </p>
            </div>
          </div>
          {overview && !overview.payoutsInEventLink ? (
            <p className="text-[12px] text-[#8C92A0]">
              Your Stripe account pays out on its own schedule. Open Manage to change it or
              withdraw.
            </p>
          ) : (
            <Button
              variant="gold"
              className="co-action-gold w-full"
              disabled={!overview || overview.balance.available <= 0 || !account?.payoutsEnabled}
              onClick={() => setWithdrawOpen(true)}
            >
              <ArrowDownToLine size={16} /> Withdraw
            </Button>
          )}
          {overview && !account?.payoutsEnabled && account?.status !== "not_connected" && (
            <p className="text-[11px] text-[#8C92A0]">
              Withdrawals open once Stripe finishes verifying your account.
            </p>
          )}
        </Card>

        <section className="space-y-3">
          <StickySectionHeader
            label="Earnings"
            right={
              <div className="flex gap-2">
                <select
                  aria-label="Period"
                  value={range}
                  onChange={(e) => setRange(e.target.value as typeof range)}
                  className="co-input min-h-9 py-1.5 text-[12px]"
                >
                  {RANGES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Event"
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                  className="co-input min-h-9 max-w-[180px] py-1.5 text-[12px]"
                >
                  <option value="">All events</option>
                  {events
                    .filter((e) => !e.isTemplate)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </select>
              </div>
            }
          />
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { label: "Ticket sales", value: summary?.gross },
              { label: "Refunds", value: summary ? -summary.refunds : undefined },
              { label: "Net to you", value: summary?.net, strong: true },
            ].map((m) => (
              <Card key={m.label} className="!p-3.5">
                <p className="text-[11px] text-[#8C92A0]">{m.label}</p>
                <p
                  className={`mt-1 text-[17px] font-bold tabular-nums ${m.strong ? "text-[#34D399]" : "text-[#F0F1F5]"}`}
                >
                  {m.value == null ? "—" : money(m.value, currency)}
                </p>
              </Card>
            ))}
          </div>
          {summary && (
            <p className="text-[11px] text-[#676C7A]">
              {summary.orders} paid orders. Buyers also paid {money(summary.fees, currency)} in
              service fees on top of the ticket price; that isn't taken from your sales. Of that,
              EventLink's fee was {money(summary.eventLinkFees, currency)} and Stripe's card fees
              were about {money(summary.stripeFees, currency)}; the rest of the service fee is
              yours.
              {summary.disputed
                ? ` ${summary.disputed} order${summary.disputed === 1 ? " is" : "s are"} disputed.`
                : ""}
            </p>
          )}
        </section>

        <section className="space-y-3">
          <StickySectionHeader label="Fees" />
          {overview && <PerTicketCard overview={overview} />}
          {summary && <RecentOrdersCard summary={summary} currency={currency} />}
        </section>

        <DisputesCard showToast={showToast} />

        <section className="space-y-3">
          <StickySectionHeader label="Refunds" />
          <HelpButton title="Refunds" label="How refunds work">
            <p>Buyers get back what they paid, service fee included.</p>
            <p>
              Refunds come out of your Stripe balance (card sales are paid into your own Stripe
              account). EventLink keeps its fee, so your balance covers that part.
            </p>
            <p>
              Refund a whole order, chosen tickets or a custom amount. Refunded tickets stop working
              at the door.
            </p>
          </HelpButton>

          {openRequests.length > 0 && (
            <Card className="space-y-2.5">
              <p className="text-[13px] font-semibold text-[#F0F1F5]">
                Waiting on you ({openRequests.length})
              </p>
              {openRequests.map((request) => {
                const order = orders.find((o) => o.id === request.orderId);
                return (
                  <div
                    key={request.id}
                    className="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#0B0C10] p-3 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-[#F0F1F5]">
                        {order
                          ? `${order.customerName} · ${money(order.total, currency)}`
                          : `Order ${request.orderId.slice(0, 8)}`}
                      </p>
                      <p className="truncate text-[11px] text-[#8C92A0]">
                        {order?.eventName ? `${order.eventName} · ` : ""}“
                        {request.reason || "No reason given"}”
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        disabled={declining === request.id}
                        onClick={async () => {
                          setDeclining(request.id);
                          try {
                            await onResolveCancellation(request.id, false, "Declined by organizer");
                            showToast("Request declined.");
                          } catch (cause) {
                            showToast(cause instanceof Error ? cause.message : "Couldn't decline.");
                          } finally {
                            setDeclining(null);
                          }
                        }}
                      >
                        Decline
                      </Button>
                      <Button
                        variant="gold"
                        onClick={async () => {
                          if (order && isRefundable(order)) {
                            setRefunding({
                              order,
                              requestId: request.id,
                              reason: request.reason || "Buyer asked to cancel",
                            });
                            return;
                          }
                          try {
                            await onResolveCancellation(request.id, true, "Approved by organizer");
                            showToast("Cancelled. Nothing to refund on this order.");
                          } catch (cause) {
                            showToast(cause instanceof Error ? cause.message : "Couldn't approve.");
                          }
                        }}
                      >
                        Approve & refund
                      </Button>
                    </div>
                  </div>
                );
              })}
            </Card>
          )}

          <Card className="space-y-2.5">
            <p className="text-[13px] font-semibold text-[#F0F1F5]">Refund an order</p>
            <label className="relative block">
              <span className="sr-only">Find an order</span>
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6F7583]"
              />
              <input
                value={orderQuery}
                onChange={(e) => setOrderQuery(e.target.value)}
                placeholder="Buyer name, email or order number"
                className="co-input min-h-11 pl-10"
              />
            </label>
            {matches.map((order) => (
              <div
                key={order.id}
                className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0B0C10] px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-[#F0F1F5]">
                    {order.customerName}
                  </p>
                  <p className="truncate text-[11px] text-[#8C92A0]">
                    {order.eventName} · {money(order.total, currency)}
                    {order.refundedAmount
                      ? ` · ${money(order.refundedAmount, currency)} refunded`
                      : ""}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  className="text-xs"
                  disabled={!isRefundable(order)}
                  onClick={() => setRefunding({ order })}
                >
                  {isRefundable(order)
                    ? "Refund"
                    : order.paymentStatus === "free"
                      ? "Free"
                      : "Refunded"}
                </Button>
              </div>
            ))}
            {orderQuery.trim() && matches.length === 0 && (
              <p className="text-[12px] text-[#8C92A0]">No orders match.</p>
            )}
          </Card>
        </section>

        <section className="space-y-3">
          <StickySectionHeader label="Payout history" />
          {!overview || overview.payouts.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-[12px] text-[#8C92A0]">
              No withdrawals yet.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
              {overview.payouts.map((payout) => (
                <div key={payout.id} className="flex items-center gap-3 px-4 py-3">
                  <Banknote size={16} className="shrink-0 text-white/30" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold tabular-nums text-[#F0F1F5]">
                      {money(payout.amount, payout.currency)}
                    </p>
                    <p className="text-[11px] text-[#8C92A0]">
                      {formatDay(payout.createdAt)} ·{" "}
                      {payout.method === "instant" ? "Instant" : "Standard"}
                      {payout.arrivalDate
                        ? ` · arrives ${formatEventDate(payout.arrivalDate)}`
                        : ""}
                    </p>
                    {payout.failureMessage && (
                      <p className="text-[11px] text-red-300">{payout.failureMessage}</p>
                    )}
                  </div>
                  <span className={`text-[11px] font-bold ${PAYOUT_STATUS[payout.status].tone}`}>
                    {PAYOUT_STATUS[payout.status].label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </RevealStack>

      {withdrawOpen && overview && (
        <WithdrawSheet
          overview={overview}
          onClose={() => setWithdrawOpen(false)}
          onWithdraw={async (amount, method) => {
            const next = await service.requestPayout({ amount, method });
            setOverview(next);
            showToast(
              method === "instant"
                ? `${money(amount, currency)} is on its way now.`
                : `${money(amount, currency)} will arrive in 1 to 2 business days.`,
            );
          }}
        />
      )}
      {refunding && (
        <RefundSheet
          order={refunding.order}
          tickets={tickets}
          requestId={refunding.requestId}
          initialReason={refunding.reason}
          onSubmit={refund}
          onClose={() => setRefunding(null)}
        />
      )}
    </MobileScreen>
  );
}

function AccountBanner({
  overview,
  linking,
  onConnect,
  onManage,
}: {
  overview: FinanceOverview;
  linking: boolean;
  onConnect: () => void;
  onManage: () => void;
}) {
  const { account } = overview;
  if (!overview.configured || overview.stripeMode === "off") {
    return (
      <div className="rounded-2xl border border-white/[0.08] bg-[#111] p-4">
        <p className="text-[14px] font-bold text-white">Card payments aren't switched on yet</p>
        <p className="mt-1 text-[12px] leading-relaxed text-white/45">
          Free and door sales work now. Once the platform owner turns on Stripe, you'll connect a
          bank account here to sell paid tickets and withdraw.
        </p>
      </div>
    );
  }
  if (account.status === "not_connected") {
    return (
      <div className="rounded-2xl border border-[#F5A524]/25 bg-[#F5A524]/[0.06] p-4">
        <div className="flex items-start gap-3">
          <Landmark size={20} className="mt-0.5 shrink-0 text-[#F5A524]" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-white">Connect Stripe to get paid</p>
            <p className="mt-1 text-[12px] leading-relaxed text-white/50">
              Stripe holds your ticket money and pays it to your bank. It takes a few minutes:
              business details, ID and a bank account.
            </p>
            <Button variant="gold" className="mt-3" disabled={linking} onClick={onConnect}>
              {linking ? "Opening Stripe…" : "Connect payout account"}
            </Button>
          </div>
        </div>
      </div>
    );
  }
  if (account.status === "onboarding" || account.status === "restricted") {
    return (
      <div className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-300" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-bold text-white">
              {account.status === "onboarding" ? "Finish setting up payouts" : "Payouts are paused"}
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-white/50">
              {account.disabledReason
                ? `Stripe says: ${account.disabledReason.replaceAll("_", " ")}.`
                : "Stripe needs a few more details before it can pay you."}
              {account.requirementsDue.length
                ? ` Still needed: ${account.requirementsDue
                    .slice(0, 4)
                    .map((r) => r.replaceAll("_", " ").replaceAll(".", " "))
                    .join(", ")}.`
                : ""}
            </p>
            <Button variant="gold" className="mt-3" disabled={linking} onClick={onConnect}>
              {linking ? "Opening Stripe…" : "Continue in Stripe"}
            </Button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4">
      <CheckCircle2 size={20} className="shrink-0 text-emerald-300" />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-bold text-white">Payouts on</p>
        <p className="text-[12px] text-white/50">
          {account.bankName ? `${account.bankName} ` : "Bank "}
          {account.bankLast4 ? `••${account.bankLast4}` : ""}
          {overview.stripeMode === "test" ? " · Test mode" : ""}
        </p>
      </div>
      <button
        type="button"
        disabled={linking}
        onClick={onManage}
        className="flex items-center gap-1 text-[12px] font-semibold text-[#F5A524]"
      >
        Manage <ExternalLink size={12} />
      </button>
    </div>
  );
}

export function WithdrawSheet({
  overview,
  onClose,
  onWithdraw,
}: {
  overview: FinanceOverview;
  onClose: () => void;
  onWithdraw: (amount: number, method: "standard" | "instant") => Promise<void>;
}) {
  const { balance, account, fee } = overview;
  const instantOk = account.instantEligible && balance.instantAvailable > 0;
  const [method, setMethod] = useState<"standard" | "instant">("standard");
  const [amount, setAmount] = useState(balance.available);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Stripe's instant payout price, passed on at cost (EventLink adds nothing).
  const instantFee = (value: number) =>
    fee.instantPassThrough ? instantPayoutFeeMinor(fee, toMinor(value)) / 100 : 0;
  const instantRate = `${fee.instantBps / 100}% (at least ${money(fee.instantMinMinor / 100, balance.currency)})`;
  const max =
    method === "instant"
      ? Math.max(
          0,
          Math.min(balance.instantAvailable, balance.available - instantFee(balance.available)),
        )
      : balance.available;
  const cost = method === "instant" ? instantFee(amount) : 0;
  const valid = amount >= 1 && amount <= max + 0.001 && amount + cost <= balance.available + 0.001;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Withdraw"
    >
      <div className="w-full space-y-4 rounded-t-3xl border-t border-white/10 bg-[#13151B] p-5 md:max-w-md md:rounded-2xl md:border">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-bold text-[#F0F1F5]">Withdraw to your bank</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="text-[#8C92A0] hover:text-[#F0F1F5]"
          >
            <X size={18} />
          </button>
        </div>
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-[#8C92A0]">
            Amount (up to {money(max, balance.currency)})
          </span>
          <input
            type="number"
            min="1"
            step="0.01"
            max={max}
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            className="co-input text-[18px] font-bold"
            aria-label="Amount"
          />
        </label>
        <div className="space-y-2">
          {(
            [
              {
                id: "standard",
                title: "Standard",
                note: "Free · arrives in 1 to 2 business days",
                ok: true,
              },
              {
                id: "instant",
                title: "Instant",
                note: instantOk
                  ? fee.instantPassThrough
                    ? `Arrives in minutes · Stripe charges ${instantRate}`
                    : "Arrives in minutes"
                  : "Not available for this bank account",
                ok: instantOk,
              },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={!option.ok}
              aria-pressed={method === option.id}
              onClick={() => {
                setMethod(option.id);
                if (option.id === "instant")
                  setAmount((a) =>
                    Math.max(
                      0,
                      Math.min(
                        a,
                        balance.instantAvailable,
                        balance.available - instantFee(balance.available),
                      ),
                    ),
                  );
              }}
              className={`w-full rounded-xl border px-3 py-2.5 text-left disabled:opacity-40 ${method === option.id ? "border-[#F5A524]/50 bg-[#232734]" : "border-white/[0.08] bg-[#0B0C10]"}`}
            >
              <p className="text-[13px] font-semibold text-[#F0F1F5]">{option.title}</p>
              <p className="text-[11px] text-[#8C92A0]">{option.note}</p>
            </button>
          ))}
        </div>
        {method === "instant" && cost > 0 && (
          <p className="text-[12px] text-[#8C92A0]">
            Stripe&apos;s instant fee: {money(cost, balance.currency)}, taken from your balance
            (EventLink adds nothing). You receive {money(valid ? amount : 0, balance.currency)} in
            minutes.
          </p>
        )}
        {error && (
          <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
            {error}
          </p>
        )}
        <Button
          variant="gold"
          className="co-action-gold w-full"
          disabled={!valid || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onWithdraw(Math.round(amount * 100) / 100, method);
              onClose();
            } catch (cause) {
              setError(
                cause instanceof Error ? cause.message : "The withdrawal didn't go through.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Sending…" : `Withdraw ${money(valid ? amount : 0, balance.currency)}`}
        </Button>
      </div>
    </div>
  );
}
