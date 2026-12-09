import type { Event, EventCategory, EventPolicy, PromoCode, TicketTier } from "./types";
import type { ProjectType } from "./eventWizard";
import { setupProblems, slugify } from "./ticketSetup";

/**
 * The event screen (new and edited events, demo and production alike): what the screen edits, how
 * it becomes the saved event, and what has to be fixed before saving.
 *
 * Some choices on the screen are stored as ticket settings rather than flags of their own:
 * - Password protected: every ticket is "with an access code" and the password is that access code.
 * - Limit event capacity: every ticket draws from one shared inventory pool of that size; each
 *   ticket type's own number becomes its release limit.
 * - VIP tables & suite deposits: one "table" ticket (deposit price, details, number of tables).
 * - RSVP only: every ticket is a free RSVP.
 */

export const EVENT_TYPES: ProjectType[] = ["4th Rope", "Concert", "Pop-up", "General"];

export const EVENT_TYPE_LABEL: Record<ProjectType, string> = {
  "4th Rope": "4th Rope (Wrestling)",
  Concert: "Concert",
  "Pop-up": "Pop-up event",
  General: "General event",
};

const CATEGORY_FOR_TYPE: Record<ProjectType, EventCategory> = {
  "4th Rope": "4th Rope Wrestling",
  Concert: "Concert",
  "Pop-up": "Pop-Up",
  General: "General",
};

export function typeOfEvent(event: Pick<Event, "eventType" | "category">): ProjectType {
  if (event.eventType) return event.eventType;
  switch (event.category) {
    case "Concert":
    case "Westside Gunn":
      return "Concert";
    case "Pop-Up":
      return "Pop-up";
    case "General":
    case "Afterparty":
      return "General";
    default:
      return "4th Rope";
  }
}

/** We don't allow ticket transfers: the transfer policy always says so. */
export const TRANSFER_POLICY = "Tickets are non-transferable.";

export const POLICY_PRESETS: Record<"4th Rope" | "Concert", EventPolicy> = {
  "4th Rope": {
    cancellation: "Refund the ticket price if the event is cancelled and not rescheduled.",
    reschedule: "Tickets remain valid for the rescheduled date.",
    refund: "All sales are final except for a cancelled event.",
    transfer: TRANSFER_POLICY,
    reentry: "No re-entry after the pass is scanned.",
    age: "All ages unless the event listing says otherwise.",
    accessibility: "Contact the venue for accessible inventory and assistance.",
    feeTaxDisplay: "The complete price, fees, and taxes are shown before confirmation.",
    delivery: "Digital passes are delivered by transactional email.",
  },
  Concert: {
    cancellation: "Refund the ticket price if the event is cancelled and not rescheduled.",
    reschedule: "Tickets remain valid for the rescheduled date.",
    refund: "All sales are final except for a cancelled event.",
    transfer: TRANSFER_POLICY,
    reentry: "Re-entry is not permitted unless venue staff approve it.",
    age: "Age restrictions appear on the public event listing.",
    accessibility: "Accessible inventory and venue assistance are available on request.",
    feeTaxDisplay: "The complete price, fees, and taxes are shown before confirmation.",
    delivery: "Digital passes are delivered by transactional email.",
  },
};

export const presetForType = (type: ProjectType) =>
  POLICY_PRESETS[type === "4th Rope" ? "4th Rope" : "Concert"];

export type ScreenTab = "details" | "tickets" | "review";

export type ScreenState = {
  type: ProjectType;
  name: string;
  date: string;
  doors: string;
  venue: string;
  city: string;
  image: string;
  description: string;
  slug: string;
  listed: boolean;
  passwordOn: boolean;
  password: string;
  rsvpOnly: boolean;
  capacityOn: boolean;
  capacity: number;
  vipOn: boolean;
  vipDeposit: number;
  vipNotes: string;
  vipTables: number;
  /** Ticket types other than the VIP table; quantity is each type's own number. */
  tiers: TicketTier[];
  salesStartAt: string;
  salesEndAt: string;
  /** Promo and access codes other than the event password. */
  promoCodes: PromoCode[];
  policy: EventPolicy;
  status: "Draft" | "Live";
  /** New events only: add the type's readiness checklist to the Covert OS event's tasks. */
  readinessAutofill: boolean;
};

