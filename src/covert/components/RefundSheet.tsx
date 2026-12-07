import React, { useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import type { Order, RefundOrderInput, TicketRecord } from "../types";
import { Button } from "./MobileShell";

const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
const round = (value: number) => Math.round(value * 100) / 100;

const REASONS = ["Can't attend", "Event changed", "Duplicate order", "Customer request"];

/** What is still refundable on an order, split the way the server splits it. */
export function refundableParts(order: Order) {
  const net = order.subtotal - order.discount;
  const refunded = order.refundedAmount || 0;
  const feeRefunded = order.feeRefunded || 0;
  return {
    net,
    ticket: round(Math.max(net - (refunded - feeRefunded), 0)),
    fee: round(Math.max(order.serviceFee - feeRefunded, 0)),
  };
}

export const isRefundable = (order: Order) =>
  ["paid", "demo-paid", "partially_refunded"].includes(order.paymentStatus) &&
  order.status !== "refunded" &&
  refundableParts(order).ticket > 0;

/**
 * Refund a whole order, chosen tickets, or a custom amount. The service fee stays with the
 * platform unless "also refund the service fee" is ticked (the server applies the same rule).
 */
export function RefundSheet({
  order,
  tickets,
  requestId,
  initialReason = "",
  onSubmit,
  onClose,
}: {
  order: Order;
  tickets: TicketRecord[];
  requestId?: string | undefined;
  initialReason?: string | undefined;
  onSubmit: (input: RefundOrderInput) => Promise<{ status: string }>;
  onClose: () => void;
}) {
  const parts = refundableParts(order);
  const validTickets = tickets.filter((t) => t.orderId === order.id && t.status === "valid");
  const [mode, setMode] = useState<"all" | "tickets" | "amount">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [amount, setAmount] = useState(parts.ticket);
  const [refundFees, setRefundFees] = useState(false);
  const [reason, setReason] = useState(initialReason);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  /** Ticket price after the order's discount, per tierName group. */
  const priceOf = useMemo(() => {
    const counts = new Map<string, number>();
    tickets
      .filter((t) => t.orderId === order.id)
      .forEach((t) => counts.set(t.tierName, (counts.get(t.tierName) || 0) + 1));
    const ratio = order.subtotal > 0 ? parts.net / order.subtotal : 0;
    return (t: TicketRecord) => {
      const line = order.lineItems.find((l) => l.tierName === t.tierName);
      const each = line
        ? line.subtotal / Math.max(counts.get(t.tierName) || line.quantity || 1, 1)
        : t.pricePaid;
      return round(each * ratio);
    };
  }, [order, tickets, parts.net]);

  const ticketPart =
    mode === "all"
      ? parts.ticket
      : mode === "tickets"
        ? Math.min(
            round(
              validTickets
                .filter((t) => selected.includes(t.id))
                .reduce((s, t) => s + priceOf(t), 0),
            ),
            parts.ticket,
          )
        : Math.min(Math.max(round(amount || 0), 0), parts.ticket);
  const feePart =
    refundFees && parts.fee > 0
      ? ticketPart >= parts.ticket
        ? parts.fee
        : Math.min(parts.fee, round((order.serviceFee * ticketPart) / Math.max(parts.net, 0.01)))
      : 0;
  const total = round(ticketPart + feePart);
  const valid =
    ticketPart > 0 &&
    reason.trim().length >= 3 &&
    (mode !== "tickets" || selected.length > 0) &&
    (mode !== "amount" || (amount > 0 && amount <= parts.ticket + 0.001));

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onSubmit({
        orderId: order.id,
        ...(mode === "amount" ? { amount: ticketPart } : {}),
        ...(mode === "tickets" ? { ticketIds: selected } : {}),
        refundFees,
        reason: reason.trim(),
        ...(requestId ? { requestId } : {}),
      });
      setDone(
        result.status === "succeeded"
          ? `Refunded ${money(total)}.`
          : `Refund of ${money(total)} sent to Stripe. It completes in a few seconds and the buyer gets a receipt.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The refund didn't go through.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Refund order"
    >
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#13151B] p-5 md:max-w-lg md:rounded-2xl md:border">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[16px] font-bold text-[#F0F1F5]">Refund {order.customerName}</h3>
            <p className="mt-0.5 truncate text-[12px] text-[#8C92A0]">
              {order.eventName} · paid {money(order.total)}
              {order.refundedAmount ? ` · ${money(order.refundedAmount)} already refunded` : ""}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="text-[#8C92A0] hover:text-[#F0F1F5]"
          >
            <X size={18} />
          </button>
        </div>

        {done ? (
          <div className="space-y-4">
            <div
              className="flex items-start gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-[13px] text-emerald-300"
              role="status"
            >
              <Check size={16} className="mt-0.5 shrink-0" /> {done}
            </div>
            <Button variant="gold" className="w-full" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="posh-segment" role="tablist">
              {(
                [
                  ["all", "Whole order"],
                  ["tickets", "Choose tickets"],
                  ["amount", "Custom amount"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={mode === id}
                  disabled={id === "tickets" && validTickets.length === 0}
                  onClick={() => setMode(id)}
                  className={mode === id ? "is-active" : ""}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === "all" && (
              <p className="text-[12px] text-[#8C92A0]">
                Refunds everything left on the order and cancels its {validTickets.length} remaining{" "}
                {validTickets.length === 1 ? "ticket" : "tickets"}.
              </p>
            )}

            {mode === "tickets" && (
              <div className="space-y-1.5">
                {validTickets.map((t) => (
                  <label
                    key={t.id}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2.5"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(t.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, t.id]
                            : selected.filter((id) => id !== t.id),
                        )
                      }
                      className="size-4 accent-[#F5A524]"
                    />
                    <span className="min-w-0 flex-1 text-[13px] text-[#F0F1F5]">
                      {t.tierName}
                      {t.admissionNumber ? ` #${t.admissionNumber}` : ""}
                      <span className="block truncate text-[11px] text-[#8C92A0]">
                        {t.customerName}
                      </span>
                    </span>
                    <span className="text-[13px] font-semibold tabular-nums text-[#F0F1F5]">
                      {money(priceOf(t))}
                    </span>
                  </label>
                ))}
                <p className="text-[11px] text-[#676C7A]">
                  The chosen tickets stop working at the door.
                </p>
              </div>
            )}

            {mode === "amount" && (
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#8C92A0]">
                  Amount (up to {money(parts.ticket)})
                </span>
                <input
                  type="number"
                  min="0.01"
                  max={parts.ticket}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="co-input"
                  aria-label="Refund amount"
                />
                <span className="block text-[11px] text-[#676C7A]">
                  Tickets stay valid unless the whole order is refunded.
                </span>
              </label>
            )}

            {parts.fee > 0 && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={refundFees}
                  onChange={(e) => setRefundFees(e.target.checked)}
                  className="mt-0.5 size-4 accent-[#F5A524]"
                />
                <span className="text-[12px] text-[#C8CDD8]">
                  Also refund the service fee ({money(parts.fee)} left)
                  <span className="block text-[11px] text-[#676C7A]">
                    Service fees are kept by default.
                  </span>
                </span>
              </label>
            )}

            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-[#8C92A0]">Reason</span>
              <div className="flex flex-wrap gap-1.5">
                {REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={reason === r}
                    onClick={() => setReason(r)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${reason === r ? "border-[#F5A524]/50 text-[#F5A524]" : "border-white/[0.08] text-[#C8CDD8]"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Or type a reason"
                className="co-input"
                aria-label="Refund reason"
              />
            </div>

            <div className="space-y-1 rounded-xl border border-white/[0.08] bg-[#101218] p-3 text-[12px] tabular-nums">
              <div className="flex justify-between text-[#8C92A0]">
                <span>Tickets</span>
                <span>{money(ticketPart)}</span>
              </div>
              {feePart > 0 && (
                <div className="flex justify-between text-[#8C92A0]">
                  <span>Service fee</span>
                  <span>{money(feePart)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-white/[0.06] pt-1 text-[14px] font-bold text-[#F0F1F5]">
                <span>Buyer gets back</span>
                <span>{money(total)}</span>
              </div>
              <p className="pt-1 text-[11px] text-[#676C7A]">
                Ticket money comes out of your balance. The buyer gets an email receipt.
              </p>
            </div>

            {error && (
              <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
                {error}
              </p>
            )}

            <Button
              variant="gold"
              className="w-full"
              disabled={!valid || busy}
              onClick={() => void submit()}
            >
              {busy ? "Refunding…" : `Refund ${money(total)}`}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
