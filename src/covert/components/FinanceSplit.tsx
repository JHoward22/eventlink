import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { Dispute, FinanceOverview, FinanceSummary } from "../types";
import { orderSplit, serviceFeeMinor, toMinor } from "../fees";
import { getTicketingService } from "../services";
import { Button, Card } from "./MobileShell";

const money = (value: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
const cents = (value: number, currency = "USD") => money(value / 100, currency);

/** Example ticket prices for the per-ticket breakdown. */
const EXAMPLE_PRICES = [15, 30, 50, 100];

/**
 * What a promoter receives per ticket. Card sales are paid on the promoter's own Stripe account:
 * the buyer pays the ticket plus the service fee, EventLink takes its fee, Stripe takes its card
 * fee, and the rest is theirs. The same math as the server (fees.ts / ticketing_application_fee).
 */
export function PerTicketCard({ overview }: { overview: FinanceOverview }) {
  const { fee } = overview;
  const currency = overview.balance.currency;
  const split = {
    shareBps: fee.shareBps,
    stripeBps: fee.stripeBps,
    stripeFixedMinor: fee.stripeFixedMinor,
  };
  const rows = EXAMPLE_PRICES.map((price) => {
    const net = toMinor(price);
    const service = serviceFeeMinor(
      {
        bps: fee.bps,
        fixedMinor: toMinor(fee.fixed),
        capMinor: fee.cap != null ? toMinor(fee.cap) : null,
      },
      net,
      1,
    );
    return { price, service, ...orderSplit(split, { netMinor: net, serviceFeeMinor: service }) };
  });
  return (
    <Card className="space-y-3" aria-label="Your money per ticket">
      <div>
        <p className="text-[13px] font-semibold text-[#F0F1F5]">Your money per ticket</p>
        <p className="text-[11px] text-[#8C92A0]">
          Buyers pay a {fee.bps / 100}% + {money(fee.fixed, currency)} service fee on top of the
          ticket. EventLink keeps {fee.shareBps / 100}% of it after Stripe&apos;s card fee; the rest
          of the fee is yours.
        </p>
      </div>
      <div className="no-scrollbar -mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[460px] text-left text-[12px] tabular-nums">
          <thead className="text-[11px] text-[#8C92A0]">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Ticket</th>
              <th className="py-1.5 pr-3 font-medium">Buyer pays</th>
              <th className="py-1.5 pr-3 font-medium">EventLink fee</th>
              <th className="py-1.5 pr-3 font-medium">Stripe fee (est.)</th>
              <th className="py-1.5 font-medium">You receive</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] text-[#F0F1F5]">
            {rows.map((row) => (
              <tr key={row.price}>
                <td className="py-2 pr-3">{money(row.price, currency)}</td>
                <td className="py-2 pr-3">{cents(row.chargeTotal, currency)}</td>
                <td className="py-2 pr-3 text-[#8C92A0]">{cents(row.eventLinkFee, currency)}</td>
                <td className="py-2 pr-3 text-[#8C92A0]">{cents(row.stripeEstimate, currency)}</td>
                <td className="py-2 font-semibold text-[#34D399]">
                  {cents(row.promoterNet, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-[#676C7A]">
        Stripe&apos;s fee is an estimate ({fee.stripeBps / 100}% +{" "}
        {cents(fee.stripeFixedMinor, currency)}); each order below shows Stripe&apos;s real fee once
        Stripe reports it. Tax, if any, is passed through to you.
      </p>
    </Card>
  );
}

/** The latest card orders: EventLink's fee, Stripe's fee and what the promoter receives on each. */
export function RecentOrdersCard({
  summary,
  currency,
}: {
  summary: FinanceSummary;
  currency: string;
}) {
  const orders = summary.recentOrders.slice(0, 10);
  if (orders.length === 0) return null;
  return (
    <Card className="space-y-2.5" aria-label="Recent card orders">
      <p className="text-[13px] font-semibold text-[#F0F1F5]">Recent card orders</p>
      <div className="divide-y divide-white/[0.05]">
        {orders.map((order) => (
          <div key={order.orderId} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] text-[#F0F1F5]">
                {order.buyer || "Buyer"} · {money(order.total, currency)}
              </p>
              <p className="truncate text-[11px] text-[#8C92A0]">
                EventLink fee {money(order.eventLinkFee, currency)} · Stripe fee{" "}
                {money(order.stripeFee, currency)}
                {order.stripeFeeEstimated ? " (est.)" : ""}
                {order.refunded ? ` · ${money(order.refunded, currency)} refunded` : ""}
              </p>
            </div>
            <p className="shrink-0 text-[13px] font-semibold tabular-nums text-[#34D399]">
              {money(order.youReceive, currency)}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}

const DISPUTE_REASONS: Record<string, string> = {
  fraudulent: "Buyer says they didn't make this purchase",
  product_not_received: "Buyer says they didn't get in",
  duplicate: "Buyer says they were charged twice",
  credit_not_processed: "Buyer says a refund never arrived",
  subscription_canceled: "Buyer says they cancelled",
  unrecognized: "Buyer doesn't recognise the charge",
};

/**
 * Chargebacks on this organization's payments. EventLink drafts the evidence (order, tickets, door
 * scan log, refund policy); the promoter adds a note and submits it before Stripe's deadline.
 */
export function DisputesCard({ showToast }: { showToast: (message: string) => void }) {
  const service = getTicketingService();
  const [disputes, setDisputes] = useState<Dispute[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    service
      .listDisputes()
      .then((list) => active && setDisputes(list))
      .catch(() => active && setDisputes([]));
    return () => {
      active = false;
    };
  }, [service]);

  if (!disputes || disputes.length === 0) return null;

  const submit = async (dispute: Dispute) => {
    setBusy(dispute.id);
    try {
      setDisputes(await service.submitDisputeEvidence(dispute.id, notes[dispute.id] || ""));
      showToast("Evidence sent to Stripe. The bank decides, usually within a few weeks.");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "The evidence couldn't be submitted.");
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  };

  return (
    <Card className="space-y-3" aria-label="Disputes">
      <div>
        <p className="text-[13px] font-semibold text-[#F0F1F5]">Disputes</p>
        <p className="text-[11px] text-[#8C92A0]">
          A buyer asked their bank to reverse a charge. EventLink has drafted your evidence (the
          order, the tickets and who was scanned in at the door). Add anything else you know and
          submit it before the deadline.
        </p>
      </div>
      {disputes.map((dispute) => {
        const open =
          !dispute.evidenceSubmittedAt && !dispute.outcome && dispute.status === "needs_response";
        const due = dispute.evidenceDueBy ? new Date(dispute.evidenceDueBy) : null;
        return (
          <div
            key={dispute.id}
            className="space-y-2 rounded-xl border border-white/[0.06] bg-[#0B0C10] p-3"
          >
            <div className="flex items-start gap-2">
              {dispute.outcome === "won" ? (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#34D399]" />
              ) : (
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#F5A524]" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-[#F0F1F5]">
                  {dispute.buyer || "Buyer"} · {cents(dispute.amountMinor, dispute.currency)}
                </p>
                <p className="truncate text-[11px] text-[#8C92A0]">
                  {dispute.eventName ? `${dispute.eventName} · ` : ""}
                  {DISPUTE_REASONS[dispute.reason] || "Charge disputed"}
                </p>
                <p className="text-[11px] text-[#8C92A0]">
                  {dispute.outcome === "won"
                    ? "Won: the money stays with you."
                    : dispute.outcome === "lost"
                      ? "Lost: the bank returned the money to the buyer."
                      : dispute.evidenceSubmittedAt
                        ? "Evidence submitted. Waiting for the bank."
                        : due
                          ? `Respond by ${due.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
                          : "Waiting for a response"}
                </p>
              </div>
            </div>
            {open && (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#8C92A0]">
                    Your note (optional)
                  </span>
                  <textarea
                    value={notes[dispute.id] || ""}
                    maxLength={5000}
                    rows={2}
                    onChange={(e) => setNotes((all) => ({ ...all, [dispute.id]: e.target.value }))}
                    className="co-input min-h-[64px] text-[12px]"
                    placeholder="For example: they messaged us before the event, or were seen at the venue."
                  />
                </label>
                {confirming === dispute.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[11px] text-[#F5A524]">Submitting is final. Send it now?</p>
                    <Button
                      variant="gold"
                      disabled={busy === dispute.id}
                      onClick={() => void submit(dispute)}
                    >
                      {busy === dispute.id ? "Submitting…" : "Submit evidence"}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy === dispute.id}
                      onClick={() => setConfirming(null)}
                    >
                      Not yet
                    </Button>
                  </div>
                ) : (
                  <Button variant="gold" onClick={() => setConfirming(dispute.id)}>
                    Submit evidence
                  </Button>
                )}
              </>
            )}
          </div>
        );
      })}
    </Card>
  );
}