export const newTier = (kind: "admission" | "rsvp", index: number, name?: string): TicketTier => {
  const label = name ?? (kind === "rsvp" ? "RSVP" : index === 0 ? "General Admission" : "");
  return {
    id: `new-${crypto.randomUUID()}`,
    name: label,
    price: 0,
    quantity: 100,
    sold: 0,
    purchaseLimit: kind === "rsvp" ? 2 : 8,
    admissionCount: 1,
    kind,
    visibility: "public",
    releaseSequence: index + 1,
    releaseName: label,
    description: "",
    entitlements: [],
  };
};

const vipTierOf = (event?: Event) => event?.tiers.find((tier) => tier.kind === "table");

export function screenFromEvent(event?: Event): ScreenState {
  const type = event ? typeOfEvent(event) : "4th Rope";
  const vip = vipTierOf(event);
  const settings = event?.screenSettings || {};
  const passwordCode = settings.passwordCode?.toUpperCase();
  const capacity = settings.capacityLimit;
  const tiers = (event?.tiers || [])
    .filter((tier) => tier !== vip)
    .map((tier) => ({
      ...structuredClone(tier),
      // With a capacity limit each ticket type's own number is its release limit.
      ...(capacity != null ? { quantity: tier.releaseLimit ?? tier.quantity } : {}),
    }));
  return {
    type,
    name: event?.name || "",
    date: event?.date || "",
    doors: event?.doorsTime || event?.time || "",
    venue: event?.venue || "",
    city: event?.city || "",
    image: event?.image || "",
    description: event?.description || "",
    slug: event?.publicSlug || "",
    listed: event?.listed !== false,
    passwordOn: Boolean(passwordCode),
    password: passwordCode || "",
    rsvpOnly: event
      ? Boolean(event.isRSVPOnly) || (tiers.length > 0 && tiers.every((tier) => tier.kind === "rsvp"))
      : false,
    capacityOn: capacity != null,
    capacity: capacity ?? 0,
    vipOn: Boolean(vip),
    vipDeposit: vip?.price ?? event?.tableDeposit ?? 0,
    vipNotes: vip?.description ?? event?.tableNotes ?? "",
    vipTables: vip?.quantity ?? 0,
    tiers: event ? tiers : [newTier("admission", 0)],
    salesStartAt: event?.salesStartAt || "",
    salesEndAt: event?.salesEndAt || "",
    promoCodes: structuredClone(
      (event?.promoCodes || []).filter((code) => code.code.toUpperCase() !== passwordCode),
    ),
    policy: { ...presetForType(type), ...(event?.ticketingPolicy || {}), transfer: TRANSFER_POLICY },
    status: event?.status === "Live" ? "Live" : "Draft",
    readinessAutofill: true,
  };
}

/** Any ticket already sold: the shared capacity and the VIP table can't be switched on or off. */
export const hasSales = (event?: Event) => Boolean(event?.tiers.some((tier) => tier.sold > 0));

