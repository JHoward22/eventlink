/**
 * Tickets sold on other platforms, scanned at an EventLink door. Plain functions with no imports,
 * shared by the edge functions, the app and its tests. EventLink only reads from other platforms;
 * nothing here writes back to them.
 */

export type ExternalPlatform = "eventbrite" | "posh";

/** One imported ticket (an Eventbrite attendee, or a Posh order that may admit several people). */
export type ExternalTicketInput = {
  platform: ExternalPlatform;
  externalEventRef: string;
  externalOrderRef: string;
  externalAttendeeRef: string;
  barcode: string | null;
  holderName: string;
  email: string;
  phone: string;
  ticketType: string;
  admissions: number;
  status: "valid" | "cancelled" | "refunded";
  /** What the other platform says was paid, in cents (when it says). */
  amountMinor?: number;
  currency?: string;
};

/** An EventLink ticket credential is a signed token (header.body.signature); anything else is a plain code. */
export function isEventLinkCredential(code: string): boolean {
  return /^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{16,}$/.test(code.trim());
}

/**
 * Does a scanned QR match an imported barcode? Eventbrite doesn't document what its QR holds, so
 * the barcode can be the whole code or part of it (a long enough barcode, to avoid false matches).
 */
export function scannedMatchesBarcode(scanned: string, barcode: string): boolean {
  const code = scanned.trim();
  if (!code || !barcode) return false;
  return code === barcode || (barcode.length >= 8 && code.includes(barcode));
}

// ---------------------------------------------------------------------------------------------
// Eventbrite
// ---------------------------------------------------------------------------------------------

type EventbriteAttendee = {
  id?: string;
  order_id?: string;
  event_id?: string;
  ticket_class_name?: string;
  status?: string;
  cancelled?: boolean;
  refunded?: boolean;
  profile?: {
    name?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
    cell_phone?: string;
  };
  barcodes?: { barcode?: string | null; status?: string }[];
  /** Eventbrite's money in minor units (cents), e.g. {gross: {currency: "USD", value: 2599}}. */
  costs?: { gross?: { currency?: string; value?: number | string | null } | null } | null;
};

/** A money string as cents: "$1,234.50" → 123450. Null when it isn't an amount. */
export function moneyToMinor(value: string): number | null {
  const cleaned = value.replace(/[^0-9.,-]/g, "").trim();
  if (!cleaned || /-/.test(cleaned)) return null;
  // "1.234,50" (European) or "1,234.50": the last separator followed by 1-2 digits is the decimal.
  const match = cleaned.match(/^(.*?)([.,](\d{1,2}))?$/);
  if (!match) return null;
  const whole = (match[1] || "").replace(/[.,]/g, "");
  const cents = (match[3] || "").padEnd(2, "0");
  if (!/^\d*$/.test(whole) || (whole === "" && !match[3])) return null;
  const amount = Number(whole || "0") * 100 + Number(cents || "0");
  return Number.isSafeInteger(amount) && amount <= 100_000_000 ? amount : null;
}

function eventbriteAmount(attendee: EventbriteAttendee): {
  amountMinor?: number;
  currency?: string;
} {
  const gross = attendee.costs?.gross;
  const value = gross?.value === null || gross?.value === undefined ? NaN : Number(gross.value);
  if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) return {};
  const currency = String(gross?.currency || "USD").toUpperCase();
  return { amountMinor: value, currency: /^[A-Z]{3}$/.test(currency) ? currency : "USD" };
}

