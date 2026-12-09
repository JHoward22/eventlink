/**
 * The new-event wizard's rules, kept in step with Covert OS (intel-nexus src/routes/events/new.tsx
 * and the helpers it uses: event-extraction, crew-categories, crew-entries, event-brief,
 * event-readiness, timezones). The database builds the event itself (ticketing_create_event), so
 * only what the wizard shows and sends lives here.
 */

export const PROJECT_TYPES = ["4th Rope", "Concert", "Pop-up", "General"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const EVENT_TYPE_LABEL: Record<ProjectType, string> = {
  "4th Rope": "4th Rope (Wrestling)",
  Concert: "Concert",
  "Pop-up": "Pop-up event",
  General: "General event",
};

export const TYPE_HINT: Record<ProjectType, string> = {
  "4th Rope": "Wrestling show. Crew starts with the 4th Rope personnel.",
  Concert: "Live music.",
  "Pop-up": "Pop-up shop or activation.",
  General: "Anything else.",
};

export const WIZARD_STEPS = ["Basics", "Crew", "Tasks", "Paperwork", "Review"] as const;

export type BriefTimeField = "crewCall" | "doors" | "showStart" | "curfew";
export const KEY_TIME_FIELDS: BriefTimeField[] = ["crewCall", "doors", "showStart", "curfew"];

/** What each key time is called for an event type ("Bell time" on 4th Rope shows). */
export function briefTimeLabel(field: BriefTimeField, type: string) {
  switch (field) {
    case "crewCall":
      return "Crew call";
    case "doors":
      return type === "Pop-up" ? "Open" : "Doors";
    case "showStart":
      return type === "4th Rope" ? "Bell time" : type === "Pop-up" ? "Activation start" : "Show start";
    case "curfew":
      return "Curfew";
  }
}

/** What the readiness checklist is called for a type ("Concert readiness"). */
export function readinessTitle(type: ProjectType) {
  return type === "4th Rope" ? "Event Readiness & Show Control" : `${type} readiness`;
}

export const EVENT_PERSONNEL_POSITIONS = [
  "Director of Operations / Executive Producer",
  "Broadcast lead",
  "Audio / comms lead",
  "Venue / security contact",
] as const;

// ------------------------------------------------------------------ crew

export type ContactCategory =
  | "internal_team"
  | "fr_executive"
  | "fr_broadcast"
  | "fr_operations"
  | "fr_retail"
  | "affiliate"
  | "artist"
  | "wrestling_talent";

export const CONTACT_CATEGORIES: Record<
  ContactCategory,
  { label: string; group: "internal" | "fourth_rope" | "performers" | "affiliates"; tier: "crew" | "talent" }
> = {
  internal_team: { label: "Internal Team", group: "internal", tier: "crew" },
  fr_executive: { label: "Executive Leadership & Show Authority", group: "fourth_rope", tier: "crew" },
  fr_broadcast: { label: "Broadcast, Wrestling & Media Production", group: "fourth_rope", tier: "crew" },
  fr_operations: { label: "Administration, Operations & Security", group: "fourth_rope", tier: "crew" },
  fr_retail: { label: "Retail, Merchandise & On-Air Presentation", group: "fourth_rope", tier: "crew" },
  affiliate: { label: "Affiliates", group: "affiliates", tier: "crew" },
  artist: { label: "Artists", group: "performers", tier: "talent" },
  wrestling_talent: { label: "Wrestlers", group: "performers", tier: "talent" },
};

/** The four 4th Rope personnel sections, in the manual's order. */
export const FOURTH_ROPE_CATEGORIES: ContactCategory[] = [
  "fr_executive",
  "fr_broadcast",
  "fr_operations",
  "fr_retail",
];

export type CrewTier = "admin" | "crew" | "talent";

/** One person on the new event's crew, as the wizard edits it and the database receives it. */
export type CrewEntry = {
  name: string;
  role: string;
  tier?: CrewTier;
  department?: string;
  position?: string;
  positions?: string[];
  /** A team login. */
  personId?: string;
  /** A Crew contact. */
  contactId?: string;
  /** Added by Autofill (the 4th Rope personnel). */
  fromTemplate?: boolean;
};

export type WizardContact = {
  id: string;
  name: string;
  category: ContactCategory;
  role: string;
  roles: { category: ContactCategory; role: string }[];
  linkedUserId: string | null;
  linkedRole: string | null;
  sortOrder: number;
};

export type WizardTeamMember = { userId: string; name: string; title: string; role: string };
export type WizardVenue = { id: string; name: string; city: string };
export type ReadinessItem = { phase: string; task: string; templateKey: string };

/** What the wizard offers, from ticketing_event_wizard_options. */
export type EventWizardOptions = {
  readiness: Partial<Record<ProjectType, ReadinessItem[]>>;
  team: WizardTeamMember[];
  contacts: WizardContact[];
  venues: WizardVenue[];
};

/** What the wizard sends to ticketing_create_event. */
export type NewEventDraft = {
  name: string;
  type: ProjectType;
  codename: string;
  client: string;
  venue: string;
  venueId: string | null;
  saveVenue: boolean;
  city: string;
  timezone: string;
  date: string;
  brief: Partial<Record<BriefTimeField, string>>;
  staff: CrewEntry[];
  schedule: { time: string; task: string }[];
  /**
   * The readiness checklist items to keep (template keys), from the Tasks step; [] skips the
   * checklist. Left out, the database adds the whole checklist.
   */
  readinessKeys?: string[];
};

export const EMPTY_EVENT_DRAFT: NewEventDraft = {
  name: "",
  type: "General",
  codename: "",
  client: "",
  venue: "",
  venueId: null,
  saveVenue: false,
  city: "",
  timezone: "",
  date: "",
  brief: {},
  staff: [],
  schedule: [],
};

export function rolesOf(contact: Pick<WizardContact, "category" | "role" | "roles">) {
  return contact.roles?.length ? contact.roles : [{ category: contact.category, role: contact.role }];
}

function roleText(roles: { role: string }[]) {
  return roles
    .map((r) => r.role.trim())
    .filter(Boolean)
    .join(" / ");
}

/** A login that is Owner/Admin or Manager is Admin/Ops on every event; talent-only roles are talent. */
export function contactTier(
  contact: Pick<WizardContact, "linkedRole">,
  roles: { category: ContactCategory }[],
): CrewTier {
  if (contact.linkedRole === "owner_admin" || contact.linkedRole === "manager_producer") return "admin";
  return roles.length && roles.every((r) => CONTACT_CATEGORIES[r.category]?.tier === "talent")
    ? "talent"
    : "crew";
}

/** A Crew contact as a crew entry; with `only`, just the roles in those categories count. */
export function contactToStaff(
  contact: WizardContact,
  only?: (category: ContactCategory) => boolean,
): CrewEntry {
  const all = rolesOf(contact);
  const roles = only ? all.filter((r) => only(r.category)) : all;
  const used = roles.length ? roles : all;
  const first = CONTACT_CATEGORIES[used[0]!.category] ?? CONTACT_CATEGORIES.internal_team;
  return {
    name: contact.name,
    role: roleText(used) || first.label,
    tier: contactTier(contact, used),
    department: first.label,
    contactId: contact.id,
    ...(contact.linkedUserId ? { personId: contact.linkedUserId } : {}),
  };
}

const isFourthRope = (category: ContactCategory) =>
  CONTACT_CATEGORIES[category]?.group === "fourth_rope";

export const isNotFourthRope = (category: ContactCategory) => !isFourthRope(category);

const FOURTH_ROPE_DEFAULT_POSITIONS: Record<(typeof EVENT_PERSONNEL_POSITIONS)[number], string> = {
  "Director of Operations / Executive Producer": "Director of Operations / Executive Producer",
  "Broadcast lead": "Head of Production and Broadcast",
  "Audio / comms lead": "Audio Engineer / ISO Sound",
  "Venue / security contact": "Director of Security",
};

function defaultPositionFor(role: string) {
  const key = role.trim().toLowerCase();
  return EVENT_PERSONNEL_POSITIONS.find(
    (position) => FOURTH_ROPE_DEFAULT_POSITIONS[position].toLowerCase() === key,
  );
}

/**
 * Autofill: everyone with a 4th Rope role in Crew, one entry per person with all their 4th Rope
 * roles, and the event's personnel positions filled by role (same as Covert OS).
 */
export function fourthRopeStaff(contacts: WizardContact[]): CrewEntry[] {
  const source = contacts
    .map((contact, index) => ({ contact, fr: rolesOf(contact).filter((r) => isFourthRope(r.category)), index }))
    .filter((x) => x.fr.length)
    .sort(
      (a, b) =>
        FOURTH_ROPE_CATEGORIES.indexOf(a.fr[0]!.category) - FOURTH_ROPE_CATEGORIES.indexOf(b.fr[0]!.category) ||
        (a.contact.sortOrder ?? a.index) - (b.contact.sortOrder ?? b.index) ||
        a.contact.name.localeCompare(b.contact.name),
    );
  const used = new Set<string>();
  return source.map(({ contact, fr }) => {
    const positions: string[] = [];
    for (const r of fr) {
      const position = defaultPositionFor(r.role);
      if (position && !used.has(position)) {
        used.add(position);
        positions.push(position);
      }
    }
    return {
      ...contactToStaff(contact, isFourthRope),
      ...(positions.length ? { position: positions[0], positions } : {}),
      fromTemplate: true,
    };
  });
}

export function staffPositions(entry: Pick<CrewEntry, "position" | "positions">): string[] {
  const list = Array.isArray(entry.positions) ? entry.positions : entry.position ? [entry.position] : [];
  return [...new Set(list.map((p) => p.trim()).filter(Boolean))];
}

function sameCrew(member: CrewEntry, entry: CrewEntry) {
  return Boolean(
    (entry.contactId && member.contactId === entry.contactId) ||
      (entry.personId && member.personId === entry.personId) ||
      member.name.trim().toLowerCase() === entry.name.trim().toLowerCase(),
  );
}

/** Entries that aren't on the crew yet (and have a name), without repeats. */
export function newCrewEntries(staff: CrewEntry[], entries: CrewEntry[]) {
  const seen = [...staff];
  return entries.filter((entry) => {
    if (!entry.name.trim() || seen.some((member) => sameCrew(member, entry))) return false;
    seen.push(entry);
    return true;
  });
}

/** Lower-case spellings a contact may be typed as: the full name and each "/"-separated part. */
export function nameVariants(name: string) {
  const full = name.trim().toLowerCase();
  return [...new Set([full, ...full.split("/").map((part) => part.trim()).filter(Boolean)])];
}

// ------------------------------------------------------------------ roles (Covert OS role-presets.ts)

/** Roles most events need, offered in every role box (type or pick). */
const COMMON_ROLES = [
  "Production Manager",
  "Production Assistant",
  "Stage Manager",
  "Show Caller",
  "Audio Engineer",
  "Lighting Director",
  "Camera Operator",
  "Security",
  "Hospitality",
  "Talent Liaison",
  "Runner",
  "Photographer",
  "Videographer",
  "Crew",
];

/** Roles for each event type, offered before the common ones. */
export const ROLE_PRESETS: Record<ProjectType, readonly string[]> = {
  "4th Rope": [
    "Backstage Producer",
    "Wrestling Producer",
    "Referee",
    "Ring Crew",
    "Ring Announcer",
    "Commentator",
    "Director of Security",
    "Merchandise Manager",
    "Transportation",
    "On-Air Talent",
    "4th Rope DJ",
    "Wrestler",
  ],
  Concert: [
    "Tour Manager",
    "Front of House Engineer",
    "Monitor Engineer",
    "Backline Tech",
    "Box Office",
    "Merchandise Manager",
    "Artist",
    "DJ",
  ],
  "Pop-up": ["Retail Manager", "Merchandise Manager", "Brand Ambassador", "Cashier", "Box Office"],
  General: [],
};

/**
 * Role choices for a role box: roles Crew contacts already hold in this section (when a section is
 * given), then the event type's presets, the common roles, and every other role in Crew. Each role
 * appears once (case ignored).
 */
export function roleOptions({
  type,
  contacts = [],
  category,
}: {
  type: ProjectType;
  contacts?: Pick<WizardContact, "category" | "role" | "roles">[];
  category?: ContactCategory;
}): { value: string; label: string }[] {
  const held = contacts.flatMap((c) => rolesOf(c));
  const inSection = category ? held.filter((r) => r.category === category) : [];
  const seen = new Set<string>();
  const options: { value: string; label: string }[] = [];
  for (const role of [
    ...inSection.map((r) => r.role),
    ...ROLE_PRESETS[type],
    ...COMMON_ROLES,
    ...held.map((r) => r.role),
  ]) {
    const label = role.trim();
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    options.push({ value: key, label });
  }
  return options;
}

// ------------------------------------------------------------------ timezone (Covert OS timezones.ts)

const STATE_TZ: Record<string, string> = {
  CA: "America/Los_Angeles", WA: "America/Los_Angeles", OR: "America/Los_Angeles", NV: "America/Los_Angeles",
  AZ: "America/Phoenix", CO: "America/Denver", UT: "America/Denver", NM: "America/Denver",
  MT: "America/Denver", ID: "America/Denver", WY: "America/Denver",
  TX: "America/Chicago", IL: "America/Chicago", MN: "America/Chicago", WI: "America/Chicago",
  MO: "America/Chicago", LA: "America/Chicago", TN: "America/Chicago", AL: "America/Chicago",
  MS: "America/Chicago", AR: "America/Chicago", IA: "America/Chicago", KS: "America/Chicago",
  NE: "America/Chicago", OK: "America/Chicago", SD: "America/Chicago", ND: "America/Chicago",
  NY: "America/New_York", NJ: "America/New_York", PA: "America/New_York", MA: "America/New_York",
  CT: "America/New_York", RI: "America/New_York", NH: "America/New_York", VT: "America/New_York",
  ME: "America/New_York", MD: "America/New_York", DE: "America/New_York", DC: "America/New_York",
  VA: "America/New_York", WV: "America/New_York", NC: "America/New_York", SC: "America/New_York",
  GA: "America/New_York", FL: "America/New_York", OH: "America/New_York", MI: "America/New_York",
  IN: "America/New_York", KY: "America/New_York",
  AK: "America/Anchorage", HI: "Pacific/Honolulu",
};
const CITY_TZ: Record<string, string> = {
  london: "Europe/London", paris: "Europe/Paris", berlin: "Europe/Berlin", tokyo: "Asia/Tokyo",
  sydney: "Australia/Sydney", toronto: "America/Toronto", "mexico city": "America/Mexico_City",
};
const PROVINCE_TZ: Record<string, string> = {
  ON: "America/Toronto", QC: "America/Toronto", NS: "America/Halifax", NB: "America/Halifax",
  MB: "America/Winnipeg", SK: "America/Regina", AB: "America/Edmonton", BC: "America/Vancouver",
};
const COUNTRY_TZ: Record<string, string> = {
  france: "Europe/Paris", uk: "Europe/London", "united kingdom": "Europe/London", england: "Europe/London",
  germany: "Europe/Berlin", japan: "Asia/Tokyo", australia: "Australia/Sydney", mexico: "America/Mexico_City",
};

function deviceTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";
  } catch {
    return "America/New_York";
  }
}