export function eventFromScreen(state: ScreenState, base?: Event): Event {
  const password = state.password.trim().toUpperCase();
  // Keep the shared pool the event already has; a new limit gets a new pool id.
  const existingPool = state.tiers.find((tier) => tier.inventoryPoolId)?.inventoryPoolId;
  const sharedPool =
    state.capacityOn && base?.screenSettings?.capacityLimit != null && existingPool
      ? existingPool
      : crypto.randomUUID();
  // Password protected: everything fans could buy needs the password (staff-only and hidden stay).
  // Switching it off makes those tickets public again (the screen does that when it's switched).
  const access = (tier: TicketTier): Partial<TicketTier> =>
    state.passwordOn && tier.visibility !== "staff" && tier.visibility !== "hidden"
      ? { visibility: "code", accessCode: password }
      : {};
  const wasLimited = base?.screenSettings?.capacityLimit != null;
  const tiers: TicketTier[] = state.tiers.map((tier) => {
    const kind = state.rsvpOnly ? "rsvp" : tier.kind || "admission";
    const next: TicketTier = { ...tier, kind, price: kind === "rsvp" ? 0 : tier.price, ...access(tier) };
    if (state.capacityOn) {
      next.inventoryPoolId = sharedPool;
      next.quantity = state.capacity;
      next.releaseLimit = Math.min(tier.quantity, state.capacity);
    } else if (wasLimited) {
      // The limit was switched off: each type gets its own tickets again.
      delete next.inventoryPoolId;
      delete next.releaseLimit;
    }
    return next;
  });
  const oldVip = vipTierOf(base);
  if (state.vipOn && !state.rsvpOnly) {
    const vip: TicketTier = {
      ...(oldVip || newTier("admission", tiers.length, "VIP Table / Suite")),
      name: oldVip?.name || "VIP Table / Suite",
      kind: "table",
      price: state.vipDeposit,
      quantity: state.vipTables,
      description: state.vipNotes,
      purchaseLimit: 1,
    };
    tiers.push({ ...vip, ...access(vip) });
  }
  const oldPassword = (base?.promoCodes || []).find(
    (code) => code.code.toUpperCase() === base?.screenSettings?.passwordCode?.toUpperCase(),
  );
  const promoCodes: PromoCode[] = [
    ...state.promoCodes,
    ...(state.passwordOn
      ? [
          {
            ...(oldPassword || { id: `new-${crypto.randomUUID()}`, usageCount: 0 }),
            code: password,
            codeKind: "access" as const,
            discountType: "percent" as const,
            value: 0,
            active: true,
          },
        ]
      : []),
  ];
  return {
    ...(base || {
      id: "",
      ticketsSold: 0,
      revenue: 0,
      checkedIn: 0,
    }),
    name: state.name.trim(),
    eventType: state.type,
    category: CATEGORY_FOR_TYPE[state.type],
    date: state.date,
    time: state.doors,
    doorsTime: state.doors || undefined,
    venue: state.venue.trim(),
    city: state.city.trim(),
    image: state.image,
    description: state.description,
    publicSlug: slugify(state.slug || state.name),
    listed: state.listed,
    screenSettings: {
      ...(state.capacityOn ? { capacityLimit: state.capacity } : {}),
      ...(state.passwordOn ? { passwordCode: password } : {}),
    },
    isRSVPOnly: state.rsvpOnly,
    tableDeposit: state.vipOn && !state.rsvpOnly ? state.vipDeposit : 0,
    tableNotes: state.vipOn && !state.rsvpOnly ? state.vipNotes : "",
    tiers,
    salesStartAt: state.salesStartAt || undefined,
    salesEndAt: state.salesEndAt || undefined,
    promoCodes,
    ticketingPolicy: { ...state.policy, transfer: TRANSFER_POLICY },
    status: state.status,
  } as Event;
}

/** The Covert OS event's own details changed (they're saved there). */
export function basicsChanged(state: ScreenState, base?: Event) {
  if (!base) return true;
  const before = screenFromEvent(base);
  return (["type", "name", "date", "doors", "venue", "city"] as const).some(
    (key) => state[key].trim() !== String(before[key]).trim(),
  );
}

export type ScreenProblem = { tab: Exclude<ScreenTab, "review">; text: string };

/** Everything that stops the save, in plain words, with the tab to fix it on. */
export function screenProblems(state: ScreenState, base?: Event): ScreenProblem[] {
  const problems: ScreenProblem[] = [];
  const details = (text: string) => problems.push({ tab: "details", text });
  const tickets = (text: string) => problems.push({ tab: "tickets", text });
  if (!state.name.trim()) details("Give the event a name.");
  if (!state.venue.trim()) details("Add the venue.");
  if (state.date && !/^\d{4}-\d{2}-\d{2}$/.test(state.date)) details("Use a real date.");
  if (state.passwordOn && !/^[A-Z0-9][A-Z0-9_-]{2,39}$/i.test(state.password.trim()))
    details("The password must be 3–40 letters, numbers, dashes or underscores.");
  if (state.capacityOn) {
    if (!Number.isInteger(state.capacity) || state.capacity < 1)
      tickets("Set the event capacity (1 or more).");
    const sold = (base?.tiers || []).reduce((sum, tier) => sum + (tier.kind === "table" ? 0 : tier.sold), 0);
    if (state.capacity < sold) tickets(`The capacity can't be lower than the ${sold} already sold.`);
  }
  if (state.vipOn && !state.rsvpOnly) {
    if (!(state.vipDeposit > 0)) tickets("Set the VIP table deposit.");
    if (!Number.isInteger(state.vipTables) || state.vipTables < 1)
      tickets("Set how many VIP tables or suites there are.");
  }
  if (state.tiers.some((tier) => tier.sold === 0 && tier.quantity < 1))
    tickets("Every ticket type needs at least 1 ticket.");
  for (const text of setupProblems(eventFromScreen(state, base))) {
    if (/public link name/i.test(text)) details(text);
    else tickets(text);
  }
  return problems;
}