/** An Eventbrite attendee as an EventLink door ticket (read-only import). */
export function eventbriteTicket(
  attendee: EventbriteAttendee,
  eventRef: string,
): ExternalTicketInput | null {
  if (!attendee.id) return null;
  const profile = attendee.profile || {};
  const barcode = (attendee.barcodes || []).find((b) => b.barcode)?.barcode || null;
  const refunded =
    attendee.refunded === true ||
    /refund/i.test(attendee.status || "") ||
    (attendee.barcodes || []).some((b) => b.status === "refunded");
  const cancelled =
    attendee.cancelled === true || /not attending|cancel/i.test(attendee.status || "");
  const name =
    (profile.name || "").trim() ||
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim();
  return {
    platform: "eventbrite",
    externalEventRef: attendee.event_id || eventRef,
    externalOrderRef: attendee.order_id || "",
    externalAttendeeRef: attendee.id,
    barcode,
    holderName: name || "Guest",
    email: (profile.email || "").trim().toLowerCase(),
    phone: (profile.cell_phone || "").trim(),
    ticketType: attendee.ticket_class_name || "",
    admissions: 1,
    status: refunded ? "refunded" : cancelled ? "cancelled" : "valid",
    ...eventbriteAmount(attendee),
  };
}

// ---------------------------------------------------------------------------------------------
// Posh guest list (Event Report CSV)
// ---------------------------------------------------------------------------------------------

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

const HEADERS: Record<string, string[]> = {
  order: ["order number", "order #", "order no", "order id", "order"],
  first: ["first name", "first"],
  last: ["last name", "last"],
  name: ["name", "full name", "guest name"],
  email: ["email", "email address"],
  phone: ["phone number", "phone", "mobile"],
  tickets: ["# of tickets", "tickets purchased", "number of tickets", "quantity", "tickets", "qty"],
  status: ["order status", "status"],
  type: ["ticket type", "ticket name", "ticket tier", "tier", "ticket"],
  price: ["ticket price", "price", "unit price", "price per ticket"],
  amount: [
    "total",
    "amount paid",
    "order total",
    "total paid",
    "amount",
    "gross",
    "gross sales",
    "revenue",
  ],
};

export type PoshImport = {
  rows: ExternalTicketInput[];
  /** Columns that were found, by what they mean. */
  columns: Record<string, string>;
  /** Columns it needs but couldn't find. */
  missing: string[];
  warnings: string[];
  /**
   * Each ticket type in the file (name "" = no type given), how many orders and tickets, and its
   * price per ticket when the file has one. What a guest paid = their type's price × tickets.
   */
  ticketTypes: { name: string; orders: number; tickets: number; priceMinor?: number }[];
};

/**
 * What each guest paid, from their ticket type's price × tickets bought. A guest whose order total
 * is in the file keeps it; a type without a price leaves the amount out.
 */
export function withTicketPrices(
  rows: ExternalTicketInput[],
  prices: Record<string, number | undefined>,
): ExternalTicketInput[] {
  return rows.map((row) => {
    if (row.amountMinor !== undefined) return row;
    const price = prices[row.ticketType];
    if (price === undefined || !Number.isInteger(price) || price < 0) return row;
    return { ...row, amountMinor: Math.min(price * row.admissions, 100_000_000), currency: "USD" };
  });
}

