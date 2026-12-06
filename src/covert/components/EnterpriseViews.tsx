import React, { useMemo, useState } from "react";
import {
  Activity,
  CircleDollarSign,
  Database,
  Download,
  FileText,
  Inbox,
  Mail,
  RefreshCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  TicketCheck,
  Users,
} from "lucide-react";
import type {
  AuditEvent,
  CancellationRequest,
  Customer,
  Event,
  Order,
  ProviderState,
  ScannerAssignment,
  ScannerDevice,
  TicketRecord,
} from "../types";
import { Button, Card, MobileHeader, MobileScreen } from "./MobileShell";

const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);

const dateTime = (value: string) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );

function StatusPill({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: "success" | "warning" | "danger" | "neutral";
}) {
  const toneClass = {
    success: "bg-emerald-400/10 text-emerald-300 border-emerald-400/20",
    warning: "bg-amber-400/10 text-amber-200 border-amber-400/20",
    danger: "bg-red-400/10 text-red-300 border-red-400/20",
    neutral: "bg-muted/40 text-muted-foreground border-border",
  }[tone];
  return (
    <span
      className={`inline-flex px-2 py-1 rounded-full border text-[11px] font-bold uppercase tracking-wide ${toneClass}`}
    >
      {children}
    </span>
  );
}

