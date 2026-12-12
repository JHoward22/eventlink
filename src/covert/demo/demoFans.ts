import type {
  Customer,
  Event,
  FanConsentState,
  FanProfile,
  FanRow,
  FanSource,
  FanStage,
  MockExternalTicket,
  Order,
  OrderSource,
  TicketRecord,
} from "../types";
import { normalizePhone } from "../fanFilter";

/**
 * The demo's fan list, built the way the database builds it: every buyer is a fan, and imported
 * Eventbrite/Posh guests join the fan with the same email, else the same phone; anyone left becomes
 * their own fan (id "fan-x-…") until a manager edits or merges them.
 */

type Snapshot = {
  customers: Customer[];
  orders: Order[];
  tickets: TicketRecord[];
  events: Event[];
  mockExternalTickets?: MockExternalTicket[];
  mockOrderSources?: Record<string, OrderSource>;
};

const STAGE: Record<string, FanStage> = {
  Lead: "lead",
  "Ticket Buyer": "ticket_buyer",
  "Repeat Fan": "repeat_fan",
  VIP: "vip",
};

export const emailStateOf = (c: Customer): FanConsentState =>
  c.emailState || (c.emailOptIn ? "opted_in" : "declined");
export const smsStateOf = (c: Customer): FanConsentState =>
  c.smsState || (c.smsOptIn ? "opted_in" : "declined");

const guestKey = (g: MockExternalTicket) =>
  `fan-x-${(g.email || normalizePhone(g.phone) || g.id).toLowerCase().replace(/[^a-z0-9+@._-]/g, "")}`;

/** Which fan each imported guest belongs to. */
export function guestFans(snapshot: Snapshot): Map<string, string> {
  const byEmail = new Map<string, string>();
  const byPhone = new Map<string, string>();
  for (const c of snapshot.customers) {
    if (c.email && c.email !== "N/A") byEmail.set(c.email.toLowerCase(), c.id);
    const phone = normalizePhone(c.phone);
    if (phone) byPhone.set(phone, c.id);
  }
  const out = new Map<string, string>();
  for (const g of snapshot.mockExternalTickets || []) {
    const fan =
      g.fanId ||
      (g.email && byEmail.get(g.email.toLowerCase())) ||
      (normalizePhone(g.phone) && byPhone.get(normalizePhone(g.phone)!)) ||
      guestKey(g);
    out.set(g.id, fan);
  }
  return out;
}

type Part = {
  fanId: string;
  eventId: string;
  platform: "eventlink" | "eventbrite" | "posh";
  spent: number;
  other: number;
  tickets: number;
  attended: boolean;
  at: string;
  source: FanSource;
  linkName?: string | undefined;
};

function parts(snapshot: Snapshot): Part[] {
  const out: Part[] = [];
  for (const o of snapshot.orders) {
    if (o.status !== "confirmed" && o.status !== "partially_refunded") continue;
    const tickets = snapshot.tickets.filter((t) => t.orderId === o.id && t.status === "valid");
    out.push({
      fanId: o.customerId,
      eventId: o.eventId,
      platform: "eventlink",
      spent: Math.round((o.total - (o.refundedAmount || 0)) * 100),
      other: 0,
      tickets: tickets.length,
      attended: tickets.some((t) => t.checkedIn),
      at: o.createdAt,
      source: o.channel === "online" ? "eventlink" : "door",
      linkName: snapshot.mockOrderSources?.[o.id]?.linkName || undefined,
    });
  }
  const fans = guestFans(snapshot);
  for (const g of snapshot.mockExternalTickets || []) {
    if (g.status !== "valid") continue;
    out.push({
      fanId: fans.get(g.id)!,
      eventId: g.eventId,
      platform: g.platform,
      spent: 0,
      other: g.amountMinor || 0,
      tickets: g.admissions,
      attended: g.admitted > 0,
      at: g.importedAt,
      source: g.platform,
    });
  }
  return out;
}

