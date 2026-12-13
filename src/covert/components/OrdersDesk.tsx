import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronRight,
  Copy,
  Download,
  Mail,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
} from "lucide-react";
import type {
  CancellationRequest,
  Order,
  OrderDetails,
  OrderSource,
  RefundOrderInput,
  RefundRecord,
  TicketRecord,
} from "../types";
import { getTicketingService } from "../services";
import { downloadBlob, toCsv } from "../exportFiles";
import { RefundSheet, isRefundable } from "./RefundSheet";
import { hapticFeedback } from "../haptics";
import { HelpButton } from "./HelpButton";
import { formatDateTime } from "../dates";

const money = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(value || 0);
const dateTime = (value: string) => formatDateTime(value);

type Filter = "all" | "paid" | "partly" | "refunded" | "door" | "requests" | "problems";

const STATUS_TEXT: Record<string, { label: string; tone: string }> = {
  confirmed: { label: "Paid", tone: "text-emerald-300" },
  partially_refunded: { label: "Partly refunded", tone: "text-amber-200" },
  refunded: { label: "Refunded", tone: "text-white/45" },
  cancelled: { label: "Cancelled", tone: "text-white/45" },
};

function statusOf(order: Order) {
  if (order.paymentStatus === "disputed") return { label: "Disputed", tone: "text-red-300" };
  if (order.paymentStatus === "failed") return { label: "Payment failed", tone: "text-red-300" };
  if (order.paymentStatus === "pending")
    return { label: "Payment pending", tone: "text-amber-200" };
  if (order.status === "confirmed" && order.paymentStatus === "free")
    return { label: "Free", tone: "text-emerald-300" };
  return STATUS_TEXT[order.status] || STATUS_TEXT.confirmed!;
}

const isProblem = (order: Order) =>
  ["failed", "pending", "disputed"].includes(order.paymentStatus) || order.status === "cancelled";

function itemsText(order: Order) {
  const count =
    order.ticketIds.length || order.lineItems.reduce((sum, item) => sum + item.quantity, 0);
  const kinds = order.lineItems.map((item) => `${item.tierName} ×${item.quantity}`).join(", ");
  return `${count} ticket${count === 1 ? "" : "s"}${kinds ? ` · ${kinds}` : ""}`;
}

