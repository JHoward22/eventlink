// @ts-nocheck -- ported prototype code; strict types pending
import React, { useMemo, useState } from "react";
import {
  Activity,
  CircleDollarSign,
  Database,
  Download,
  FileText,
  Mail,
  RefreshCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  TicketCheck,
  Users,
} from "lucide-react";
import type {
  AccessInfo,
  AuditEvent,
  AutomationRule,
  CancellationRequest,
  Customer,
  Event,
  Order,
  ProviderState,
  RefundRecord,
  ScannerAssignment,
  ScannerDevice,
  TicketRecord,
} from "../types";
import {
  Button,
  Card,
  MobileHeader,
  MobileScreen,
  Reveal,
  RevealStack,
  StickySectionHeader,
} from "./MobileShell";
import { hapticFeedback, hapticsEnabled, setHapticsEnabled } from "../haptics";
import type { ExportTable } from "../exportFiles";
import { ReportExportSheet, type ExportSection } from "./ReportExportSheet";
import { RefundSheet, isRefundable } from "./RefundSheet";
import { GuideView } from "./GuideView";
import { InstallAppView } from "./InstallAppView";
import type { RefundOrderInput } from "../types";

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
  tickets = [],
  cancellationRequests,
  refunds = [],
  onResolveCancellation,
  onRefundOrder,
  canRefund = true,
  bottomNav,
  onBack,
  title = "Orders",
  subtitle,
  embedded = false,
}: {
  /** Inside another screen (an event's Orders tab): no header, rail or scroll area of its own. */
  embedded?: boolean;
  orders: Order[];
  tickets?: TicketRecord[];
  cancellationRequests: CancellationRequest[];
  refunds?: RefundRecord[];
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  /** Refunds need the finance permission (owner/admin); without it the buttons are hidden. */
  onRefundOrder?: (input: RefundOrderInput) => Promise<{ status: string }>;
  canRefund?: boolean;
  bottomNav: React.ReactNode;
  onBack?: () => void;
  title?: string;
  subtitle?: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | Order["status"]>("all");
  const [refunding, setRefunding] = useState<{ order: Order; requestId?: string; reason?: string } | null>(null);
  const [resolvingCancellation, setResolvingCancellation] = useState<string | null>(null);
  const [cancellationError, setCancellationError] = useState<string | null>(null);
  const activeRefundOrders = useMemo(
    () => new Set(refunds.filter((refund) => ["requested", "processing"].includes(refund.status)).map((refund) => refund.orderId)),
    [refunds],
  );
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

  const body = (
    <>
      <div className="space-y-4">
        {cancellationRequests.some((request) => request.status === "requested") && (
          <Card className="space-y-3 border-primary/25">
            <div>
              <h2 className="font-bold">Cancellation requests</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Approving a paid order opens the refund so the buyer gets their money back.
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
                        const order = orders.find((o) => o.id === request.orderId);
                        if (order && isRefundable(order)) {
                          if (!onRefundOrder || !canRefund) {
                            setCancellationError("Only an owner or admin can refund paid orders.");
                            return;
                          }
                          setRefunding({ order, requestId: request.id, reason: request.reason || "Buyer asked to cancel" });
                          return;
                        }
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
            <option value="partially_refunded">Partly refunded</option>
            <option value="refunded">Refunded</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Metric
            label="Gross sales"
            value={money(orders.reduce((sum, order) => sum + order.total - (order.refundedAmount || 0), 0))}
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
                        order.paymentStatus === "disputed"
                          ? "danger"
                          : order.status === "confirmed"
                            ? "success"
                            : order.status === "refunded" || order.status === "partially_refunded"
                              ? "warning"
                              : "danger"
                      }
                    >
                      {order.paymentStatus === "disputed"
                        ? "disputed"
                        : order.status === "partially_refunded"
                          ? "partly refunded"
                          : order.status}
                    </StatusPill>
                  </div>
                  <p className="tabular-nums text-[15px] font-bold lg:text-right">
                    <span className="mr-2 text-[10px] uppercase tracking-wider text-muted-foreground lg:hidden">
                      Total
                    </span>
                    {money(order.total)}
                    {order.refundedAmount ? (
                      <span className="block text-[11px] font-medium text-amber-200">
                        −{money(order.refundedAmount)} refunded
                      </span>
                    ) : null}
                  </p>
                  {canRefund && onRefundOrder ? (
                    <Button
                      variant="ghost"
                      disabled={!isRefundable(order) || activeRefundOrders.has(order.id)}
                      onClick={() => setRefunding({ order })}
                      className="text-xs"
                    >
                      {activeRefundOrders.has(order.id) ? "Refund pending" : "Refund"}
                    </Button>
                  ) : (
                    <span />
                  )}
                </div>
              </React.Fragment>
            ))
          )}
        </div>
      </div>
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
    </>
  );

  if (embedded) return body;
  return (
    <MobileScreen
      header={
        <MobileHeader
          title={title}
          subtitle={subtitle || `${orders.length} orders across every sales channel`}
          onBack={onBack}
        />
      }
      bottomBar={bottomNav}
    >
      {body}
    </MobileScreen>
  );
}

