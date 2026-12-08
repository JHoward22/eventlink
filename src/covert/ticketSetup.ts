import type { Event, EventPolicy } from "./types";

/**
 * Ticket setup helpers shared by the setup screen and the save: preset names, friendly labels,
 * plain-language checks before saving, and local-time handling for the date pickers.
 */

/** Suggested ticket names; people can always type their own. */
export const TIER_NAME_PRESETS = [
  "General Admission",
  "RSVP",
  "VIP",
  "Early Bird",
  "Floor",
  "Ringside",
  "Front Row",
  "Balcony",
  "Reserved Seating",
  "Meet & Greet",
  "Table",
  "Student",
  "Group (4 pack)",
  "Kids",
  "Comp",
];

/** Suggested perks, each with the matching perk type. */
export const PERK_PRESETS: { name: string; kind: string }[] = [
  { name: "Early entry", kind: "early_entry" },
  { name: "Skip the line", kind: "skip_line" },
  { name: "Meet & greet", kind: "meet_greet" },
  { name: "VIP area access", kind: "vip_area" },
  { name: "Open bar", kind: "open_bar" },
  { name: "Merch item", kind: "merchandise" },
  { name: "Reserved chair", kind: "chair" },
  { name: "Parking pass", kind: "parking" },
  { name: "Accessible seating", kind: "accessibility" },
  { name: "Photo op", kind: "other" },
];

export const TIER_KIND_LABEL: Record<string, string> = {
  admission: "Ticket",
  rsvp: "RSVP (free)",
  table: "Table",
  deposit: "Deposit",
  comp: "Comp",
  walk_up: "Walk-up (door)",
  addon: "Add-on",
  bundle: "Bundle",
};

export const PERK_KIND_LABEL: Record<string, string> = {
  early_entry: "Early entry",
  skip_line: "Skip the line",
  meet_greet: "Meet & greet",
  vip_area: "VIP area",
  open_bar: "Open bar",
  merchandise: "Merch",
  chair: "Chair",
  parking: "Parking",
  accessibility: "Accessibility",
  other: "Other",
};

export const POLICY_LABEL: Record<keyof EventPolicy, string> = {
  cancellation: "Cancellation",
  reschedule: "Reschedule",
  refund: "Refunds",
  transfer: "Transfers",
  reentry: "Re-entry",
  age: "Age",
  accessibility: "Accessibility",
  feeTaxDisplay: "Fees & taxes",
  delivery: "Ticket delivery",
};