/** Best-effort timezone for a "City, ST" location: a US state or Canadian province wins. */
export function guessTimezone(city?: string): string | undefined {
  if (!city) return undefined;
  const parts = city.split(",").map((part) => part.trim()).filter(Boolean);
  const suffix = parts.length > 1 ? parts[parts.length - 1]! : "";
  const code = suffix.toUpperCase();
  if (code.length === 2 && (STATE_TZ[code] || PROVINCE_TZ[code])) return STATE_TZ[code] ?? PROVINCE_TZ[code];
  const country = COUNTRY_TZ[suffix.toLowerCase()];
  if (country) return country;
  const lower = city.toLowerCase();
  for (const [name, tz] of Object.entries(CITY_TZ)) if (lower.includes(name)) return tz;
  const state = code.slice(0, 2);
  return state ? STATE_TZ[state] : undefined;
}

/** Timezone for an event: its location, else this device's. */
export function resolveTimezone(city?: string): string {
  return guessTimezone(city) ?? deviceTimezone();
}

/** Accepts "8:30 pm", "830pm", "20:30" and returns 24-hour "HH:mm" ("" when empty, undefined if unreadable). */
export function parseTimeInput(input: string): string | undefined {
  const raw = input.trim().toLowerCase();
  if (!raw) return "";
  const m = /^(\d{1,2})[:.\s]?(\d{2})?\s*(am|pm)?$/.exec(raw);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = m[2] ?? "00";
  const mer = m[3];
  if (Number.isNaN(h) || Number(min) > 59) return undefined;
  if (mer) {
    if (h < 1 || h > 12) return undefined;
    if (mer === "pm" && h !== 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
  } else if (h > 23) return undefined;
  return `${String(h).padStart(2, "0")}:${min}`;
}

/** "20:30" -> "8:30 PM". */
export function formatTime(value?: string): string {
  if (!value) return "";
  const m = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!m) return value;
  let h = Number(m[1]);
  if (Number.isNaN(h) || h > 23) return value;
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m[2]} ${suffix}`;
}

/** The draft as the database receives it: trimmed, empty crew rows and tasks dropped. */
export function draftForCreate(draft: NewEventDraft): NewEventDraft {
  return {
    ...draft,
    name: draft.name.trim(),
    codename: draft.codename.trim(),
    client: draft.client.trim(),
    venue: draft.venue.trim(),
    city: draft.city.trim(),
    timezone: resolveTimezone(draft.city),
    staff: draft.staff
      .filter((s) => s.name.trim())
      .map((s) => ({ ...s, name: s.name.trim(), role: s.role.trim() || "Crew" })),
    schedule: draft.schedule.filter((t) => t.task.trim() || t.time.trim()),
    ...(draft.readinessKeys ? { readinessKeys: [...draft.readinessKeys] } : {}),
  };
}
