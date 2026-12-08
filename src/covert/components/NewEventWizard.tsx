import React, { useEffect, useId, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, ExternalLink, FileText, Plus, UserPlus, X } from "lucide-react";
import { getTicketingService } from "../services";
import { hapticFeedback } from "../haptics";
import {
  CONTACT_CATEGORIES,
  EMPTY_EVENT_DRAFT,
  EVENT_PERSONNEL_POSITIONS,
  EVENT_TYPE_LABEL,
  FOURTH_ROPE_CATEGORIES,
  KEY_TIME_FIELDS,
  PROJECT_TYPES,
  TYPE_HINT,
  WIZARD_STEPS,
  briefTimeLabel,
  contactToStaff,
  draftForCreate,
  formatTime,
  fourthRopeStaff,
  isNotFourthRope,
  nameVariants,
  newCrewEntries,
  readinessTitle,
  staffPositions,
  type CrewEntry,
  type CrewTier,
  type EventWizardOptions,
  type NewEventDraft,
  type ProjectType,
  type WizardContact,
} from "../eventWizard";
import { Button, MobileHeader, MobileScreen } from "./MobileShell";
import { HelpButton } from "./HelpButton";

const EMPTY_OPTIONS: EventWizardOptions = { readiness: {}, team: [], contacts: [], venues: [] };

/**
 * New event, the same wizard as Covert OS (Basics, Crew, Paperwork, Review). The database creates
 * the Covert OS event exactly as Covert OS does (ticketing_create_event), so it shows up there with
 * its readiness checklist, crew and production channel, and here as a ticketing draft.
 */