/** A Posh "Export event report" CSV as door tickets: one per order, admitting its number of tickets. */
export function poshGuestsFromCsv(text: string, eventRef = "posh"): PoshImport {
  const [header, ...body] = parseCsv(text);
  const columns: Record<string, string> = {};
  const index: Record<string, number> = {};
  const names = (header || []).map((h) => h.trim().toLowerCase());
  for (const [key, aliases] of Object.entries(HEADERS)) {
    const at = names.findIndex((name) => aliases.includes(name));
    if (at >= 0) {
      index[key] = at;
      columns[key] = header![at]!.trim();
    }
  }
  const missing: string[] = [];
  if (index["order"] === undefined) missing.push("Order Number");
  if (index["name"] === undefined && index["first"] === undefined)
    missing.push("First Name or Name");
  const warnings: string[] = [];
  if (missing.length) return { rows: [], columns, missing, warnings, ticketTypes: [] };

  const byOrder = new Map<string, ExternalTicketInput>();
  const csvPrices = new Map<string, number>();
  body.forEach((cells, i) => {
    const cell = (key: string) =>
      index[key] === undefined ? "" : (cells[index[key]!] || "").trim();
    const order = cell("order");
    if (!order) {
      warnings.push(`Row ${i + 2} has no order number, so it was skipped.`);
      return;
    }
    const tickets = Number.parseInt(cell("tickets") || "1", 10);
    const status = cell("status").toLowerCase();
    const ticketType = cell("type").slice(0, 200);
    const price = index["price"] !== undefined ? moneyToMinor(cell("price")) : null;
    if (price !== null && !csvPrices.has(ticketType)) csvPrices.set(ticketType, price);
    const name = cell("name") || [cell("first"), cell("last")].filter(Boolean).join(" ");
    if (byOrder.has(order))
      warnings.push(`Order ${order} appears more than once; the last row was used.`);
    byOrder.set(order, {
      platform: "posh",
      externalEventRef: eventRef,
      externalOrderRef: order,
      externalAttendeeRef: order,
      barcode: null,
      holderName: name || "Guest",
      email: cell("email").toLowerCase(),
      phone: cell("phone"),
      ticketType,
      admissions: Number.isFinite(tickets) && tickets > 0 ? Math.min(tickets, 100) : 1,
      status: /refund/.test(status) ? "refunded" : /cancel/.test(status) ? "cancelled" : "valid",
      ...(index["amount"] !== undefined && moneyToMinor(cell("amount")) !== null
        ? { amountMinor: moneyToMinor(cell("amount"))!, currency: "USD" }
        : {}),
    });
  });
  const rows = [...byOrder.values()];
  const types = new Map<
    string,
    { name: string; orders: number; tickets: number; priceMinor?: number }
  >();
  for (const row of rows) {
    const t = types.get(row.ticketType) || { name: row.ticketType, orders: 0, tickets: 0 };
    t.orders += 1;
    t.tickets += row.admissions;
    const price = csvPrices.get(row.ticketType);
    if (price !== undefined) t.priceMinor = price;
    types.set(row.ticketType, t);
  }
  return { rows, columns, missing, warnings, ticketTypes: [...types.values()] };
}

// ---------------------------------------------------------------------------------------------
// Attendance report (emailed after each event)
// ---------------------------------------------------------------------------------------------

export type AdmittedRow = {
  platform: string;
  occurredAt: string;
  holderName: string;
  orderRef: string;
  ticketType: string;
  staff: string;
  method: string;
};

export const PLATFORM_LABELS: Record<string, string> = {
  eventlink: "EventLink",
  eventbrite: "Eventbrite",
  posh: "Posh",
  unknown: "Unknown",
};

/** People let in, per platform, in a fixed order (EventLink, Eventbrite, Posh, then anything else). */
export function admittedByPlatform(
  rows: AdmittedRow[],
): { platform: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.platform, (counts.get(row.platform) || 0) + 1);
  const order = ["eventlink", "eventbrite", "posh"];
  return [...counts.entries()]
    .sort(
      ([a], [b]) =>
        (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b),
    )
    .map(([platform, count]) => ({
      platform,
      label: PLATFORM_LABELS[platform] || platform,
      count,
    }));
}

/** The report's CSV: one row per person let in. Names from other platforms can't become formulas. */
export function attendanceCsv(rows: AdmittedRow[]): string {
  const escape = (value: string) => {
    const text = value ?? "";
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const header = ["Name", "Platform", "Order number", "Ticket type", "Time (UTC)", "Staff", "How"];
  const lines = rows.map((row) =>
    [
      row.holderName,
      PLATFORM_LABELS[row.platform] || row.platform,
      row.orderRef,
      row.ticketType,
      row.occurredAt,
      row.staff,
      row.method === "manual" ? "Checked in by name" : "Scanned",
    ]
      .map(escape)
      .join(","),
  );
  return "﻿" + [header.map(escape).join(","), ...lines].join("\r\n");
}