function rowFor(
  id: string,
  base: Pick<
    FanRow,
    | "name"
    | "email"
    | "phone"
    | "city"
    | "stage"
    | "tags"
    | "notes"
    | "version"
    | "tableNumber"
    | "emailState"
    | "smsState"
  >,
  mine: Part[],
  events: Map<string, Event>,
  createdAt: string,
): FanRow {
  const perEvent = new Map<string, { attended: boolean; tickets: number }>();
  for (const p of mine) {
    const e = perEvent.get(p.eventId) || { attended: false, tickets: 0 };
    perEvent.set(p.eventId, { attended: e.attended || p.attended, tickets: e.tickets + p.tickets });
  }
  const first = [...mine].sort(
    (a, b) =>
      a.at.localeCompare(b.at) ||
      Number(b.platform === "eventlink") - Number(a.platform === "eventlink"),
  )[0];
  const firstLink = [...mine]
    .filter((p) => p.platform === "eventlink")
    .sort((a, b) => a.at.localeCompare(b.at))[0];
  const dates = [...perEvent.keys()]
    .map((eventId) => events.get(eventId)?.date || "")
    .filter(Boolean);
  return {
    id,
    ...base,
    eventsCount: perEvent.size,
    tickets: [...perEvent.values()].reduce((n, e) => n + e.tickets, 0),
    eventLinkSpentMinor: mine.reduce((n, p) => n + p.spent, 0),
    otherSpentMinor: mine.reduce((n, p) => n + p.other, 0),
    attendedCount: [...perEvent.values()].filter((e) => e.attended).length,
    noShowCount: [...perEvent.entries()].filter(
      ([eventId, e]) => !e.attended && e.tickets > 0 && events.get(eventId)?.isPast,
    ).length,
    platforms: [...new Set(mine.map((p) => p.platform))].sort() as FanRow["platforms"],
    firstSource: first?.source,
    firstLinkName: firstLink?.linkName,
    firstLinkCode: firstLink?.linkName
      ? firstLink.linkName.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      : undefined,
    lastEventDate: dates.sort().at(-1),
    createdAt,
  };
}

export function buildFanRows(snapshot: Snapshot): FanRow[] {
  const events = new Map(snapshot.events.map((e) => [e.id, e]));
  const all = parts(snapshot);
  const byFan = new Map<string, Part[]>();
  for (const p of all) byFan.set(p.fanId, [...(byFan.get(p.fanId) || []), p]);
  const rows: FanRow[] = snapshot.customers.map((c) =>
    rowFor(
      c.id,
      {
        name: c.name,
        email: c.email && c.email !== "N/A" ? c.email.toLowerCase() : undefined,
        phone: normalizePhone(c.phone) || undefined,
        city: c.city || "",
        stage: STAGE[c.lifecycleStage || ""] || "ticket_buyer",
        tags: c.tags,
        notes: c.staffNotes || "",
        version: c.version || 0,
        tableNumber: c.tableNumber,
        emailState: emailStateOf(c),
        smsState: smsStateOf(c),
      },
      byFan.get(c.id) || [],
      events,
      (byFan.get(c.id) || []).map((p) => p.at).sort()[0] || "2026-01-01T00:00:00.000Z",
    ),
  );
  // Imported guests who aren't anyone yet: one fan per email (else phone).
  const known = new Set(snapshot.customers.map((c) => c.id));
  const fans = guestFans(snapshot);
  const seen = new Set<string>();
  for (const g of snapshot.mockExternalTickets || []) {
    const id = fans.get(g.id)!;
    if (known.has(id) || seen.has(id)) continue;
    seen.add(id);
    rows.push(
      rowFor(
        id,
        {
          name: g.holderName,
          email: g.email || undefined,
          phone: normalizePhone(g.phone) || undefined,
          city: "",
          stage: "ticket_buyer",
          tags: [],
          notes: "",
          version: 0,
          tableNumber: undefined,
          emailState: "not_asked",
          smsState: "not_asked",
        },
        byFan.get(id) || [],
        events,
        g.importedAt,
      ),
    );
  }
  return rows;
}