export function OrdersView({
  orders,
  cancellationRequests,
  onResolveCancellation,
  onRequestRefund,
  bottomNav,
}: {
  orders: Order[];
  cancellationRequests: CancellationRequest[];
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  onRequestRefund: (input: { orderId: string; amount: number; reason: string }) => Promise<string>;
  bottomNav: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | Order["status"]>("all");
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [refundAmount, setRefundAmount] = useState(0);
  const [refundReason, setRefundReason] = useState("");
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundRequested, setRefundRequested] = useState<string | null>(null);
  const [resolvingCancellation, setResolvingCancellation] = useState<string | null>(null);
  const [cancellationError, setCancellationError] = useState<string | null>(null);
  const shown = useMemo(
    () =>
      orders.filter((order) => {
        const matchesQuery =
          `${order.id} ${order.customerName} ${order.customerEmail} ${order.eventName}`
            .toLowerCase()
            .includes(query.toLowerCase());
        return matchesQuery && (status === "all" || order.status === status);
      }),
    [orders, query, status],
  );

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Orders"
          subtitle={`${orders.length} orders across every sales channel`}
        />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-4">
        {cancellationRequests.some((request) => request.status === "requested") && (
          <Card className="space-y-3 border-primary/25">
            <div>
              <h2 className="font-bold">Cancellation requests</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Free orders can be approved here. Paid orders must complete their provider refund
                first.
              </p>
            </div>
            {cancellationError && (
              <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-300">
                {cancellationError}
              </p>
            )}
            {cancellationRequests
              .filter((request) => request.status === "requested")
              .map((request) => (
                <div
                  key={request.id}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-muted/15 p-3 md:flex-row md:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">Order {request.orderId}</p>
                    <p className="mt-1 text-xs text-[#8C92A0]">{request.reason}</p>
                    <p className="mt-1 text-[11px] text-[#676C7A]">
                      {dateTime(request.createdAt)} · {request.eventId}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      disabled={resolvingCancellation === request.id}
                      onClick={async () => {
                        setResolvingCancellation(request.id);
                        setCancellationError(null);
                        try {
                          await onResolveCancellation(
                            request.id,
                            false,
                            "Declined by ticket manager",
                          );
                        } catch (error) {
                          setCancellationError(
                            error instanceof Error ? error.message : "Unable to decline request.",
                          );
                        } finally {
                          setResolvingCancellation(null);
                        }
                      }}
                    >
                      Decline
                    </Button>
                    <Button
                      variant="gold"
                      disabled={resolvingCancellation === request.id}
                      onClick={async () => {
                        setResolvingCancellation(request.id);
                        setCancellationError(null);
                        try {
                          await onResolveCancellation(
                            request.id,
                            true,
                            "Approved by ticket manager",
                          );
                        } catch (error) {
                          setCancellationError(
                            error instanceof Error ? error.message : "Unable to approve request.",
                          );
                        } finally {
                          setResolvingCancellation(null);
                        }
                      }}
                    >
                      {resolvingCancellation === request.id ? "Working…" : "Approve"}
                    </Button>
                  </div>
                </div>
              ))}
          </Card>
        )}
        <div className="flex flex-col md:flex-row gap-2">
          <label className="relative flex-1">
            <span className="sr-only">Search orders</span>
            <Search
              size={17}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#6F7583]"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search order, customer, or event"
              className="co-input pl-10 min-h-11"
            />
          </label>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as typeof status)}
            className="co-input md:w-44 min-h-11"
            aria-label="Filter order status"
          >
            <option value="all">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Metric
            label="Gross demo volume"
            value={money(orders.reduce((sum, order) => sum + order.total, 0))}
            icon={CircleDollarSign}
          />
          <Metric
            label="Admissions issued"
            value={String(orders.reduce((sum, order) => sum + order.ticketIds.length, 0))}
            icon={TicketCheck}
          />
          <Metric
            label="Online"
            value={String(orders.filter((order) => order.channel === "online").length)}
            icon={ShoppingBag}
          />
          <Metric
            label="Door + comps"
            value={String(orders.filter((order) => order.channel !== "online").length)}
            icon={Users}
          />
        </div>

        <div className="co-card overflow-hidden">
          <div className="hidden lg:grid grid-cols-[1.1fr_1.4fr_1.2fr_.8fr_.7fr_.8fr] gap-4 px-5 py-3 border-b border-border bg-muted/20 text-[11px] uppercase tracking-wider font-bold text-muted-foreground">
            <span>Order</span>
            <span>Customer</span>
            <span>Event</span>
            <span>Status</span>
            <span className="text-right">Total</span>
            <span />
          </div>
          {shown.length === 0 ? (
            <div className="p-10 text-center text-[#8C92A0]">No orders match this filter.</div>
          ) : (
            shown.map((order) => (
              <React.Fragment key={order.id}>
                <div className="grid items-center gap-3 border-b border-border px-4 py-4 last:border-b-0 md:px-5 lg:grid-cols-[1.1fr_1.4fr_1.2fr_.8fr_.7fr_.8fr] lg:gap-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
                      Order
                    </p>
                    <p className="font-mono text-[13px] font-bold text-foreground">{order.id}</p>
                    <p className="text-[12px] text-muted-foreground">{dateTime(order.createdAt)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
                      Customer
                    </p>
                    <p className="text-[14px] font-semibold">{order.customerName}</p>
                    <p className="truncate text-[12px] text-muted-foreground">
                      {order.customerEmail}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground lg:hidden">
                      Event
                    </p>
                    <p className="truncate text-[14px] font-semibold">{order.eventName}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {order.ticketIds.length} admission{order.ticketIds.length === 1 ? "" : "s"} ·{" "}
                      {order.channel}
                    </p>
                  </div>
                  <div>
                    <StatusPill
                      tone={
                        order.status === "confirmed"
                          ? "success"
                          : order.status === "refunded"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {order.status}
                    </StatusPill>
                  </div>
                  <p className="tabular-nums text-[15px] font-bold lg:text-right">
                    <span className="mr-2 text-[10px] uppercase tracking-wider text-muted-foreground lg:hidden">
                      Total
                    </span>
                    {money(order.total)}
                  </p>
                  <Button
                    variant="ghost"
                    disabled={
                      order.status !== "confirmed" ||
                      order.total <= 0 ||
                      !["paid", "demo-paid"].includes(order.paymentStatus)
                    }
                    onClick={() => {
                      setRefundOrderId(refundOrderId === order.id ? null : order.id);
                      setRefundAmount(order.total);
                      setRefundReason("");
                      setRefundError(null);
                      setRefundRequested(null);
                    }}
                    className="text-xs"
                  >
                    Request refund
                  </Button>
                </div>
                {refundOrderId === order.id && (
                  <div className="px-4 md:px-5 py-4 border-b border-[#F5A524]/20 bg-[#F5A524]/[0.04] space-y-3">
                    <div>
                      <p className="text-[13px] font-bold">Create refund request</p>
                      <p className="text-[11px] text-[#8C92A0] mt-1">
                        This records an approval request. Money is not returned until the
                        payment-provider adapter executes it.
                      </p>
                    </div>
                    {refundError && (
                      <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-300">
                        {refundError}
                      </p>
                    )}
                    {refundRequested && (
                      <p className="rounded-lg bg-emerald-500/10 p-2 text-xs text-emerald-300">
                        Request recorded: {refundRequested}
                      </p>
                    )}
                    <div className="grid md:grid-cols-[160px_1fr_auto] gap-2">
                      <input
                        type="number"
                        min="0.01"
                        max={order.total}
                        step="0.01"
                        value={refundAmount}
                        onChange={(event) => setRefundAmount(Number(event.target.value))}
                        className="co-input"
                        aria-label="Refund amount"
                      />
                      <input
                        value={refundReason}
                        onChange={(event) => setRefundReason(event.target.value)}
                        className="co-input"
                        placeholder="Reason for refund"
                      />
                      <Button
                        variant="gold"
                        disabled={
                          refundBusy ||
                          refundReason.trim().length < 3 ||
                          refundAmount <= 0 ||
                          refundAmount > order.total
                        }
                        onClick={async () => {
                          setRefundBusy(true);
                          setRefundError(null);
                          try {
                            const id = await onRequestRefund({
                              orderId: order.id,
                              amount: refundAmount,
                              reason: refundReason.trim(),
                            });
                            setRefundRequested(id);
                          } catch (error) {
                            setRefundError(
                              error instanceof Error ? error.message : "Unable to request refund.",
                            );
                          } finally {
                            setRefundBusy(false);
                          }
                        }}
                      >
                        {refundBusy ? "Submitting…" : "Submit request"}
                      </Button>
                    </div>
                  </div>
                )}
              </React.Fragment>
            ))
          )}
        </div>
      </div>
    </MobileScreen>
  );
}