export function NewEventWizard({
  onCancel,
  onCreated,
  covertOsBaseUrl,
}: {
  onCancel: () => void;
  /** The event exists; setUpTickets = the person asked to go straight on to ticket setup. */
  onCreated: (eventId: string, setUpTickets: boolean, name: string) => void;
  covertOsBaseUrl?: string | undefined;
}) {
  const service = getTicketingService();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<NewEventDraft>(EMPTY_EVENT_DRAFT);
  const [options, setOptions] = useState<EventWizardOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setUpTickets, setSetUpTickets] = useState(true);
  /** The 4th Rope personnel were added once; removing them by hand doesn't bring them back. */
  const [templateApplied, setTemplateApplied] = useState(false);
  // null = the default for the type (autofill on 4th Rope shows).
  const [autofillChoice, setAutofillChoice] = useState<boolean | null>(null);
  const autofill = autofillChoice ?? draft.type === "4th Rope";

  useEffect(() => {
    let alive = true;
    service
      .getEventWizardOptions()
      .then((loaded) => alive && setOptions(loaded))
      .catch((cause) => {
        if (!alive) return;
        setOptions(EMPTY_OPTIONS);
        setOptionsError(cause instanceof Error ? cause.message : "Crew and venues couldn't load.");
      });
    return () => {
      alive = false;
    };
  }, [service]);

  const contacts = options?.contacts ?? [];
  const readiness = options?.readiness[draft.type] ?? [];
  const templateCount = options ? fourthRopeStaff(contacts).length : null;
  const fourthRopeLoading = step === 0 && autofill && !templateApplied && !options;

  const setType = (type: ProjectType) => {
    const keep = autofillChoice ?? type === "4th Rope";
    setDraft((d) => ({ ...d, type, staff: keep ? d.staff : d.staff.filter((s) => !s.fromTemplate) }));
    if (!keep) setTemplateApplied(false);
  };

  /** Adds the manual's personnel (from Crew) that aren't on the crew yet, filling free positions. */
  const applyTemplate = (source: WizardContact[]) => {
    const template = fourthRopeStaff(source);
    setDraft((d) => {
      const fresh = newCrewEntries(d.staff, template);
      const held = new Set(d.staff.flatMap((s) => staffPositions(s)));
      return {
        ...d,
        staff: [
          ...fresh.map((t) => {
            const free = staffPositions(t).filter((p) => !held.has(p));
            return { ...t, position: free[0], positions: free };
          }),
          ...d.staff,
        ],
      };
    });
    setTemplateApplied(true);
  };

  const chooseAutofill = (on: boolean) => {
    setAutofillChoice(on);
    if (on) {
      if (options) applyTemplate(options.contacts);
    } else {
      setDraft((d) => ({ ...d, staff: d.staff.filter((s) => !s.fromTemplate) }));
      setTemplateApplied(false);
    }
  };

  // Crew that finishes loading after "autofill" was chosen fills in then.
  useEffect(() => {
    if (step === 1 && autofill && !templateApplied && options) applyTemplate(options.contacts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, autofill, templateApplied, options]);

  const next = () => {
    hapticFeedback("light");
    if (step === 0 && autofill && !templateApplied && options) applyTemplate(options.contacts);
    setStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1));
  };

  const basicsReady = Boolean(draft.name.trim());
  const crewCount = draft.staff.filter((s) => s.name.trim()).length;
  const taskCount = draft.schedule.filter((t) => t.task.trim() || t.time.trim()).length;
  const timesCount = KEY_TIME_FIELDS.filter((f) => draft.brief[f]).length;

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const { eventId } = await service.createCanonicalEvent(draftForCreate(draft));
      hapticFeedback("success");
      onCreated(eventId, setUpTickets, draft.name.trim());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The event wasn't created. Try again.");
      setCreating(false);
    }
  };

  return (
    <MobileScreen header={<MobileHeader title="New Event" onBack={onCancel} />}>
      <section className="max-w-[720px] space-y-5 pb-10">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/40">
            Step {step + 1} of {WIZARD_STEPS.length}
          </p>
          <h1 className="mt-1 text-[24px] font-bold tracking-[-0.02em] text-white">{WIZARD_STEPS[step]}</h1>
          <p className="mt-1 text-[13px] text-white/50">
            Set up the workspace in a few steps — crew and paperwork can always be added later too.
          </p>
        </div>

        <ol className="flex items-center gap-1.5" aria-label="Steps">
          {WIZARD_STEPS.map((label, i) => (
            <li key={label} className="flex min-w-0 flex-1 items-center gap-1.5" aria-current={i === step ? "step" : undefined}>
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  i < step
                    ? "bg-[#F5A524] text-black"
                    : i === step
                      ? "border-2 border-[#F5A524] text-[#F5A524]"
                      : "border border-white/15 text-white/40"
                }`}
              >
                {i < step ? <Check size={14} /> : i + 1}
              </span>
              <span className="sr-only">{label}</span>
              {i < WIZARD_STEPS.length - 1 && (
                <span className={`h-px flex-1 ${i < step ? "bg-[#F5A524]" : "bg-white/10"}`} />
              )}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <BasicsStep draft={draft} setDraft={setDraft} setType={setType} venues={options?.venues ?? []} />
        )}
        {step === 1 && (
          <CrewStep
            draft={draft}
            setDraft={setDraft}
            options={options ?? EMPTY_OPTIONS}
            autofill={autofill}
            onAutofill={chooseAutofill}
            templateCount={templateCount}
            loadError={optionsError}
          />
        )}
        {step === 2 && <PaperworkStep draft={draft} setDraft={setDraft} covertOsBaseUrl={covertOsBaseUrl} />}
        {step === 3 && (
          <div className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#111] p-5">
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
              <Summary label="Tasks" value={readiness.length + taskCount} />
              <Summary label="Crew" value={crewCount} />
              <Summary label="Key times" value={timesCount} />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/40">Event</p>
              <p className="text-[14px] text-white">
                {draft.name || "Untitled"}
                {draft.venue ? ` · ${draft.venue}` : ""}
                {draft.city ? ` · ${draft.city}` : ""}
              </p>
              <p className="text-[12px] text-white/45">
                {EVENT_TYPE_LABEL[draft.type]} · {draft.date || "Date TBC"}
                {KEY_TIME_FIELDS.filter((f) => draft.brief[f])
                  .map((f) => ` · ${briefTimeLabel(f, draft.type)} ${formatTime(draft.brief[f])}`)
                  .join("")}
              </p>
            </div>
            {crewCount > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/40">Crew</p>
                <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                  {draft.staff
                    .filter((s) => s.name.trim())
                    .map((s, i) => (
                      <span
                        key={`${s.name}-${i}`}
                        className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[12px] text-white/80"
                      >
                        {s.name} · {s.role || "Crew"}
                      </span>
                    ))}
                </div>
                <p className="text-[11px] text-white/40">
                  A production channel will be created in Covert OS and these crew members added automatically.
                </p>
              </div>
            ) : (
              <p className="rounded-xl bg-white/[0.04] p-3 text-[12px] text-white/50">
                No crew added yet — you can still add crew from the event's Crew tab in Covert OS after creating it,
                but the project channel will start with just you.
              </p>
            )}
            <p className="rounded-xl bg-[#F5A524]/10 p-3 text-[12px] text-white/80">
              {readiness.length} {readinessTitle(draft.type)} tasks will be created unassigned. Crew can claim an open
              task; managers can assign any crew member.
            </p>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 p-3.5">
              <input
                type="checkbox"
                name="set-up-tickets"
                checked={setUpTickets}
                onChange={(e) => setSetUpTickets(e.target.checked)}
                className="mt-0.5 size-4 accent-[#F5A524]"
              />
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-white">Set up tickets next</span>
                <span className="block text-[12px] text-white/45">
                  Opens this event's ticket setup as soon as it's created (prices, ticket types, perks and the public
                  page). You can also do it later from the event.
                </span>
              </span>
            </label>
            {error && (
              <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" disabled={step === 0 || creating} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            <ChevronLeft size={16} /> Back
          </Button>
          {step < WIZARD_STEPS.length - 1 ? (
            <Button variant="primary" disabled={(step === 0 && !basicsReady) || fourthRopeLoading} onClick={next}>
              Next <ChevronRight size={16} />
            </Button>
          ) : (
            <Button variant="primary" disabled={!basicsReady || creating} onClick={() => void create()}>
              {creating ? "Creating…" : "Create workspace"}
            </Button>
          )}
        </div>
        {step === 0 && !basicsReady && (
          <p className="text-right text-[11px] text-white/40">Give the event a name to continue.</p>
        )}
      </section>
    </MobileScreen>
  );
}

// ------------------------------------------------------------------ steps

const panel = "rounded-2xl border border-white/[0.07] bg-[#111] p-5";
const labelText = "text-[12px] font-medium text-white/50";

function BasicsStep({
  draft,
  setDraft,
  setType,
  venues,
}: {
  draft: NewEventDraft;
  setDraft: React.Dispatch<React.SetStateAction<NewEventDraft>>;
  setType: (type: ProjectType) => void;
  venues: EventWizardOptions["venues"];
}) {
  const typeId = useId();
  const cities = useMemo(() => [...new Set(venues.map((v) => v.city))].sort(), [venues]);
  const cityKey = draft.city.split(",")[0]!.trim().toLowerCase();
  const inCity = venues.filter((v) => cityKey && v.city.split(",")[0]!.trim().toLowerCase() === cityKey);
  const venueChoices = (inCity.length ? inCity : venues).map((v) => ({
    value: v.id,
    label: v.name,
    hint: v.city,
  }));
  const canOfferSave = !draft.venueId && draft.venue.trim().length > 0 && cityKey.length > 0;

  return (
    <div className={`${panel} space-y-4`}>
      <div className="space-y-1.5">
        <label htmlFor={typeId} className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/40">
          Event type
        </label>
        <select
          id={typeId}
          name="event-type"
          className="co-input"
          value={draft.type}
          onChange={(e) => setType(e.target.value as ProjectType)}
        >
          {PROJECT_TYPES.map((type) => (
            <option key={type} value={type}>
              {EVENT_TYPE_LABEL[type]}
            </option>
          ))}
        </select>
        <p className="text-[12px] text-white/40">{TYPE_HINT[draft.type]}</p>
      </div>
      <Field label="Event name" name="event-name" value={draft.name} onChange={(name) => setDraft((d) => ({ ...d, name }))} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Codename (optional)"
          name="codename"
          value={draft.codename}
          onChange={(codename) => setDraft((d) => ({ ...d, codename }))}
        />
        <Field label="Client" name="client" value={draft.client} onChange={(client) => setDraft((d) => ({ ...d, client }))} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className={labelText}>City</span>
          <PickInput
            label="City"
            name="city"
            value={draft.city}
            placeholder="Philadelphia, PA"
            options={cities.map((city) => ({ value: city, label: city }))}
            onType={(city) => setDraft((d) => ({ ...d, city }))}
            onPick={(city) => setDraft((d) => ({ ...d, city }))}
          />
        </div>
        <div className="space-y-1.5">
          <span className={labelText}>Venue</span>
          <PickInput
            label="Venue"
            name="venue"
            value={draft.venue}
            placeholder={inCity.length ? `${inCity.length} venues in this city` : "Type or pick a venue"}
            options={venueChoices}
            onType={(venue) => setDraft((d) => ({ ...d, venue, venueId: null }))}
            onPick={(id) => {
              const venue = venues.find((v) => v.id === id);
              if (venue) setDraft((d) => ({ ...d, venue: venue.name, venueId: venue.id, city: venue.city, saveVenue: false }));
            }}
          />
          {canOfferSave && (
            <label className="flex items-center gap-2 text-[12px] text-white/50">
              <input
                type="checkbox"
                name="save-venue"
                checked={draft.saveVenue}
                onChange={(e) => setDraft((d) => ({ ...d, saveVenue: e.target.checked }))}
                className="size-4 accent-[#F5A524]"
              />
              Save to Venues
            </label>
          )}
        </div>
      </div>
      <Field label="Date" name="date" type="date" value={draft.date} onChange={(date) => setDraft((d) => ({ ...d, date }))} />
      <div className="space-y-1.5">
        <p className={labelText}>Key times (optional)</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {KEY_TIME_FIELDS.map((field) => (
            <label key={field} className="space-y-1">
              <span className="text-[11px] text-white/45">{briefTimeLabel(field, draft.type)}</span>
              <input
                type="time"
                name={`time-${field}`}
                className="co-input"
                value={draft.brief[field] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, brief: { ...d.brief, [field]: e.target.value } }))}
              />
            </label>
          ))}
        </div>
        <HelpButton title="Key times" label="Where do these go?">
          <p>Key times go in the event brief in Covert OS. Add radio channels, parking and the rest there later.</p>
          <p>Doors and show start also set the event's times for tickets and reminder messages.</p>
        </HelpButton>
      </div>
    </div>
  );
}

function CrewStep({
  draft,
  setDraft,
  options,
  autofill,
  onAutofill,
  templateCount,
  loadError,
}: {
  draft: NewEventDraft;
  setDraft: React.Dispatch<React.SetStateAction<NewEventDraft>>;
  options: EventWizardOptions;
  autofill: boolean;
  onAutofill: (on: boolean) => void;
  templateCount: number | null;
  loadError: string | null;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [tier, setTier] = useState<CrewTier>("crew");
  const [personId, setPersonId] = useState<string>();
  const [position, setPosition] = useState("");
  const { team, contacts } = options;
  const pickable = team.filter((m) => !draft.staff.some((s) => s.personId === m.userId));
  const fourthRope = draft.type === "4th Rope" || autofill;
  const sectionLabels = new Set(FOURTH_ROPE_CATEGORIES.map((key) => CONTACT_CATEGORIES[key].label));
  const inSection = (s: CrewEntry) => fourthRope && sectionLabels.has(s.department ?? "");
  const unusedContacts = contacts.filter(
    (c) => !draft.staff.some((s) => s.contactId === c.id || (c.linkedUserId && s.personId === c.linkedUserId)),
  );
  const quickAdd = fourthRope
    ? unusedContacts.filter((c) => c.roles.some((r) => isNotFourthRope(r.category)))
    : [];

  /** A typed name that exactly matches a team login or a Crew contact links to it. */
  const matchName = (value: string): { personId?: string; contactId?: string } | undefined => {
    const key = value.trim().toLowerCase();
    if (!key) return undefined;
    const member = team.find((m) => m.name.trim().toLowerCase() === key);
    if (member) return { personId: member.userId };
    const contact = contacts.find((c) => nameVariants(c.name).includes(key));
    if (contact) return { contactId: contact.id, personId: contact.linkedUserId ?? undefined };
    return undefined;
  };

  const add = () => {
    if (!name.trim()) return;
    const match = personId ? undefined : matchName(name);
    const entry: CrewEntry = {
      name: name.trim(),
      role: role.trim() || "Crew",
      position: position || undefined,
      ...(position ? { positions: [position] } : {}),
      tier,
      personId: personId ?? match?.personId,
      ...(match?.contactId ? { contactId: match.contactId } : {}),
    };
    setDraft((d) => ({ ...d, staff: [...d.staff, entry] }));
    setName("");
    setRole("");
    setPersonId(undefined);
    setPosition("");
    setTier("crew");
  };

  const addContact = (contact: WizardContact, only?: (category: WizardContact["category"]) => boolean) =>
    setDraft((d) => ({ ...d, staff: [...d.staff, contactToStaff(contact, only)] }));
  const remove = (index: number) => setDraft((d) => ({ ...d, staff: d.staff.filter((_, i) => i !== index) }));
  const editRow = (index: number, patch: Partial<CrewEntry>) =>
    setDraft((d) => ({ ...d, staff: d.staff.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  const renameRow = (index: number, value: string) => {
    const match = matchName(value);
    setDraft((d) => ({
      ...d,
      staff: d.staff.map((s, i) => {
        if (i !== index) return s;
        const next: CrewEntry = { ...s, name: value, personId: match?.personId };
        if (match?.contactId) next.contactId = match.contactId;
        else delete next.contactId;
        return next;
      }),
    }));
  };
  const addToSection = (label: string, sectionTier: CrewTier) =>
    setDraft((d) => ({
      ...d,
      staff: [...d.staff, { name: "", role: "", tier: sectionTier, department: label, fromTemplate: true }],
    }));

  const nameOptions = [...new Set([...team.map((m) => m.name), ...contacts.map((c) => c.name)])]
    .sort((a, b) => a.localeCompare(b))
    .map((item) => ({ value: item, label: item }));
  const others = draft.staff.map((s, index) => ({ s, index })).filter(({ s }) => !inSection(s));
  const findOptions = [
    ...pickable.map((m) => ({ value: `u:${m.userId}`, label: m.name, hint: [m.title, "Team login"].filter(Boolean).join(" · ") })),
    ...(!fourthRope ? unusedContacts : []).map((c) => ({
      value: `c:${c.id}`,
      label: c.name,
      hint: [c.role, CONTACT_CATEGORIES[c.category]?.label].filter(Boolean).join(" · "),
    })),
  ];

  return (
    <div className="space-y-4">
      <div className={`${panel} space-y-3`}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[15px] font-bold text-white">Crew &amp; personnel</p>
          <HelpButton title="Crew & personnel">
            <p><strong className="text-white">Autofill</strong> puts the 4th Rope Operations Manual's personnel (from Crew) in their roles. You can change anyone, add people or remove them.</p>
            <p><strong className="text-white">Enter manually</strong> to add the crew yourself.</p>
            <p>Pick team logins so they get the event channels, their tasks and My day in Covert OS. Personnel positions are optional and can be assigned later. A typed-in name is saved as an outside contact with no app access.</p>
          </HelpButton>
        </div>
        <div role="tablist" aria-label="Crew and personnel" className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-1">
          {[
            { key: true, label: "Autofill", count: templateCount },
            { key: false, label: "Enter manually", count: null },
          ].map((tab) => (
            <button
              key={tab.label}
              type="button"
              role="tab"
              aria-selected={autofill === tab.key}
              onClick={() => onAutofill(tab.key)}
              className={`min-h-10 rounded-full text-[13px] font-semibold transition-colors ${
                autofill === tab.key ? "bg-[#F5A524] text-black" : "text-white/60 hover:text-white"
              }`}
            >
              {tab.label}
              {tab.count !== null && tab.count !== undefined ? ` · ${tab.count}` : ""}
            </button>
          ))}
        </div>
        {loadError && <p className="text-[12px] text-red-300">{loadError} You can still type names in.</p>}
      </div>

      {fourthRope && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-[15px] font-bold text-white">4th Rope personnel</p>
            <HelpButton title="4th Rope personnel">
              <p>Filled in from Crew. Change a name to put someone else in that position, add people or remove anyone not working this show.</p>
            </HelpButton>
          </div>
          {FOURTH_ROPE_CATEGORIES.map((key) => {
            const category = CONTACT_CATEGORIES[key];
            const rows = draft.staff
              .map((s, index) => ({ s, index }))
              .filter(({ s }) => inSection(s) && s.department === category.label);
            return (
              <section key={key} className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                <p className="border-b border-white/[0.07] px-4 py-2.5 text-[12px] font-bold uppercase tracking-wide text-white/45">
                  {category.label} · {rows.filter(({ s }) => s.name.trim()).length}
                </p>
                <div className="divide-y divide-white/[0.05]">
                  {rows.map(({ s, index }) => (
                    <div key={index} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                      <input
                        className="co-input font-semibold"
                        name="crew-position"
                        aria-label="Position"
                        placeholder="Position (e.g. Production Assistant)"
                        value={s.role}
                        onChange={(e) => editRow(index, { role: e.target.value })}
                      />
                      <PickInput
                        label={`Name for ${s.role || "this position"}`}
                        name="crew-name"
                        value={s.name}
                        placeholder="Name"
                        options={nameOptions}
                        onType={(value) => renameRow(index, value)}
                        onPick={(value) => renameRow(index, value)}
                      />
                      <div className="flex items-center justify-between gap-2 sm:justify-end">
                        <span className="text-[11px] text-white/40">
                          {[...staffPositions(s), s.personId ? "linked" : ""].filter(Boolean).join(" · ")}
                        </span>
                        <RemoveButton label={`Remove ${s.name || s.role || "row"}`} onClick={() => remove(index)} />
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => addToSection(category.label, category.tier)}
                  className="flex w-full items-center gap-2 border-t border-white/[0.07] px-4 py-2.5 text-[13px] font-semibold text-[#F5A524] active:bg-white/[0.04]"
                >
                  <Plus size={15} /> Add person
                </button>
              </section>
            );
          })}
        </div>
      )}

      <div className={`${panel} space-y-3`}>
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/40">
          {fourthRope ? "Add anyone else" : "Add crew"}
        </p>
        {quickAdd.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[12px] text-white/45">Wrestling talent and affiliates from Crew</span>
            <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {quickAdd.map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  onClick={() => addContact(contact, isNotFourthRope)}
                  className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-[10px] co-press border border-white/10 px-3 text-[13px] font-semibold text-white active:bg-white/[0.06]"
                >
                  <Plus size={14} />
                  {contact.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {findOptions.length > 0 && (
          <PickInput
            label="Find a person"
            name="find-person"
            value=""
            clearOnPick
            placeholder="Type a name: your team or Crew contacts"
            options={findOptions}
            onType={() => undefined}
            onPick={(picked) => {
              if (picked.startsWith("c:")) {
                const contact = unusedContacts.find((c) => c.id === picked.slice(2));
                if (contact) addContact(contact);
                return;
              }
              const m = pickable.find((x) => x.userId === picked.slice(2));
              if (!m) return;
              setPersonId(m.userId);
              setName(m.name);
              setRole(m.title ?? "");
              setTier(m.role === "talent" ? "talent" : m.role === "crew" ? "crew" : "admin");
            }}
          />
        )}
        <label className="block space-y-1.5">
          <span className="text-[12px] text-white/45">Personnel position (optional)</span>
          <select name="personnel-position" className="co-input" value={position} onChange={(e) => setPosition(e.target.value)}>
            <option value="">Assign later</option>
            {EVENT_PERSONNEL_POSITIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem_auto]">
          <input
            className="co-input"
            name="crew-full-name"
            placeholder="Full name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setPersonId(undefined);
            }}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <input
            className="co-input"
            name="crew-role"
            placeholder="Role (e.g. Production Manager)"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <select name="crew-tier" className="co-input" value={tier} onChange={(e) => setTier(e.target.value as CrewTier)}>
            <option value="admin">Admin/Ops</option>
            <option value="crew">Crew</option>
            <option value="talent">Talent</option>
          </select>
          <button
            type="button"
            aria-label="Add to crew"
            disabled={!name.trim()}
            onClick={add}
            className="flex size-11 shrink-0 items-center justify-center justify-self-end rounded-xl bg-[#F5A524] text-black disabled:opacity-40"
          >
            <UserPlus size={17} />
          </button>
        </div>
      </div>

      {others.length > 0 && (
        <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
          {others.map(({ s, index }) => (
            <div key={`${s.name}-${index}`} className="flex items-center gap-3 p-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-white">{s.name}</span>
                <span className="block truncate text-[11px] capitalize text-white/40">
                  {s.role} · {s.tier ?? "crew"}
                  {staffPositions(s).length ? ` · ${staffPositions(s).join(", ")}` : ""}
                  {s.personId ? " · linked" : ""}
                </span>
              </span>
              <RemoveButton label={`Remove ${s.name}`} onClick={() => remove(index)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PaperworkStep({
  draft,
  setDraft,
  covertOsBaseUrl,
}: {
  draft: NewEventDraft;
  setDraft: React.Dispatch<React.SetStateAction<NewEventDraft>>;
  covertOsBaseUrl?: string | undefined;
}) {
  const addTask = () => setDraft((d) => ({ ...d, schedule: [...d.schedule, { time: "", task: "" }] }));
  const editTask = (index: number, patch: Partial<{ time: string; task: string }>) =>
    setDraft((d) => ({ ...d, schedule: d.schedule.map((t, i) => (i === index ? { ...t, ...patch } : t)) }));
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-2xl border border-dashed border-[#F5A524]/30 bg-[#111] p-5">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#F5A524]/12 text-[#F5A524]">
          <FileText size={19} />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-[14px] font-bold text-white">Day sheets, schedules and other files</p>
          <p className="text-[12px] text-white/45">
            Files live in the event's private file room in Covert OS. Once the event is created, add them from its
            Files page.
          </p>
          {covertOsBaseUrl && (
            <a
              href={`${covertOsBaseUrl}/events`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#F5A524]"
            >
              Open Covert OS <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>

      {draft.schedule.length === 0 ? (
        <Button variant="outline" className="w-full" onClick={addTask}>
          Add a timeline task
        </Button>
      ) : (
        <div className={`${panel} space-y-2`}>
          <div className="flex items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/40">Timeline</p>
            <button type="button" onClick={addTask} className="ml-auto text-[12px] font-semibold text-[#F5A524]">
              Add task
            </button>
          </div>
          {draft.schedule.map((t, i) => (
            <div key={`task-${i}`} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-2">
              <input
                type="time"
                name="task-time"
                aria-label="Time"
                className="co-input text-[13px] font-semibold text-[#F5A524]"
                value={t.time}
                onChange={(e) => editTask(i, { time: e.target.value })}
              />
              <input
                name="task-text"
                aria-label="Task"
                placeholder="What needs doing"
                className="co-input min-w-0 text-[13px]"
                value={t.task}
                onChange={(e) => editTask(i, { task: e.target.value })}
              />
              <RemoveButton
                label="Remove row"
                onClick={() => setDraft((d) => ({ ...d, schedule: d.schedule.filter((_, x) => x !== i) }))}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ small parts

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-white/[0.04] p-3">
      <p className="text-[18px] font-bold tabular-nums text-white">{value}</p>
      <p className="truncate text-[12px] text-white/45">{label}</p>
    </div>
  );
}

function Field({
  label,
  name,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={labelText}>
        {label}
      </label>
      <input id={id} name={name} type={type} className="co-input" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-9 shrink-0 items-center justify-center rounded-xl text-white/40 hover:text-red-400"
    >
      <X size={15} />
    </button>
  );
}

/** Type to filter, or pick from the list below (Covert OS's Combobox / SuggestInput). */
function PickInput({
  label,
  name,
  value,
  options,
  placeholder,
  onType,
  onPick,
  clearOnPick = false,
}: {
  label: string;
  name: string;
  value: string;
  options: { value: string; label: string; hint?: string }[];
  placeholder?: string;
  onType: (value: string) => void;
  onPick: (value: string) => void;
  clearOnPick?: boolean;
}) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(value), [value]);
  const query = text.trim().toLowerCase();
  const shown = options
    .filter((o) => !query || o.label.toLowerCase().includes(query) || (o.hint ?? "").toLowerCase().includes(query))
    .filter((o) => o.label.toLowerCase() !== query)
    .slice(0, 6);
  return (
    <div className="relative">
      <input
        className="co-input"
        name={name}
        aria-label={label}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          onType(e.target.value);
        }}
      />
      {open && shown.length > 0 && (
        <ul
          role="listbox"
          aria-label={label}
          className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-white/10 bg-[#161616] shadow-xl"
        >
          {shown.map((o) => (
            <li key={o.value}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(o.value);
                  setText(clearOnPick ? "" : o.label);
                  setOpen(false);
                }}
                className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-white/[0.05]"
              >
                <span className="text-[13px] font-semibold text-white">{o.label}</span>
                {o.hint && <span className="text-[11px] text-white/40">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