/** A demo fan's profile (the same shape the database returns). */
export function buildFanProfile(snapshot: Snapshot, fanId: string): FanProfile {
  const row = buildFanRows(snapshot).find((r) => r.id === fanId);
  if (!row) throw new Error("Fan not found");
  const events = new Map(snapshot.events.map((e) => [e.id, e]));
  const mine = parts(snapshot).filter((p) => p.fanId === fanId);
  const perEvent = new Map<string, FanProfile["events"][number]>();
  for (const p of mine) {
    const e = perEvent.get(p.eventId) || {
      eventId: p.eventId,
      name: events.get(p.eventId)?.name || "",
      date: events.get(p.eventId)?.date || "",
      platforms: [],
      tickets: 0,
      spentMinor: 0,
      attended: false,
    };
    perEvent.set(p.eventId, {
      ...e,
      platforms: [...new Set([...e.platforms, p.platform])],
      tickets: e.tickets + p.tickets,
      spentMinor: e.spentMinor + p.spent + p.other,
      attended: e.attended || p.attended,
    });
  }
  const fans = guestFans(snapshot);
  const guests = (snapshot.mockExternalTickets || []).filter((g) => fans.get(g.id) === fanId);
  const identifiers: FanProfile["identifiers"] = [];
  for (const email of new Set(
    [row.email, ...guests.map((g) => g.email)].filter(Boolean) as string[],
  ))
    identifiers.push({ kind: "email", value: email.toLowerCase(), verified: false });
  for (const phone of new Set(
    [row.phone, ...guests.map((g) => normalizePhone(g.phone))].filter(Boolean) as string[],
  ))
    identifiers.push({ kind: "phone", value: phone, verified: false });
  const others = buildFanRows(snapshot).filter((r) => r.id !== fanId);
  const suggestions = others
    .filter(
      (r) =>
        (row.phone && r.phone && r.phone === row.phone) ||
        (row.name.trim() && r.name.trim().toLowerCase() === row.name.trim().toLowerCase()),
    )
    .slice(0, 5)
    .map((r) => ({
      fanId: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      reason: (row.phone && r.phone === row.phone ? "same_phone" : "same_name") as
        "same_phone" | "same_name",
    }));
  return {
    ...row,
    identifiers,
    consents: [
      ...(row.emailState === "not_asked"
        ? []
        : [
            {
              channel: "email" as const,
              state: (row.emailState === "opted_in"
                ? "granted"
                : row.emailState === "declined"
                  ? "denied"
                  : "revoked") as "granted" | "denied" | "revoked",
              source:
                row.emailState === "unsubscribed"
                  ? "unsubscribe_link"
                  : row.emailState === "turned_off"
                    ? "staff"
                    : "checkout",
              occurredAt: row.createdAt,
            },
          ]),
      ...(row.smsState === "not_asked"
        ? []
        : [
            {
              channel: "sms" as const,
              state: (row.smsState === "opted_in"
                ? "granted"
                : row.smsState === "declined"
                  ? "denied"
                  : "revoked") as "granted" | "denied" | "revoked",
              source:
                row.smsState === "stopped"
                  ? "sms_stop"
                  : row.smsState === "turned_off"
                    ? "staff"
                    : "checkout",
              occurredAt: row.createdAt,
            },
          ]),
    ],
    events: [...perEvent.values()].sort((a, b) => b.date.localeCompare(a.date)),
    orders: snapshot.orders
      .filter((o) => o.customerId === fanId)
      .map((o) => ({
        id: o.id,
        eventId: o.eventId,
        eventName: o.eventName,
        createdAt: o.createdAt,
        status: o.status,
        channel: o.channel,
        totalMinor: Math.round(o.total * 100),
        refundedMinor: Math.round((o.refundedAmount || 0) * 100),
        linkName: snapshot.mockOrderSources?.[o.id]?.linkName || undefined,
      })),
    imported: guests.map((g) => ({
      id: g.id,
      platform: g.platform,
      eventId: g.eventId,
      eventName: events.get(g.eventId)?.name || "",
      orderRef: g.orderRef,
      ticketType: g.ticketType,
      admissions: g.admissions,
      admitted: g.admitted,
      amountMinor: g.amountMinor,
      currency: g.currency,
      status: g.status,
    })),
    suggestions,
  };
}