export function InboxView({
  customers,
  onSend,
  bottomNav,
  showToast,
}: {
  customers: Customer[];
  onSend: (
    customerId: string,
    payload: { channel: "sms" | "email"; subject?: string; message: string },
  ) => Promise<void>;
  bottomNav: React.ReactNode;
  showToast: (message: string) => void;
}) {
  const [selectedId, setSelectedId] = useState(customers[0]?.id ?? "");
  const [channel, setChannel] = useState<"sms" | "email">("sms");
  const [message, setMessage] = useState("");
  const selected = customers.find((customer) => customer.id === selectedId) ?? customers[0];
  const send = async () => {
    if (!selected || !message.trim()) return;
    await onSend(selected.id, {
      channel,
      message: message.trim(),
      subject: channel === "email" ? "A message from Covert Tickets" : undefined,
    });
    setMessage("");
    showToast(`Mock ${channel.toUpperCase()} queued for ${selected.name}.`);
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Unified Inbox"
          subtitle="Fan replies, delivery history, and direct outreach"
        />
      }
      bottomBar={bottomNav}
      fullHeight
    >
      <div className="flex-1 min-h-0 grid md:grid-cols-[280px_1fr] bg-[#0D0F14]">
        <aside className="border-r border-white/[0.07] overflow-y-auto p-3">
          {customers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onClick={() => setSelectedId(customer.id)}
              className={`w-full text-left p-3 rounded-xl mb-1 transition-colors ${selected?.id === customer.id ? "bg-[#20232C] border border-white/[0.09]" : "hover:bg-white/[0.03]"}`}
            >
              <div className="flex justify-between gap-3">
                <span className="text-[14px] font-bold truncate">{customer.name}</span>
                <span className="text-[11px] text-[#777D8A]">{customer.commsLog?.length ?? 0}</span>
              </div>
              <p className="text-[12px] text-[#8C92A0] truncate mt-1">
                {customer.commsLog?.at(-1)?.message ?? "No conversation yet"}
              </p>
            </button>
          ))}
        </aside>
        <section className="min-h-0 flex flex-col">
          {selected ? (
            <>
              <div className="px-4 md:px-6 py-3 border-b border-white/[0.07]">
                <p className="font-bold">{selected.name}</p>
                <p className="text-[12px] text-[#8C92A0]">
                  {selected.phone} · {selected.email}
                </p>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-3">
                {(selected.commsLog ?? []).map((entry) => (
                  <div
                    key={entry.id}
                    className="ml-auto max-w-[78%] bg-[#222630] border border-white/[0.08] rounded-2xl rounded-br-md px-4 py-3"
                  >
                    <p className="text-[11px] uppercase font-bold text-[#F5A524] mb-1">
                      {entry.channel}
                    </p>
                    <p className="text-[14px] leading-relaxed">{entry.message}</p>
                    <p className="text-[11px] text-[#737987] mt-2">{dateTime(entry.sentAt)}</p>
                  </div>
                ))}
                {(selected.commsLog ?? []).length === 0 && (
                  <div className="h-full flex flex-col items-center justify-center text-center text-[#8C92A0]">
                    <Inbox size={30} className="mb-3" />
                    <p>No messages yet.</p>
                  </div>
                )}
              </div>
              <div className="p-3 md:p-4 border-t border-white/[0.07] flex gap-2">
                <select
                  value={channel}
                  onChange={(event) => setChannel(event.target.value as "sms" | "email")}
                  className="co-input w-24"
                  aria-label="Message channel"
                >
                  <option value="sms">SMS</option>
                  <option value="email">Email</option>
                </select>
                <input
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void send();
                  }}
                  className="co-input flex-1"
                  placeholder="Write a mock message…"
                />
                <Button onClick={() => void send()} disabled={!message.trim()}>
                  <Send size={16} /> <span className="hidden sm:inline">Send</span>
                </Button>
              </div>
            </>
          ) : (
            <div className="m-auto text-[#8C92A0]">Select a fan.</div>
          )}
        </section>
      </div>
    </MobileScreen>
  );
}