function sourceText(order: Order, source?: OrderSource) {
  const channel = order.channel === "door" ? "Door" : order.channel === "comp" ? "Comp" : "Online";
  return [
    channel,
    source?.promoCode ? `code ${source.promoCode}` : "",
    source?.linkName ? `via ${source.linkName}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The order desk: find a purchase, see its tickets, payment and history, and fix things (resend
 * tickets, refund, answer cancellation requests). Select orders for group actions: resend, message
 * the buyers, export, or refund in full.
 */
export function OrdersDesk({
  orders,
  tickets = [],
  cancellationRequests,
  refunds = [],
  onResolveCancellation,
  onRefundOrder,
  canRefund = true,
  onMessageBuyers,
  showEvent = true,
  title,
}: {
  orders: Order[];
  tickets?: TicketRecord[];
  cancellationRequests: CancellationRequest[];
  refunds?: RefundRecord[];
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  onRefundOrder?: (input: RefundOrderInput) => Promise<{ status: string }>;
  canRefund?: boolean;
  /** Opens a new message to these buyers (fan ids). */
  onMessageBuyers?: (fanIds: string[], label: string) => void;
  /** Show each order's event (the all-events list); an event's own tab leaves it out. */
  showEvent?: boolean;
  title?: string;
}) {
  const service = getTicketingService();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sources, setSources] = useState<Record<string, OrderSource>>({});
  const [refunding, setRefunding] = useState<{
    order: Order;
    requestId?: string;
    reason?: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [limit, setLimit] = useState(50);
  const refundsEnabled = Boolean(canRefund && onRefundOrder);

  const orderIdsKey = orders.map((o) => o.id).join(",");
  useEffect(() => {
    let alive = true;
    service
      .getOrderSources(orders.map((o) => o.id))
      .then((found) => alive && setSources(found))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, orderIdsKey]);

  const pendingRequests = cancellationRequests.filter((request) => request.status === "requested");
  const requestedOrders = new Set(pendingRequests.map((request) => request.orderId));
  const activeRefundOrders = useMemo(
    () =>
      new Set(
        refunds.filter((r) => ["requested", "processing"].includes(r.status)).map((r) => r.orderId),
      ),
    [refunds],
  );

  const matchesFilter = (order: Order, which: Filter) =>
    which === "all"
      ? true
      : which === "paid"
        ? order.status === "confirmed" && !isProblem(order)
        : which === "partly"
          ? order.status === "partially_refunded"
          : which === "refunded"
            ? order.status === "refunded"
            : which === "door"
              ? order.channel !== "online"
              : which === "requests"
                ? requestedOrders.has(order.id)
                : isProblem(order);

  const q = query.trim().toLowerCase();
  const searched = orders.filter(
    (order) =>
      !q ||
      `${order.id} ${order.customerName} ${order.customerEmail} ${order.customerPhone} ${order.eventName} ${
        sources[order.id]?.promoCode || ""
      } ${sources[order.id]?.linkName || ""}`
        .toLowerCase()
        .includes(q),
  );
  const shown = searched.filter((order) => matchesFilter(order, filter));
  const paged = shown.slice(0, limit);
  const count = (which: Filter) => searched.filter((order) => matchesFilter(order, which)).length;
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: `All · ${count("all")}` },
    { id: "paid", label: "Paid" },
    { id: "partly", label: "Partly refunded" },
    { id: "refunded", label: "Refunded" },
    { id: "door", label: "Door & comps" },
    ...(pendingRequests.length
      ? [{ id: "requests" as Filter, label: `Requests · ${pendingRequests.length}` }]
      : []),
    ...(count("problems")
      ? [{ id: "problems" as Filter, label: `Needs attention · ${count("problems")}` }]
      : []),
  ];

  // Selection: "Select all" means every order the filter and search show (not just the loaded page).
  const selectedOrders = orders.filter((order) => selected.has(order.id));
  const allShownSelected = shown.length > 0 && shown.every((order) => selected.has(order.id));
  const someShownSelected = shown.some((order) => selected.has(order.id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allShownSelected) shown.forEach((order) => next.delete(order.id));
      else shown.forEach((order) => next.add(order.id));
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const say = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    hapticFeedback(ok ? "success" : "error");
  };

  const resend = async (ids: string[]) => {
    setBusy("resend");
    setNotice(null);
    try {
      const result = await service.resendOrderTickets(ids);
      const reasons = [...new Set(result.skipped.map((s) => s.reason.toLowerCase()))].join(", ");
      say(
        result.queued > 0,
        result.queued > 0
          ? `Sending tickets again to ${result.queued} buyer${result.queued === 1 ? "" : "s"}.${
              result.skipped.length ? ` ${result.skipped.length} skipped (${reasons}).` : ""
            }`
          : `Nothing to resend (${reasons || "no orders"}).`,
      );
    } catch (cause) {
      say(false, cause instanceof Error ? cause.message : "Tickets couldn't be resent.");
    } finally {
      setBusy(null);
    }
  };

  const exportOrders = (list: Order[]) => {
    const rows: (string | number)[][] = [
      [
        "Order",
        "Date",
        "Buyer",
        "Email",
        "Phone",
        ...(showEvent ? ["Event"] : []),
        "Tickets",
        "Status",
        "Payment",
        "Subtotal",
        "Discount",
        "Service fee",
        "Total",
        "Refunded",
        "Channel",
        "Promo code",
        "Tracking link",
      ],
      ...list.map((order) => [
        order.id,
        new Date(order.createdAt).toISOString(),
        order.customerName,
        order.customerEmail,
        order.customerPhone,
        ...(showEvent ? [order.eventName] : []),
        order.ticketIds.length,
        statusOf(order).label,
        order.paymentStatus,
        order.subtotal,
        order.discount,
        order.serviceFee,
        order.total,
        order.refundedAmount || 0,
        order.channel,
        sources[order.id]?.promoCode || "",
        sources[order.id]?.linkName || "",
      ]),
    ];
    downloadBlob(
      new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }),
      `orders-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    say(true, `Exported ${list.length} order${list.length === 1 ? "" : "s"}.`);
  };

  const messageBuyers = (list: Order[]) => {
    if (!onMessageBuyers) return;
    const fanIds = [...new Set(list.map((order) => order.customerId).filter(Boolean))];
    if (!fanIds.length) {
      say(false, "These buyers can't be messaged from here (no fan profile on the orders).");
      return;
    }
    onMessageBuyers(fanIds, `${fanIds.length} buyer${fanIds.length === 1 ? "" : "s"}`);
  };

  const refundAll = async (list: Order[]) => {
    if (!onRefundOrder) return;
    const eligible = list.filter(
      (order) => isRefundable(order) && !activeRefundOrders.has(order.id),
    );
    if (!eligible.length) {
      say(
        false,
        "None of the selected orders can be refunded (already refunded, free, or a refund is in progress).",
      );
      return;
    }
    const total = eligible.reduce(
      (sum, order) => sum + order.total - (order.refundedAmount || 0),
      0,
    );
    const ok = window.confirm(
      `Refund ${eligible.length} order${eligible.length === 1 ? "" : "s"} in full (about ${money(total)} back to buyers, service fees included)? Their tickets stop working. This can't be undone.`,
    );
    if (!ok) return;
    setBusy("refund");
    setNotice(null);
    let done = 0;
    const failed: string[] = [];
    for (const order of eligible) {
      try {
        await onRefundOrder({ orderId: order.id, reason: "Refunded in bulk from Orders" });
        done += 1;
      } catch (cause) {
        failed.push(`${order.customerName}: ${cause instanceof Error ? cause.message : "failed"}`);
      }
    }
    setBusy(null);
    say(
      failed.length === 0,
      `${done} refund${done === 1 ? "" : "s"} started.${failed.length ? ` ${failed.length} didn't go through: ${failed.slice(0, 3).join("; ")}` : ""}`,
    );
    if (!failed.length) stopSelecting();
  };

  const resolveRequest = async (request: CancellationRequest, approve: boolean) => {
    const order = orders.find((o) => o.id === request.orderId);
    if (approve && order && isRefundable(order)) {
      if (!refundsEnabled) {
        say(false, "Only an owner or admin can refund paid orders.");
        return;
      }
      setRefunding({
        order,
        requestId: request.id,
        reason: request.reason || "Buyer asked to cancel",
      });
      return;
    }
    setBusy(request.id);
    try {
      await onResolveCancellation(
        request.id,
        approve,
        approve ? "Approved by ticket manager" : "Declined by ticket manager",
      );
      say(true, approve ? "Cancellation approved." : "Cancellation declined.");
    } catch (cause) {
      say(false, cause instanceof Error ? cause.message : "That didn't save.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      {title && <h2 className="text-[17px] font-bold text-white">{title}</h2>}

      {pendingRequests.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-white/[0.07] bg-[#111] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-bold text-white">
              Cancellation requests · {pendingRequests.length}
            </p>
            <HelpButton title="Cancellation requests">
              <p>
                Fans can ask to cancel from their tickets. Approving a free order cancels it;
                approving a paid order opens its refund so the buyer gets their money back.
              </p>
              <p>Declining keeps the order and its tickets as they are.</p>
            </HelpButton>
          </div>
          {pendingRequests.map((request) => {
            const order = orders.find((o) => o.id === request.orderId);
            return (
              <div
                key={request.id}
                className="flex flex-col gap-2 rounded-xl bg-black/30 p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-white">
                    {order?.customerName || `Order ${request.orderId}`}
                  </p>
                  <p className="text-[12px] text-white/50">{request.reason || "No reason given"}</p>
                  <p className="text-[11px] text-white/35">{dateTime(request.createdAt)}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy === request.id}
                    onClick={() => void resolveRequest(request, false)}
                    className="min-h-9 rounded-[10px] co-press border border-white/10 px-3.5 text-[12px] font-semibold text-white/70 disabled:opacity-50"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    disabled={busy === request.id}
                    onClick={() => void resolveRequest(request, true)}
                    className="min-h-9 rounded-[10px] co-press co-action-neutral px-3.5 text-[12px] font-bold disabled:opacity-50"
                  >
                    Approve
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search orders</span>
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(50);
            }}
            placeholder="Name, email, phone, order number or code"
            className="co-input pl-10"
          />
        </label>
        <button
          type="button"
          aria-pressed={selecting}
          onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
          className="shrink-0 rounded-xl border border-white/10 px-3.5 text-[13px] font-semibold text-white/80"
        >
          {selecting ? "Done" : "Select"}
        </button>
      </div>

      <div className="posh-tab-bar posh-tab-bar-sub" role="group" aria-label="Filter orders">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => {
              setFilter(f.id);
              setLimit(50);
            }}
            className={filter === f.id ? "is-active" : ""}
          >
            {f.label}
          </button>
        ))}
      </div>

      {notice && (
        <p
          className={`rounded-xl px-3 py-2 text-[12px] ${notice.ok ? "bg-emerald-400/10 text-emerald-300" : "bg-red-500/10 text-red-300"}`}
          role="status"
        >
          {notice.text}
        </p>
      )}

      {selecting && (
        <div className="sticky top-0 z-10 space-y-2 rounded-2xl border border-white/[0.08] bg-[#111] p-3">
          <label className="flex items-center gap-2.5 text-[13px] font-semibold text-white">
            <input
              type="checkbox"
              aria-label="Select all orders shown"
              checked={allShownSelected}
              ref={(el) => {
                if (el) el.indeterminate = !allShownSelected && someShownSelected;
              }}
              onChange={toggleAll}
              className="size-4 accent-[#F5A524]"
            />
            {selected.size ? `${selected.size} selected` : `Select all ${shown.length} shown`}
          </label>
          {selected.size > 0 && (
            <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
              <BulkButton
                icon={<Send size={13} />}
                disabled={busy !== null}
                onClick={() => void resend([...selected])}
              >
                {busy === "resend" ? "Sending…" : "Resend tickets"}
              </BulkButton>
              {onMessageBuyers && (
                <BulkButton
                  icon={<MessageSquare size={13} />}
                  disabled={busy !== null}
                  onClick={() => messageBuyers(selectedOrders)}
                >
                  Message buyers
                </BulkButton>
              )}
              <BulkButton
                icon={<Download size={13} />}
                disabled={busy !== null}
                onClick={() => exportOrders(selectedOrders)}
              >
                Export
              </BulkButton>
              {refundsEnabled && (
                <BulkButton
                  icon={<RotateCcw size={13} />}
                  danger
                  disabled={busy !== null}
                  onClick={() => void refundAll(selectedOrders)}
                >
                  {busy === "refund" ? "Refunding…" : "Refund in full"}
                </BulkButton>
              )}
            </div>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-8 text-center text-[13px] text-white/45">
          {orders.length === 0
            ? "No orders yet. They appear here as soon as someone buys or RSVPs."
            : "No orders match."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
          {paged.map((order) => (
            <OrderRow
              key={order.id}
              order={order}
              source={sources[order.id]}
              showEvent={showEvent}
              open={openId === order.id}
              onToggleOpen={() => setOpenId(openId === order.id ? null : order.id)}
              selecting={selecting}
              selected={selected.has(order.id)}
              onToggleSelected={() => toggle(order.id)}
              tickets={tickets.filter((t) => t.orderId === order.id)}
              requested={requestedOrders.has(order.id)}
              refundPending={activeRefundOrders.has(order.id)}
              canRefund={refundsEnabled}
              busy={busy}
              onResend={() => void resend([order.id])}
              onRefund={() => setRefunding({ order })}
              onMessage={
                onMessageBuyers && order.customerId ? () => messageBuyers([order]) : undefined
              }
              onCopied={() => say(true, "Order number copied.")}
            />
          ))}
        </div>
      )}
      {shown.length > limit && (
        <button
          type="button"
          onClick={() => setLimit((n) => n + 50)}
          className="w-full py-2 text-[13px] font-semibold text-[#F5A524]"
        >
          Show {Math.min(50, shown.length - limit)} more
        </button>
      )}
      {!selecting && shown.length > 0 && (
        <button
          type="button"
          onClick={() => exportOrders(shown)}
          className="flex items-center gap-1.5 text-[12px] font-semibold text-white/50 hover:text-white"
        >
          <Download size={13} /> Export {shown.length === orders.length ? "all" : "these"}{" "}
          {shown.length} orders
        </button>
      )}

      {refunding && onRefundOrder && (
        <RefundSheet
          order={refunding.order}
          tickets={tickets}
          requestId={refunding.requestId}
          initialReason={refunding.reason}
          onSubmit={onRefundOrder}
          onClose={() => setRefunding(null)}
        />
      )}
    </div>
  );
}

function BulkButton({
  children,
  icon,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] co-press border px-3.5 text-[12px] font-semibold disabled:opacity-50 ${
        danger ? "border-red-400/30 text-red-300" : "border-white/10 text-white/85"
      }`}
    >
      {icon} {children}
    </button>
  );
}

function OrderRow({
  order,
  source,
  showEvent,
  open,
  onToggleOpen,
  selecting,
  selected,
  onToggleSelected,
  tickets,
  requested,
  refundPending,
  canRefund,
  busy,
  onResend,
  onRefund,
  onMessage,
  onCopied,
}: {
  order: Order;
  source?: OrderSource;
  showEvent: boolean;
  open: boolean;
  onToggleOpen: () => void;
  selecting: boolean;
  selected: boolean;
  onToggleSelected: () => void;
  tickets: TicketRecord[];
  requested: boolean;
  refundPending: boolean;
  canRefund: boolean;
  busy: string | null;
  onResend: () => void;
  onRefund: () => void;
  onMessage?: (() => void) | undefined;
  onCopied: () => void;
}) {
  const status = statusOf(order);
  return (
    <div className="border-b border-white/[0.05] last:border-b-0">
      <div className="flex items-center gap-3 px-4 py-3">
        {selecting && (
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelected}
            aria-label={`Select order from ${order.customerName}`}
            className="size-4 shrink-0 accent-[#F5A524]"
          />
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={selecting ? onToggleSelected : onToggleOpen}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-white">
              {order.customerName}
              {requested && (
                <span className="ml-2 text-[11px] font-semibold text-[#F5A524]">
                  Cancel requested
                </span>
              )}
            </span>
            <span className="block truncate text-[11px] text-white/45">
              {[itemsText(order), showEvent ? order.eventName : "", sourceText(order, source)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-[14px] font-bold tabular-nums text-white">
              {money(order.total)}
            </span>
            <span className={`block text-[11px] font-semibold ${status.tone}`}>{status.label}</span>
          </span>
          {!selecting && (
            <ChevronRight
              size={15}
              className={`shrink-0 text-white/25 transition-transform ${open ? "rotate-90" : ""}`}
            />
          )}
        </button>
      </div>
      {open && !selecting && (
        <OrderDetail
          order={order}
          source={source}
          tickets={tickets}
          refundPending={refundPending}
          canRefund={canRefund}
          busy={busy}
          onResend={onResend}
          onRefund={onRefund}
          onMessage={onMessage}
          onCopied={onCopied}
        />
      )}
    </div>
  );
}

function OrderDetail({
  order,
  source,
  tickets,
  refundPending,
  canRefund,
  busy,
  onResend,
  onRefund,
  onMessage,
  onCopied,
}: {
  order: Order;
  source?: OrderSource;
  tickets: TicketRecord[];
  refundPending: boolean;
  canRefund: boolean;
  busy: string | null;
  onResend: () => void;
  onRefund: () => void;
  onMessage?: (() => void) | undefined;
  onCopied: () => void;
}) {
  const service = getTicketingService();
  const [details, setDetails] = useState<OrderDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    service
      .getOrderDetails(order.id)
      .then((found) => alive && setDetails(found))
      .catch(
        (cause) =>
          alive && setError(cause instanceof Error ? cause.message : "History couldn't load."),
      );
    return () => {
      alive = false;
    };
  }, [service, order.id]);

  const src = details?.source || source;
  const history: { at: string; text: string; tone?: string }[] = [
    { at: order.createdAt, text: "Order placed" },
    ...(details?.confirmedAt && details.confirmedAt !== order.createdAt
      ? [{ at: details.confirmedAt, text: "Payment confirmed" }]
      : []),
    ...(details?.deliveries || []).map((d) => ({
      at: d.updatedAt,
      text:
        d.status === "succeeded"
          ? d.resend
            ? "Tickets emailed again"
            : "Tickets emailed"
          : d.status === "failed" || d.status === "cancelled"
            ? `Tickets email failed${d.lastError ? `: ${d.lastError}` : ""}`
            : d.resend
              ? "Resending tickets…"
              : "Sending tickets…",
      tone: d.status === "failed" ? "text-red-300" : undefined,
    })),
    ...(details?.refunds || []).map((r) => ({
      at: r.createdAt,
      text: `${money(r.amount)} refund ${r.status === "succeeded" ? "sent" : r.status}${r.reason ? ` (${r.reason})` : ""}`,
      tone: r.status === "failed" ? "text-red-300" : undefined,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const kept = order.total - (order.refundedAmount || 0);
  return (
    <div className="space-y-4 px-4 pb-4">
      <div className="grid gap-4 md:grid-cols-2">
        <section className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
            Tickets
          </p>
          {tickets.length === 0 ? (
            <p className="text-[12px] text-white/40">
              {order.ticketIds.length} ticket{order.ticketIds.length === 1 ? "" : "s"}
            </p>
          ) : (
            <div className="divide-y divide-white/[0.05] rounded-xl bg-white/[0.03]">
              {tickets.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-white">{t.customerName}</span>
                    <span className="block text-white/40">
                      {t.tierName}
                      {t.admissionNumber ? ` · #${t.admissionNumber}` : ""}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 text-[11px] font-semibold ${
                      t.status && t.status !== "valid"
                        ? "text-white/40"
                        : t.checkedIn
                          ? "text-emerald-300"
                          : "text-white/55"
                    }`}
                  >
                    {t.status === "refunded"
                      ? "Refunded"
                      : t.status === "revoked"
                        ? "Void"
                        : t.checkedIn
                          ? `Checked in${t.checkedInAt ? ` ${dateTime(t.checkedInAt)}` : ""}`
                          : "Not checked in"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
            Payment
          </p>
          <dl className="space-y-1 rounded-xl bg-white/[0.03] p-3 text-[12px]">
            <Line label="Tickets" value={money(order.subtotal)} />
            {order.discount > 0 && (
              <Line
                label={`Discount${src?.promoCode ? ` (${src.promoCode})` : ""}`}
                value={`−${money(order.discount)}`}
              />
            )}
            {order.serviceFee > 0 && <Line label="Service fee" value={money(order.serviceFee)} />}
            <Line label="Buyer paid" value={money(order.total)} strong />
            {order.refundedAmount ? (
              <Line label="Refunded" value={`−${money(order.refundedAmount)}`} />
            ) : null}
            {order.refundedAmount ? <Line label="Kept" value={money(kept)} strong /> : null}
            {details?.fees && (
              <>
                <Line label="EventLink fee" value={`−${money(details.fees.eventLinkFee)}`} />
                <Line
                  label={`Stripe fee${details.fees.stripeFeeEstimated ? " (est.)" : ""}`}
                  value={`−${money(details.fees.stripeFee)}`}
                />
                <Line label="You receive" value={money(details.fees.youReceive)} strong />
              </>
            )}
          </dl>
          <p className="text-[11px] text-white/40">
            {sourceText(order, src || undefined)}
            {order.customerEmail ? ` · ${order.customerEmail}` : ""}
            {order.customerPhone ? ` · ${order.customerPhone}` : ""}
          </p>
        </section>
      </div>

      <section className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
          History
        </p>
        {error ? (
          <p className="text-[12px] text-white/40">{error}</p>
        ) : !details ? (
          <p className="text-[12px] text-white/40">Loading…</p>
        ) : (
          <ol className="space-y-1">
            {history.map((h, i) => (
              <li key={`${h.at}-${i}`} className="flex gap-2 text-[12px]">
                <span className="w-28 shrink-0 tabular-nums text-white/35">{dateTime(h.at)}</span>
                <span className={h.tone || "text-white/75"}>{h.text}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
        <BulkButton
          icon={<Send size={13} />}
          disabled={busy !== null || order.status === "refunded" || order.status === "cancelled"}
          onClick={onResend}
        >
          Resend tickets
        </BulkButton>
        {canRefund && (
          <BulkButton
            icon={<RotateCcw size={13} />}
            disabled={!isRefundable(order) || refundPending}
            onClick={onRefund}
          >
            {refundPending ? "Refund pending" : "Refund"}
          </BulkButton>
        )}
        {onMessage && (
          <BulkButton icon={<MessageSquare size={13} />} onClick={onMessage}>
            Message
          </BulkButton>
        )}
        {order.customerEmail && (
          <a
            href={`mailto:${order.customerEmail}`}
            className="flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] co-press border border-white/10 px-3.5 text-[12px] font-semibold text-white/85"
          >
            <Mail size={13} /> Email
          </a>
        )}
        <BulkButton
          icon={<Copy size={13} />}
          onClick={() => {
            void navigator.clipboard?.writeText(order.id);
            onCopied();
          }}
        >
          Copy order number
        </BulkButton>
      </div>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-white/50">{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-bold text-white" : "text-white/80"}`}>
        {value}
      </dd>
    </div>
  );
}