const REPORT_RANGES = [
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "all", label: "All time", days: 0 },
  { id: "custom", label: "Custom", days: 0 },
] as const;

const ORDER_STATUS_FILTERS = [
  { id: "all", label: "All orders" },
  { id: "confirmed", label: "Paid" },
  { id: "partially_refunded", label: "Partly refunded" },
  { id: "refunded", label: "Refunded" },
  { id: "cancelled", label: "Cancelled" },
  { id: "disputed", label: "Disputed" },
] as const;

/** Money actually returned on an order (older data only marks the status). */
const refundedOf = (order: Order) =>
  order.refundedAmount ?? (order.status === "refunded" || order.paymentStatus === "refunded" ? order.total : 0);

export function ReportsView({
  events,
  orders,
  tickets,
  refunds: refundRecords = [],
  auditEvents,
  bottomNav,
  onBack,
}: {
  events: Event[];
  orders: Order[];
  tickets: TicketRecord[];
  refunds?: RefundRecord[];
  auditEvents: AuditEvent[];
  bottomNav: React.ReactNode;
  onBack?: (() => void) | undefined;
}) {
  const [eventFilter, setEventFilter] = useState("all");
  const [range, setRange] = useState<(typeof REPORT_RANGES)[number]["id"]>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<(typeof ORDER_STATUS_FILTERS)[number]["id"]>("all");
  /** Open export sheet, with the sections to start ticked. */
  const [exportOpen, setExportOpen] = useState<string[] | null>(null);
  const [from, to] = useMemo(() => {
    if (range === "custom") {
      return [
        customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : -Infinity,
        customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : Infinity,
      ];
    }
    const days = REPORT_RANGES.find((r) => r.id === range)?.days || 0;
    return [days ? Date.now() - days * 86400000 : -Infinity, Infinity];
  }, [range, customFrom, customTo]);
  const inRange = (value: string) => {
    const at = new Date(value).getTime();
    return at >= from && at <= to;
  };
  const matchesStatus = (order: Order) =>
    statusFilter === "all"
      ? true
      : statusFilter === "disputed"
        ? order.paymentStatus === "disputed"
        : order.status === statusFilter && order.paymentStatus !== "disputed";
  const shownEvents = events.filter(
    (event) => !event.isTemplate && (eventFilter === "all" || event.id === eventFilter),
  );
  const shownOrders = orders.filter(
    (order) =>
      (eventFilter === "all" || order.eventId === eventFilter) &&
      inRange(order.createdAt) &&
      matchesStatus(order),
  );
  const shownOrderIds = new Set(shownOrders.map((order) => order.id));
  const shownTickets = tickets.filter(
    (ticket) =>
      (eventFilter === "all" || ticket.eventId === eventFilter) &&
      (!ticket.orderId || shownOrderIds.has(ticket.orderId) || (statusFilter === "all" && inRange(ticket.purchasedAt))),
  );
  const shownRefunds = refundRecords.filter(
    (refund) =>
      (eventFilter === "all" || refund.eventId === eventFilter) &&
      inRange(refund.createdAt) &&
      (statusFilter === "all" || shownOrderIds.has(refund.orderId)),
  );
  const confirmedOrders = shownOrders.filter(
    (order) => !["failed", "pending"].includes(order.paymentStatus) && order.status !== "cancelled",
  );
  const issued = shownTickets.filter(
    (ticket) => ticket.status !== "revoked" && ticket.status !== "refunded",
  ).length;
  const checkedIn = shownTickets.filter((ticket) => ticket.checkedIn).length;
  const gross = confirmedOrders.reduce((sum, order) => sum + order.total, 0);
  const refunds = shownOrders.reduce((sum, order) => sum + refundedOf(order), 0);
  const discounts = confirmedOrders.reduce((sum, order) => sum + order.discount, 0);
  const fees = confirmedOrders.reduce((sum, order) => sum + order.serviceFee - (order.feeRefunded || 0), 0);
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
      .filter((order) => !["failed", "pending"].includes(order.paymentStatus) && order.status !== "cancelled")
      .reduce((sum, order) => sum + order.total - refundedOf(order), 0);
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
      revenue: channelOrders.reduce((sum, order) => sum + order.total - refundedOf(order), 0),
    };
  });
  const filename = `covert-ticket-report-${eventFilter === "all" ? "all-events" : eventFilter}-${new Date().toISOString().slice(0, 10)}`;

  const rangeLabel =
    range === "custom"
      ? `${customFrom || "start"} to ${customTo || "today"}`
      : REPORT_RANGES.find((r) => r.id === range)?.label || "All time";
  const scopeLabel = `${eventFilter === "all" ? "All events" : shownEvents[0]?.name || eventFilter} · ${rangeLabel}${
    statusFilter === "all" ? "" : ` · ${ORDER_STATUS_FILTERS.find((f) => f.id === statusFilter)?.label}`
  }`;
  const cents = (value: number) => Math.round(value * 100) / 100;

  /** Everything the export sheet can include, built from the same filtered data as the page. */
  const exportSections: ExportSection[] = [
    {
      id: "summary",
      label: "Summary",
      description: "Gross, refunds, orders, tickets and check-ins",
      table: {
        name: "Summary",
        rows: [
          ["Metric", "Value"],
          ["Report", scopeLabel],
          ["Generated", new Date().toLocaleString()],
          ["Gross sales", cents(gross)],
          ["Refunded", cents(refunds)],
          ["Net", cents(gross - refunds)],
          ["Discounts", cents(discounts)],
          ["Service fees (paid by buyers)", cents(fees)],
          ["Orders", confirmedOrders.length],
          ["Average order", cents(averageOrder)],
          ["Tickets issued", issued],
          ["Checked in", checkedIn],
          ...channelRows.map((row) => [`${row.channel} revenue`, cents(row.revenue)] as [string, number]),
        ],
      },
    },
    {
      id: "events",
      label: "Events",
      description: "Capacity, sales, fill rate and attendance per event",
      table: {
        name: "Events",
        rows: [
          ["Event", "Date", "Capacity", "Sold", "Orders", "Issued", "Checked in", "Fill %", "Attendance %", "Gross (after refunds)"],
          ...reportEvents.map((row) => [
            row.event.name,
            row.event.date,
            row.capacity,
            row.event.ticketsSold,
            row.orders,
            row.issued,
            row.checkedIn,
            row.fill,
            row.attendance,
            cents(row.gross),
          ]),
        ],
      },
    },
    {
      id: "orders",
      label: "Orders",
      description: "Every order with buyer, items, totals and refunds",
      table: {
        name: "Orders",
        rows: [
          ["Order ID", "Event", "Created", "Purchaser", "Email", "Phone", "Order status", "Payment status", "Channel", "Products", "Tickets", "Subtotal", "Discount", "Fees and tax", "Total", "Refunded"],
          ...shownOrders.map((order) => [
            order.id,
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
            cents(order.subtotal),
            cents(order.discount),
            cents(order.serviceFee),
            cents(order.total),
            cents(refundedOf(order)),
          ]),
        ],
      },
    },
    {
      id: "tickets",
      label: "Tickets & check-ins",
      description: "Each ticket, its holder and when they checked in",
      table: {
        name: "Tickets",
        rows: [
          ["Ticket code", "Event", "Ticket type", "Holder", "Email", "Order ID", "Price paid", "Status", "Checked in", "Checked in at", "Purchased"],
          ...shownTickets.map((ticket) => [
            ticket.code,
            ticket.eventName,
            ticket.tierName,
            ticket.customerName,
            ticket.customerEmail,
            ticket.orderId || "",
            cents(ticket.pricePaid),
            ticket.status || "valid",
            ticket.checkedIn ? "Yes" : "No",
            ticket.checkedInAt || "",
            ticket.purchasedAt,
          ]),
        ],
      },
    },
    {
      id: "refunds",
      label: "Refunds",
      description: "Amounts, fee part, reasons and who issued them",
      table: {
        name: "Refunds",
        rows: [
          ["Refund ID", "Date", "Order ID", "Event ID", "Buyer", "Amount", "Service fee part", "Tickets", "Status", "Reason", "Issued by"],
          ...shownRefunds.map((refund) => [
            refund.id,
            refund.createdAt,
            refund.orderId,
            refund.eventId,
            refund.purchaserName,
            cents(refund.amount),
            cents(refund.feeRefund || 0),
            refund.ticketCount ?? "",
            refund.status,
            refund.reason,
            refund.requestedBy || "",
          ]),
        ],
      },
    },
  ];

  /** The PDF: Covert cover header, then each chosen section as a table. */
  const buildPdf = async (tables: ExportTable[]) => {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const wide = tables.some((t) => (t.rows[0]?.length || 0) > 8);
    const doc = new jsPDF({ unit: "pt", format: "letter", orientation: wide ? "landscape" : "portrait" });
    const tableDoc = doc as typeof doc & { lastAutoTable: { finalY: number } };
    const width = doc.internal.pageSize.getWidth();
    doc.setFillColor(25, 25, 27);
    doc.rect(0, 0, width, 118, "F");
    doc.setTextColor(245, 165, 36);
    doc.setFontSize(11);
    doc.text("COVERT TICKETS", 44, 44);
    doc.setTextColor(245, 245, 243);
    doc.setFontSize(22);
    doc.text("Sales & Attendance Report", 44, 74);
    doc.setTextColor(170, 170, 176);
    doc.setFontSize(9);
    doc.text(`${scopeLabel} · ${new Date().toLocaleString()}`, 44, 96);
    let y = 140;
    tables.forEach((table) => {
      const [head, ...body] = table.rows;
      const display = (value: unknown, column: string) =>
        typeof value === "number" && /amount|total|gross|net|refund|fee|price|subtotal|discount|revenue|value|average|order\b/i.test(column) && !/orders|tickets|%/i.test(column)
          ? money(value)
          : String(value ?? "");
      doc.setTextColor(40, 40, 44);
      doc.setFontSize(12);
      if (y > doc.internal.pageSize.getHeight() - 80) {
        doc.addPage();
        y = 48;
      }
      doc.text(table.name, 44, y);
      autoTable(doc, {
        startY: y + 8,
        head: [(head || []).map(String)],
        body: body.map((row) =>
          table.name === "Summary"
            ? [String(row[0] ?? ""), typeof row[1] === "number" && !/orders|tickets|checked/i.test(String(row[0])) ? money(row[1]) : String(row[1] ?? "")]
            : row.map((value, i) => display(value, String(head?.[i] ?? ""))),
        ),
        theme: "grid",
        styles: { fontSize: 7.5, cellPadding: 3 },
        headStyles: { fillColor: [25, 25, 27], textColor: [245, 165, 36] },
        margin: { left: 44, right: 44 },
      });
      y = tableDoc.lastAutoTable.finalY + 28;
    });
    return doc.output("blob");
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Reports"
          subtitle="Sales, attendance, channels, and operational activity"
          onBack={onBack}
          rightAction={
            <Button
              variant="primary"
              onClick={() => setExportOpen(exportSections.map((section) => section.id))}
              className="min-h-10 px-3"
            >
              <Download size={16} /> <span className="hidden sm:inline">Export</span>
            </Button>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <RevealStack className="space-y-5">
        <section className="space-y-2.5">
          <StickySectionHeader label="Filters" />
        <div className="space-y-2">
          <p className="text-[13px] text-muted-foreground">The report and every export use these filters.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <select
              className="co-input min-h-11"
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
            <select
              className="co-input min-h-11"
              value={range}
              onChange={(event) => setRange(event.target.value as typeof range)}
              aria-label="Date range"
            >
              {REPORT_RANGES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
            <select
              className="co-input min-h-11"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
              aria-label="Order status"
            >
              {ORDER_STATUS_FILTERS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          {range === "custom" && (
            <div className="grid grid-cols-2 gap-2">
              <input type="date" className="co-input min-h-11" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} aria-label="From date" />
              <input type="date" className="co-input min-h-11" value={customTo} onChange={(e) => setCustomTo(e.target.value)} aria-label="To date" />
            </div>
          )}
        </div>
        </section>

        <section className="space-y-2.5">
          <StickySectionHeader label="Overview" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-8">
          <Metric label="Gross sales" value={money(gross)} icon={CircleDollarSign} />
          <Metric label="Refunded" value={money(refunds)} icon={RefreshCcw} />
          <Metric label="Discounts" value={money(discounts)} icon={ShoppingBag} />
          <Metric label="Service fees (buyers)" value={money(fees)} icon={CircleDollarSign} />
          <Metric label="Orders" value={String(confirmedOrders.length)} icon={ShoppingBag} />
          <Metric label="Avg. order" value={money(averageOrder)} icon={Activity} />
          <Metric label="Issued" value={String(issued)} icon={TicketCheck} />
          <Metric
            label="Attendance"
            value={`${issued ? Math.round((checkedIn / issued) * 100) : 0}%`}
            icon={Users}
          />
        </div>
        </section>

        <section className="space-y-2.5">
          <StickySectionHeader label="Events" />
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
        </section>

        <section className="space-y-2.5">
          <StickySectionHeader label="Refunds" />
        <Card className="overflow-hidden !p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
            <div>
              <h2 className="text-[17px] font-bold">Refunds</h2>
              <p className="mt-1 text-[14px] text-muted-foreground">
                {shownRefunds.length} refund{shownRefunds.length === 1 ? "" : "s"} ·{" "}
                {money(shownRefunds.filter((r) => r.status === "succeeded").reduce((s, r) => s + r.amount, 0))} returned
              </p>
            </div>
            <Button variant="secondary" disabled={!shownRefunds.length} onClick={() => setExportOpen(["refunds"])} className="min-h-10 px-3">
              <Download size={16} /> Export refunds
            </Button>
          </div>
          {shownRefunds.length === 0 ? (
            <p className="px-5 py-8 text-center text-[14px] text-muted-foreground">No refunds in this range.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left">
                <thead className="bg-white/[0.035] text-[13px] text-muted-foreground">
                  <tr>
                    {["Date", "Buyer", "Event", "Amount", "Status", "Reason", "Issued by"].map((label) => (
                      <th key={label} className="px-4 py-3 font-semibold">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] text-[14px]">
                  {shownRefunds.map((refund) => (
                    <tr key={refund.id}>
                      <td className="px-4 py-3 text-[13px] tabular-nums">{dateTime(refund.createdAt)}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{refund.purchaserName}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{refund.orderId.slice(0, 8)}</p>
                      </td>
                      <td className="px-4 py-3 text-[13px]">{events.find((e) => e.id === refund.eventId)?.name || refund.eventId}</td>
                      <td className="px-4 py-3 tabular-nums">
                        <p className="font-semibold">{money(refund.amount)}</p>
                        {refund.feeRefund ? <p className="text-[11px] text-muted-foreground">incl. {money(refund.feeRefund)} fee</p> : null}
                        {refund.ticketCount ? <p className="text-[11px] text-muted-foreground">{refund.ticketCount} ticket{refund.ticketCount === 1 ? "" : "s"}</p> : null}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill tone={refund.status === "succeeded" ? "success" : refund.status === "failed" ? "danger" : "warning"}>
                          {refund.status}
                        </StatusPill>
                        {refund.failureMessage && <p className="mt-1 max-w-[180px] text-[11px] text-red-300">{refund.failureMessage}</p>}
                      </td>
                      <td className="max-w-[220px] px-4 py-3 text-[13px] text-muted-foreground">{refund.reason}</td>
                      <td className="px-4 py-3 text-[13px] text-muted-foreground">{refund.requestedBy || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        </section>

        <section className="space-y-2.5">
          <StickySectionHeader label="Channels & activity" />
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
        </section>
      </RevealStack>
      {exportOpen && (
        <ReportExportSheet
          key={exportOpen.join(",")}
          sections={exportSections}
          initialChosen={exportOpen}
          filename={filename}
          title="Covert Tickets report"
          buildPdf={buildPdf}
          onClose={() => setExportOpen(null)}
        />
      )}
    </MobileScreen>
  );
}

export function SettingsView({
  providerState,
  automations,
  access,
  onResetDemo,
  onPreviewStore,
  onOpenScanner,
  onViewReports,
  onViewCRM,
  onViewMessages,
  onViewFinances,
  onViewPlatform,
  onViewTeam,
  onViewIntegrations,
  bottomNav,
}: {
  providerState: ProviderState;
  automations: AutomationRule[];
  access: AccessInfo;
  onResetDemo: () => Promise<void>;
  onPreviewStore: () => void;
  onOpenScanner: () => void;
  onViewReports?: () => void;
  onViewCRM?: () => void;
  onViewMessages?: () => void;
  onViewFinances?: () => void;
  onViewPlatform?: () => void;
  onViewTeam?: () => void;
  onViewIntegrations?: () => void;
  bottomNav: React.ReactNode;
}) {
  const [subPage, setSubPage] = useState<"notif-prefs" | "guide" | "install" | null>(null);
  const [haptics, setHaptics] = useState(hapticsEnabled);
  const [notifSales, setNotifSales] = useState(() => { try { return localStorage.getItem("notif-sales") !== "off"; } catch { return true; } });
  const [notifScans, setNotifScans] = useState(() => { try { return localStorage.getItem("notif-scans") !== "off"; } catch { return true; } });
  const [notifRefunds, setNotifRefunds] = useState(() => { try { return localStorage.getItem("notif-refunds") !== "off"; } catch { return true; } });

  const settingsRow = (label: string, desc: string, onClick: () => void, destructive = false) => (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center justify-between gap-3 px-4 py-4 border-b border-white/[0.05] last:border-b-0 text-left transition-colors hover:bg-white/[0.02] ${destructive ? "text-[#F87171]" : ""}`}
    >
      <div>
        <p className={`text-[14px] font-semibold ${destructive ? "text-[#F87171]" : "text-white"}`}>{label}</p>
        {desc && <p className="text-[12px] text-white/35 mt-0.5">{desc}</p>}
      </div>
      <svg width="7" height="12" viewBox="0 0 7 12" fill="none" className={`shrink-0 ${destructive ? "text-[#F87171]/40" : "text-white/25"}`}>
        <path d="M1 1l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </button>
  );

  const toggleRow = (label: string, desc: string, value: boolean, onToggle: (v: boolean) => void) => (
    <div className="flex items-center justify-between gap-3 px-4 py-4 border-b border-white/[0.05] last:border-b-0">
      <div>
        <p className="text-[14px] font-semibold text-white">{label}</p>
        {desc && <p className="text-[12px] text-white/35 mt-0.5">{desc}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        onClick={() => onToggle(!value)}
        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${value ? "bg-[#34D399]" : "bg-[#2B3040]"}`}
      >
        <div className={`w-5 h-5 bg-[#F0F1F5] rounded-full transition-transform ${value ? "translate-x-5" : "translate-x-0"}`} />
      </button>
    </div>
  );

  if (subPage === "install") {
    return <InstallAppView onBack={() => setSubPage(null)} bottomNav={bottomNav} />;
  }

  if (subPage === "guide") {
    return <GuideView access={access} onBack={() => setSubPage(null)} bottomNav={bottomNav} />;
  }

  if (subPage === "notif-prefs") {
    const save = (key: string, val: boolean) => { try { localStorage.setItem(key, val ? "on" : "off"); } catch { /* storage unavailable */ } };
    return (
      <MobileScreen
        header={<MobileHeader title="Notifications" onBack={() => setSubPage(null)} />}
        bottomBar={bottomNav}
      >
        <RevealStack className="space-y-3 max-w-[600px]">
          <p className="text-[13px] text-white/40">Control which in-app alerts appear in your Activity feed.</p>
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {toggleRow("New sales", "Alert when a ticket order is placed", notifSales, (v) => { setNotifSales(v); save("notif-sales", v); })}
            {toggleRow("Door scans", "Alert when a ticket is scanned at entry", notifScans, (v) => { setNotifScans(v); save("notif-scans", v); })}
            {toggleRow("Refund requests", "Alert when a fan requests a cancellation", notifRefunds, (v) => { setNotifRefunds(v); save("notif-refunds", v); })}
          </div>
        </RevealStack>
      </MobileScreen>
    );
  }

  return (
    <MobileScreen
      header={<MobileHeader title="Settings" />}
      bottomBar={bottomNav}
    >
      <div className="space-y-6 max-w-[600px]">
        {/* Each section rises in like the Home tiles; its label sticks while you scroll it. */}
        <Reveal as="section" index={0} className="space-y-2">
          <StickySectionHeader label="Help" />
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {settingsRow("Guide", "How to set up tickets, scan at the door, message fans and more", () => setSubPage("guide"))}
            {settingsRow("Install app", "Add Covert Tickets to your phone or computer; it opens offline too", () => setSubPage("install"))}
          </div>
        </Reveal>

        <Reveal as="section" index={1} className="space-y-2">
          <StickySectionHeader label="Organization" />
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {access.canManageTeam && onViewTeam && settingsRow("Team & access", "Full access, or the door scanner at every event or chosen events", onViewTeam)}
            {access.canManageTeam && onViewIntegrations && settingsRow("Integrations", "Connect Stripe, your email and Twilio accounts", onViewIntegrations)}
            {settingsRow("Notifications", "Push alerts for sales and door scans", () => setSubPage("notif-prefs"))}
          </div>
        </Reveal>

        <Reveal as="section" index={1} className="space-y-2">
          <StickySectionHeader label="Money & Campaigns" />
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {access.finance && onViewFinances && settingsRow("Finances", "Balance, withdrawals, refunds and payout account", onViewFinances)}
            {onViewMessages && settingsRow("Campaigns", `Blasts and automations · ${automations.filter((rule) => rule.enabled && !rule.systemKey).length} automations on`, onViewMessages)}
            {onViewReports && settingsRow("Reports", "Sales, refunds, attendance and exports", onViewReports)}
          </div>
        </Reveal>

        {access.platformAdmin && onViewPlatform && (
          <Reveal as="section" index={2} className="space-y-2">
            <StickySectionHeader label="Platform (owner)" />
            <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
              {settingsRow("Platform console", "Service fees, your fee balance and connected organizations", onViewPlatform)}
            </div>
          </Reveal>
        )}

        <Reveal as="section" index={3} className="space-y-2">
          <StickySectionHeader label="Scanner & Door Access" />
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {settingsRow("Open Scanner", "Launch door scan mode on this device", onOpenScanner)}
          </div>
        </Reveal>

        <Reveal as="section" index={4} className="space-y-2">
          <StickySectionHeader label="Fan Store" />
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {settingsRow("Preview Fan Store", "See the ticket buying experience as a fan", onPreviewStore)}
          </div>
        </Reveal>

        <Reveal as="section" index={5} className="space-y-2">
          <StickySectionHeader label="Data & App" />
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {onViewCRM && settingsRow("Customer CRM", "Fan profiles, event attendance, and contact lists", onViewCRM)}
            {toggleRow("Haptic feedback", "Feel a light tap on your phone when you press buttons and scan", haptics, (v) => {
              setHapticsEnabled(v);
              setHaptics(v);
              if (v) hapticFeedback("medium");
            })}
            <div className="flex items-center justify-between gap-3 px-4 py-4 border-b border-white/[0.05]">
              <div>
                <p className="text-[14px] font-semibold text-white">Data Mode</p>
                <p className="text-[12px] text-white/35 mt-0.5">{providerState.dataMode === "mock" ? "Local demo data" : "Supabase production"}</p>
              </div>
              <span className={`text-[12px] font-bold px-3 py-1 rounded-full ${providerState.dataMode === "mock" ? "bg-white/[0.07] text-white/50" : "bg-[#34D399]/15 text-[#34D399]"}`}>
                {providerState.dataMode === "mock" ? "Demo" : "Live"}
              </span>
            </div>
            {providerState.dataMode === "mock" && settingsRow("Reset Demo Data", "Restore events, fans, and orders to seed data", () => void onResetDemo(), false)}
          </div>
        </Reveal>

        <p className="text-[11px] text-white/20 text-center pt-4">FOURTH ROPE Ticket Platform · {new Date().getFullYear()}</p>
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