export function ReportsView({
  events,
  orders,
  tickets,
  auditEvents,
  bottomNav,
}: {
  events: Event[];
  orders: Order[];
  tickets: TicketRecord[];
  auditEvents: AuditEvent[];
  bottomNav: React.ReactNode;
}) {
  const [eventFilter, setEventFilter] = useState("all");
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);
  const shownEvents = events.filter(
    (event) => !event.isTemplate && (eventFilter === "all" || event.id === eventFilter),
  );
  const shownOrders = orders.filter(
    (order) => eventFilter === "all" || order.eventId === eventFilter,
  );
  const shownTickets = tickets.filter(
    (ticket) => eventFilter === "all" || ticket.eventId === eventFilter,
  );
  const confirmedOrders = shownOrders.filter(
    (order) => order.status === "confirmed" && order.paymentStatus !== "failed",
  );
  const issued = shownTickets.filter(
    (ticket) => ticket.status !== "revoked" && ticket.status !== "refunded",
  ).length;
  const checkedIn = shownTickets.filter((ticket) => ticket.checkedIn).length;
  const gross = confirmedOrders.reduce((sum, order) => sum + order.total, 0);
  const refunds = shownOrders
    .filter((order) => order.status === "refunded" || order.paymentStatus === "refunded")
    .reduce((sum, order) => sum + order.total, 0);
  const discounts = confirmedOrders.reduce((sum, order) => sum + order.discount, 0);
  const fees = confirmedOrders.reduce((sum, order) => sum + order.serviceFee, 0);
  const averageOrder = confirmedOrders.length ? gross / confirmedOrders.length : 0;
  const reportEvents = shownEvents.map((event) => {
    const eventOrders = shownOrders.filter((order) => order.eventId === event.id);
    const eventTickets = shownTickets.filter((ticket) => ticket.eventId === event.id);
    const capacity = event.tiers.reduce((sum, tier) => sum + tier.quantity, 0);
    const eventIssued = eventTickets.filter(
      (ticket) => ticket.status !== "revoked" && ticket.status !== "refunded",
    ).length;
    const eventCheckedIn = eventTickets.filter((ticket) => ticket.checkedIn).length;
    const eventGross = eventOrders
      .filter((order) => order.status === "confirmed" && order.paymentStatus !== "failed")
      .reduce((sum, order) => sum + order.total, 0);
    return {
      event,
      capacity,
      orders: eventOrders.length,
      issued: eventIssued,
      checkedIn: eventCheckedIn,
      gross: eventGross,
      fill: capacity ? Math.round((event.ticketsSold / capacity) * 100) : 0,
      attendance: eventIssued ? Math.round((eventCheckedIn / eventIssued) * 100) : 0,
    };
  });
  const channelRows = (["online", "door", "comp"] as const).map((channel) => {
    const channelOrders = shownOrders.filter((order) => order.channel === channel);
    return {
      channel,
      orders: channelOrders.length,
      tickets: channelOrders.reduce((sum, order) => sum + order.ticketIds.length, 0),
      revenue: channelOrders.reduce((sum, order) => sum + order.total, 0),
    };
  });
  const filename = `covert-ticket-report-${eventFilter === "all" ? "all-events" : eventFilter}-${new Date().toISOString().slice(0, 10)}`;

  const exportCsv = () => {
    setExporting("csv");
    const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows: unknown[][] = [
      [
        "Order ID",
        "Event ID",
        "Event",
        "Created",
        "Purchaser",
        "Email",
        "Phone",
        "Order status",
        "Payment status",
        "Channel",
        "Products",
        "Ticket count",
        "Subtotal",
        "Discount",
        "Fees and tax",
        "Total",
      ],
      ...shownOrders.map((order) => [
        order.id,
        order.eventId,
        order.eventName,
        order.createdAt,
        order.customerName,
        order.customerEmail,
        order.customerPhone,
        order.status,
        order.paymentStatus,
        order.channel,
        order.lineItems.map((item) => `${item.tierName} x${item.quantity}`).join("; "),
        order.ticketIds.length,
        order.subtotal.toFixed(2),
        order.discount.toFixed(2),
        order.serviceFee.toFixed(2),
        order.total.toFixed(2),
      ]),
    ];
    const csv = rows.map((row) => row.map(escape).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setExporting(null);
  };

  const exportPdf = async () => {
    setExporting("pdf");
    try {
      const [{ jsPDF }, { autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      const doc = new jsPDF({ unit: "pt", format: "letter" });
      const tableDoc = doc as typeof doc & { lastAutoTable: { finalY: number } };
      doc.setFillColor(25, 25, 27);
      doc.rect(0, 0, 612, 792, "F");
      doc.setTextColor(245, 165, 36);
      doc.setFontSize(11);
      doc.text("COVERT TICKETS", 44, 48);
      doc.setTextColor(245, 245, 243);
      doc.setFontSize(23);
      doc.text("Sales & Attendance Report", 44, 78);
      doc.setTextColor(170, 170, 176);
      doc.setFontSize(9);
      doc.text(
        `${new Date().toLocaleString()} · ${eventFilter === "all" ? "All events" : shownEvents[0]?.name || eventFilter}`,
        44,
        98,
      );
      const darkStyles = {
        fillColor: [35, 35, 38] as [number, number, number],
        textColor: [245, 245, 243] as [number, number, number],
        lineColor: [66, 66, 70] as [number, number, number],
        fontSize: 8,
      };
      autoTable(doc, {
        startY: 122,
        head: [["Gross", "Refunded", "Orders", "Average", "Issued", "Checked in"]],
        body: [
          [
            money(gross),
            money(refunds),
            confirmedOrders.length,
            money(averageOrder),
            issued,
            checkedIn,
          ],
        ],
        theme: "grid",
        styles: darkStyles,
        headStyles: { fillColor: [245, 165, 36], textColor: [22, 15, 2] },
      });
      autoTable(doc, {
        startY: tableDoc.lastAutoTable.finalY + 22,
        head: [["Event", "Date", "Capacity", "Sold", "Checked", "Fill", "Attendance", "Gross"]],
        body: reportEvents.map((row) => [
          row.event.name,
          row.event.date,
          row.capacity,
          row.event.ticketsSold,
          row.checkedIn,
          `${row.fill}%`,
          `${row.attendance}%`,
          money(row.gross),
        ]),
        theme: "grid",
        styles: darkStyles,
        headStyles: { fillColor: [54, 54, 58], textColor: [245, 165, 36] },
      });
      autoTable(doc, {
        startY: tableDoc.lastAutoTable.finalY + 22,
        head: [["Order", "Event", "Purchaser", "Channel", "Status", "Tickets", "Total"]],
        body: shownOrders.map((order) => [
          order.id,
          order.eventName,
          order.customerName,
          order.channel,
          `${order.status} / ${order.paymentStatus}`,
          order.ticketIds.length,
          money(order.total),
        ]),
        theme: "grid",
        styles: { fontSize: 7.5 },
        headStyles: { fillColor: [54, 54, 58], textColor: [245, 165, 36] },
      });
      doc.save(`${filename}.pdf`);
    } finally {
      setExporting(null);
    }
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Reports"
          subtitle="Sales, attendance, channels, and operational activity"
          rightAction={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                disabled={Boolean(exporting)}
                onClick={exportCsv}
                className="min-h-10 px-3"
              >
                <Download size={16} /> <span className="hidden sm:inline">CSV</span>
              </Button>
              <Button
                variant="primary"
                disabled={Boolean(exporting)}
                onClick={() => void exportPdf()}
                className="min-h-10 px-3"
              >
                <FileText size={16} /> <span className="hidden sm:inline">PDF</span>
              </Button>
            </div>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[16px] font-bold">Reporting scope</p>
            <p className="text-[14px] text-muted-foreground">
              The on-screen report and both exports use this event filter.
            </p>
          </div>
          <select
            className="co-input min-h-11 sm:max-w-xs"
            value={eventFilter}
            onChange={(event) => setEventFilter(event.target.value)}
            aria-label="Report event"
          >
            <option value="all">All events</option>
            {events
              .filter((event) => !event.isTemplate)
              .map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-8">
          <Metric label="Gross sales" value={money(gross)} icon={CircleDollarSign} />
          <Metric label="Refunded" value={money(refunds)} icon={RefreshCcw} />
          <Metric label="Discounts" value={money(discounts)} icon={ShoppingBag} />
          <Metric label="Fees & tax" value={money(fees)} icon={CircleDollarSign} />
          <Metric label="Orders" value={String(confirmedOrders.length)} icon={ShoppingBag} />
          <Metric label="Avg. order" value={money(averageOrder)} icon={Activity} />
          <Metric label="Issued" value={String(issued)} icon={TicketCheck} />
          <Metric
            label="Attendance"
            value={`${issued ? Math.round((checkedIn / issued) * 100) : 0}%`}
            icon={Users}
          />
        </div>

        <Card className="overflow-hidden !p-0">
          <div className="border-b border-white/[0.07] px-5 py-4">
            <h2 className="text-[17px] font-bold">Event performance</h2>
            <p className="mt-1 text-[14px] text-muted-foreground">
              Capacity, conversion, revenue, and door performance.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead className="bg-white/[0.035] text-[13px] text-muted-foreground">
                <tr>
                  {[
                    "Event",
                    "Capacity",
                    "Orders",
                    "Sold",
                    "Issued",
                    "Checked in",
                    "Fill",
                    "Attendance",
                    "Gross",
                  ].map((label) => (
                    <th key={label} className="px-4 py-3 font-semibold">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-[14px]">
                {reportEvents.map((row) => (
                  <tr key={row.event.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{row.event.name}</p>
                      <p className="text-[12px] text-muted-foreground">
                        {row.event.date} · {row.event.venue}
                      </p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{row.capacity}</td>
                    <td className="px-4 py-3 tabular-nums">{row.orders}</td>
                    <td className="px-4 py-3 tabular-nums">{row.event.ticketsSold}</td>
                    <td className="px-4 py-3 tabular-nums">{row.issued}</td>
                    <td className="px-4 py-3 tabular-nums">{row.checkedIn}</td>
                    <td className="px-4 py-3 tabular-nums">{row.fill}%</td>
                    <td className="px-4 py-3 tabular-nums">{row.attendance}%</td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{money(row.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <Card>
            <h2 className="mb-4 text-[17px] font-bold">Sales channels</h2>
            <div className="space-y-3">
              {channelRows.map((row) => (
                <div
                  key={row.channel}
                  className="flex items-center justify-between rounded-xl border border-white/[0.07] p-3"
                >
                  <div>
                    <p className="text-[14px] font-semibold capitalize">{row.channel}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {row.orders} orders · {row.tickets} tickets
                    </p>
                  </div>
                  <p className="text-[15px] font-bold tabular-nums">{money(row.revenue)}</p>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <h2 className="mb-4 text-[17px] font-bold">Audit trail</h2>
            <div className="max-h-[420px] space-y-3 overflow-y-auto">
              {auditEvents.slice(0, 50).map((entry) => (
                <div key={entry.id} className="border-b border-white/[0.06] pb-3 last:border-0">
                  <div className="flex items-start gap-2">
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-primary" />
                    <div>
                      <p className="text-[14px] font-semibold">{entry.action}</p>
                      <p className="text-[13px] text-muted-foreground">{entry.subject}</p>
                      <p className="mt-1 text-[12px] text-[#777D8A]">
                        {entry.actor} · {dateTime(entry.timestamp)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
              {!auditEvents.length && (
                <p className="py-8 text-center text-[14px] text-muted-foreground">
                  No audit entries match this report yet.
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </MobileScreen>
  );
}

export function BasicReportsView({
  events,
  orders,
  tickets,
  auditEvents,
  bottomNav,
}: {
  events: Event[];
  orders: Order[];
  tickets: TicketRecord[];
  auditEvents: AuditEvent[];
  bottomNav: React.ReactNode;
}) {
  const checkedIn = tickets.filter((ticket) => ticket.checkedIn).length;
  const issued = tickets.filter((ticket) => ticket.status !== "revoked").length;
  return (
    <MobileScreen
      header={
        <MobileHeader title="Reports" subtitle="Sales, attendance, and operational activity" />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Metric
            label="Demo revenue"
            value={money(orders.reduce((sum, order) => sum + order.total, 0))}
            icon={CircleDollarSign}
          />
          <Metric label="Tickets issued" value={String(issued)} icon={TicketCheck} />
          <Metric label="Checked in" value={String(checkedIn)} icon={Activity} />
          <Metric
            label="Attendance rate"
            value={`${issued ? Math.round((checkedIn / issued) * 100) : 0}%`}
            icon={Users}
          />
        </div>
        <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
          <Card>
            <h2 className="text-[16px] font-bold mb-4">Event performance</h2>
            <div className="space-y-4">
              {events
                .filter((event) => !event.isTemplate)
                .map((event) => {
                  const capacity = event.tiers.reduce((sum, tier) => sum + tier.quantity, 0) || 1;
                  const pct = Math.min(100, Math.round((event.ticketsSold / capacity) * 100));
                  return (
                    <div key={event.id}>
                      <div className="flex justify-between gap-4 mb-2">
                        <div>
                          <p className="text-[14px] font-semibold">{event.name}</p>
                          <p className="text-[12px] text-[#8C92A0]">
                            {event.ticketsSold} sold · {event.checkedIn} scanned
                          </p>
                        </div>
                        <span className="text-[13px] font-bold">{pct}%</span>
                      </div>
                      <div className="h-2 bg-white/[0.05] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#F5A524] rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          </Card>
          <Card>
            <h2 className="text-[16px] font-bold mb-4">Audit trail</h2>
            <div className="space-y-3 max-h-[420px] overflow-y-auto">
              {auditEvents.slice(0, 12).map((entry) => (
                <div key={entry.id} className="pb-3 border-b border-white/[0.06] last:border-0">
                  <div className="flex items-start gap-2">
                    <ShieldCheck size={15} className="text-[#F5A524] mt-0.5 shrink-0" />
                    <div>
                      <p className="text-[13px] font-semibold">{entry.action}</p>
                      <p className="text-[12px] text-[#8C92A0]">{entry.subject}</p>
                      <p className="text-[11px] text-[#676C7A] mt-1">
                        {entry.actor} · {dateTime(entry.timestamp)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </MobileScreen>
  );
}

export function SettingsView({
  providerState,
  scannerDevices,
  scannerAssignments,
  events,
  operationalStatus,
  onRevokeScannerDevice,
  onSetScannerAssignment,
  onResetDemo,
  onPreviewStore,
  onOpenScanner,
  bottomNav,
}: {
  providerState: ProviderState;
  scannerDevices: ScannerDevice[];
  scannerAssignments: ScannerAssignment[];
  events: Event[];
  operationalStatus: import("../types").OperationalStatus[];
  onRevokeScannerDevice: (deviceId: string) => Promise<void>;
  onSetScannerAssignment: (input: {
    eventId: string;
    userId: string;
    active: boolean;
    validFrom?: string;
    validUntil?: string;
  }) => Promise<void>;
  onResetDemo: () => Promise<void>;
  onPreviewStore: () => void;
  onOpenScanner: () => void;
  bottomNav: React.ReactNode;
}) {
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [assignmentEvent, setAssignmentEvent] = useState<Record<string, string>>({});
  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Settings & Readiness"
          subtitle={
            providerState.dataMode === "mock"
              ? "Standalone mock environment"
              : "Shared Supabase production workspace"
          }
        />
      }
      bottomBar={bottomNav}
    >
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-[16px]">Operational health</h2>
              <p className="text-[13px] text-[#8C92A0] mt-1">
                Authorized aggregates; sensitive webhook and delivery payloads stay server-only.
              </p>
            </div>
            <StatusPill
              tone={
                operationalStatus.some(
                  (row) => row.failedOutbox || row.inventoryViolations || row.webhookFailures,
                )
                  ? "danger"
                  : "success"
              }
            >
              {operationalStatus.length ? "Monitored" : "No events"}
            </StatusPill>
          </div>
          <div className="mt-4 space-y-3">
            {operationalStatus.map((row) => {
              const event = row.eventId;
              const critical =
                row.failedOutbox +
                row.inventoryViolations +
                row.webhookFailures +
                row.providerMismatches;
              return (
                <div key={event} className="rounded-xl border border-white/[0.07] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="truncate text-[13px] font-bold">{event}</p>
                    <StatusPill
                      tone={
                        critical
                          ? "danger"
                          : row.unresolvedAlerts || row.scanConflicts
                            ? "warning"
                            : "success"
                      }
                    >
                      {critical ? `${critical} critical` : "Healthy"}
                    </StatusPill>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[11px] text-[#8C92A0]">
                    <span>{row.pendingOutbox} queued</span>
                    <span>{row.expiringHolds} holds expiring</span>
                    <span>{row.scanConflicts} scan conflicts</span>
                    <span>{row.failedOutbox} delivery failures</span>
                    <span>{row.webhookFailures} webhook failures</span>
                    <span>{row.providerMismatches} provider mismatch</span>
                    <span>{row.unresolvedAlerts} alerts</span>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
        <Card>
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#F5A524]/10 text-[#F5A524] flex items-center justify-center">
              <Database size={20} />
            </div>
            <div>
              <h2 className="font-bold text-[16px]">Provider status</h2>
              <p className="text-[13px] text-[#8C92A0] mt-1">
                All integrations are intentionally isolated adapters.
              </p>
            </div>
          </div>
          <div className="mt-5 divide-y divide-white/[0.06]">
            <ProviderRow
              icon={Database}
              label="Data"
              value={providerState.dataMode === "mock" ? "IndexedDB mock" : "Supabase"}
            />
            <ProviderRow
              icon={CircleDollarSign}
              label="Payments"
              value={providerState.payment === "demo" ? "Demo only" : providerState.payment}
            />
            <ProviderRow
              icon={Mail}
              label="Email"
              value={providerState.email === "mock" ? "Mock Resend adapter" : "Resend"}
            />
            <ProviderRow
              icon={Smartphone}
              label="SMS"
              value={providerState.sms === "mock" ? "Mock Twilio adapter" : "Twilio"}
            />
          </div>
        </Card>
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-[16px]">Scanner devices</h2>
              <p className="text-[13px] text-[#8C92A0] mt-1">
                Enrolled browser keys and revocation status.
              </p>
            </div>
            <StatusPill
              tone={
                scannerDevices.some((device) => device.status === "active") ? "success" : "neutral"
              }
            >
              {scannerDevices.filter((device) => device.status === "active").length} active
            </StatusPill>
          </div>
          {deviceError && (
            <p className="mt-3 rounded-lg bg-red-500/10 p-2 text-xs text-red-300">{deviceError}</p>
          )}
          <div className="mt-4 divide-y divide-white/[0.06]">
            {scannerDevices.length === 0 && (
              <p className="py-5 text-[13px] text-[#8C92A0]">No scanners have been enrolled.</p>
            )}
            {scannerDevices.map((device) => (
              <div key={device.id} className="py-3 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-bold truncate">{device.name}</p>
                    <StatusPill tone={device.status === "active" ? "success" : "danger"}>
                      {device.status}
                    </StatusPill>
                  </div>
                  <p className="mt-1 text-[11px] text-[#737987] truncate">
                    Enrolled {dateTime(device.createdAt)}
                    {device.lastSeenAt ? ` · Last seen ${dateTime(device.lastSeenAt)}` : ""}
                  </p>
                  <p className="mt-0.5 text-[10px] font-mono text-[#676C7A] truncate">
                    {device.id}
                  </p>
                  {device.status === "active" && (
                    <div className="mt-2 space-y-1.5">
                      {scannerAssignments
                        .filter((assignment) => assignment.userId === device.userId)
                        .map((assignment) => (
                          <div
                            key={assignment.eventId}
                            className="flex items-center gap-2 text-[11px] text-[#A7ACB8]"
                          >
                            <span className="min-w-0 flex-1 truncate">
                              {events.find((event) => event.id === assignment.eventId)?.name ||
                                assignment.eventId}
                            </span>
                            <button
                              type="button"
                              className="text-red-300"
                              onClick={async () => {
                                try {
                                  await onSetScannerAssignment({
                                    eventId: assignment.eventId,
                                    userId: device.userId,
                                    active: false,
                                  });
                                } catch (error) {
                                  setDeviceError(
                                    error instanceof Error
                                      ? error.message
                                      : "Unable to remove assignment.",
                                  );
                                }
                              }}
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      <div className="flex gap-2">
                        <select
                          aria-label={`Event assignment for ${device.name}`}
                          className="co-input py-1.5 text-xs"
                          value={assignmentEvent[device.id] || ""}
                          onChange={(e) =>
                            setAssignmentEvent({ ...assignmentEvent, [device.id]: e.target.value })
                          }
                        >
                          <option value="">Assign event…</option>
                          {events
                            .filter((event) => event.status !== "Ended" && !event.isPast)
                            .map((event) => (
                              <option key={event.id} value={event.id}>
                                {event.name}
                              </option>
                            ))}
                        </select>
                        <Button
                          variant="secondary"
                          className="px-3 text-xs"
                          disabled={!assignmentEvent[device.id]}
                          onClick={async () => {
                            const eventId = assignmentEvent[device.id];
                            if (!eventId) return;
                            try {
                              setDeviceError(null);
                              await onSetScannerAssignment({
                                eventId,
                                userId: device.userId,
                                active: true,
                              });
                              setAssignmentEvent({ ...assignmentEvent, [device.id]: "" });
                            } catch (error) {
                              setDeviceError(
                                error instanceof Error
                                  ? error.message
                                  : "Unable to assign scanner.",
                              );
                            }
                          }}
                        >
                          Assign
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
                {device.status === "active" && (
                  <Button
                    variant="ghost"
                    disabled={revokingId === device.id}
                    className="text-xs text-red-300"
                    onClick={async () => {
                      setRevokingId(device.id);
                      setDeviceError(null);
                      try {
                        await onRevokeScannerDevice(device.id);
                      } catch (error) {
                        setDeviceError(
                          error instanceof Error ? error.message : "Unable to revoke scanner.",
                        );
                      } finally {
                        setRevokingId(null);
                      }
                    }}
                  >
                    {revokingId === device.id ? "Revoking…" : "Revoke"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>
        {providerState.dataMode === "mock" && (
          <div className="space-y-4">
            <Card>
              <h2 className="font-bold text-[16px]">Experience testing</h2>
              <p className="text-[13px] text-[#8C92A0] mt-1 mb-4">
                Move between isolated product surfaces without impersonating a production identity.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={onPreviewStore}>Open fan store</Button>
                <Button variant="secondary" onClick={onOpenScanner}>
                  Open scanner
                </Button>
              </div>
            </Card>
            <Card>
              <h2 className="font-bold text-[16px]">Development data</h2>
              <p className="text-[13px] text-[#8C92A0] mt-1 mb-4">
                Reset events, fans, orders, messages, and scan history to deterministic seeds.
              </p>
              <Button variant="secondary" onClick={() => void onResetDemo()}>
                <RefreshCcw size={16} /> Reset demo data
              </Button>
            </Card>
          </div>
        )}
      </div>
    </MobileScreen>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}) {
  return (
    <Card className="min-w-0">
      <Icon size={18} className="text-[#F5A524] mb-3" />
      <p className="text-[12px] font-semibold text-[#8C92A0]">{label}</p>
      <p className="text-[20px] md:text-[24px] font-bold tracking-tight truncate mt-1">{value}</p>
    </Card>
  );
}

function ProviderRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <span className="flex items-center gap-2 text-[13px] text-[#AEB3BF]">
        <Icon size={15} /> {label}
      </span>
      <StatusPill tone="success">{value}</StatusPill>
    </div>
  );
}