/** "2026-12-12T23:00:00.000Z" → "2026-12-12T18:00" in this device's time zone (for datetime-local). */
export function toLocalInput(iso: string | undefined | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The picker's local time back to an ISO timestamp ("" → undefined). */
export function fromLocalInput(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * What actually gets saved: RSVPs are always free (so they never carry a service fee), and every
 * different perk gets its own code. Perks are stored once per event by code, so two tickets whose
 * perks shared a code ("perk-1") used to share one perk: renaming one renamed the other.
 */
export function normalizeSetup(event: Event): Event {
  const used = new Map<string, string>();
  const tiers = event.tiers.map((tier) => ({
    ...tier,
    price: tier.kind === "rsvp" ? 0 : tier.price,
    entitlements: (tier.entitlements || []).map((perk) => {
      const signature = `${perk.name.trim()}|${perk.kind}|${(perk.description || "").trim()}`;
      let code =
        (perk.code || "").trim().toLowerCase() || `perk-${crypto.randomUUID().slice(0, 8)}`;
      while (used.has(code) && used.get(code) !== signature)
        code = `perk-${crypto.randomUUID().slice(0, 8)}`;
      used.set(code, signature);
      return { ...perk, code };
    }),
  }));
  return { ...event, tiers };
}

/** Everything that would stop the save, in plain words (empty when it's ready). */
export function setupProblems(event: Event): string[] {
  const problems: string[] = [];
  if (!slugify(event.publicSlug || "")) problems.push("Add a public link name (the URL slug).");
  if (!event.tiers.length) problems.push("Add at least one ticket type.");
  event.tiers.forEach((tier, index) => {
    const label = tier.name.trim() || `Ticket ${index + 1}`;
    if (!tier.name.trim()) problems.push(`Ticket ${index + 1} needs a name.`);
    if (!(tier.price >= 0)) problems.push(`${label}: the price can't be negative.`);
    if (!Number.isInteger(tier.quantity) || tier.quantity < 0)
      problems.push(`${label}: the number of tickets must be a whole number, 0 or more.`);
    if (tier.quantity > 0 && tier.quantity < tier.sold)
      problems.push(`${label}: ${tier.sold} are already sold, so it can't be fewer than that.`);
    if ((tier.admissionCount ?? 1) < 1)
      problems.push(`${label}: each ticket must admit at least 1 person.`);
    if ((tier.purchaseLimit ?? 8) < 1 || (tier.purchaseLimit ?? 8) > 100)
      problems.push(`${label}: the per-buyer limit must be between 1 and 100.`);
    (tier.entitlements || []).forEach((perk) => {
      if (!perk.name.trim()) problems.push(`${label}: every perk needs a name.`);
    });
    if (tier.releaseStartAt && tier.releaseEndAt && tier.releaseEndAt <= tier.releaseStartAt)
      problems.push(`${label}: the release must end after it starts.`);
  });
  if (event.salesStartAt && event.salesEndAt && event.salesEndAt <= event.salesStartAt)
    problems.push("Sales must close after they open.");
  (event.promoCodes || []).forEach((code) => {
    if (!/^[A-Z0-9_-]{3,40}$/i.test(code.code))
      problems.push(
        `Code “${code.code || "(blank)"}” must be 3–40 letters, numbers, dashes or underscores.`,
      );
    if (code.discountType === "percent" && code.value > 100)
      problems.push(`Code ${code.code}: a percent discount can't be more than 100.`);
  });
  const policy = event.ticketingPolicy;
  const missing = (Object.keys(POLICY_LABEL) as (keyof EventPolicy)[]).filter(
    (key) => !policy?.[key]?.trim(),
  );
  if (missing.length)
    problems.push(
      `Fill in the buyer policies (${missing.map((key) => POLICY_LABEL[key]).join(", ")}). A preset fills them all in.`,
    );
  return problems;
}

/** The database's reasons, in plain words. */
export function friendlySaveError(message: string): string {
  const rules: [RegExp, string][] = [
    [
      /Event setup changed/i,
      "This event was changed somewhere else since you opened it. It has been reloaded: make your changes again.",
    ],
    [/Access denied/i, "You don't have permission to change this event's tickets."],
    [/at least one ticket product/i, "Add at least one ticket type."],
    [/Every product needs a name/i, "Every ticket type needs a name."],
    [
      /Capacity cannot be lower than committed inventory for (.+)/i,
      "A ticket type can't have fewer tickets than are already sold or held.",
    ],
    [
      /Code-only products require/i,
      "A ticket shown only with an access code needs at least one active access code.",
    ],
    [/Codes must be 3-40/i, "Codes must be 3–40 letters, numbers, dashes or underscores."],
    [/Percent discounts cannot exceed 100/i, "A percent discount can't be more than 100."],
    [/Policy (\w+) is required/i, "Fill in every buyer policy (a preset fills them all in)."],
    [
      /sharing an inventory pool/i,
      "Ticket types that share an inventory pool must have the same number of tickets.",
    ],
    [/Public slug is required/i, "Add a public link name (the URL slug)."],
    [
      /duplicate key value.*public_slug|public_slug.*unique/i,
      "That public link name is already used by another event. Pick a different one.",
    ],
    [/reserved unit/i, "Every table or reserved unit needs a label and a party size."],
    [
      /Failed to fetch|NetworkError|Load failed/i,
      "Couldn't reach the server. Check your connection and try again.",
    ],
  ];
  for (const [pattern, text] of rules) if (pattern.test(message)) return text;
  return message || "The ticket setup couldn't be saved. Try again.";
}
