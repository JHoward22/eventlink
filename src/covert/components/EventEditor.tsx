import React, { useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ImagePlus, Loader2, TriangleAlert, X } from "lucide-react";
import type { Event, TicketTier } from "../types";
import { EventCreatedError, type EventScreenSave } from "../services/TicketingService";
import {
  EVENT_TYPES,
  EVENT_TYPE_LABEL,
  basicsChanged,
  eventFromScreen,
  hasSales,
  screenFromEvent,
  screenProblems,
  type ScreenState,
  type ScreenTab,
} from "../eventScreen";
import { fromLocalInput, slugify, toLocalInput } from "../ticketSetup";
import { resolveEventImage } from "../eventAssets";
import { formatDateTime, formatEventWhen } from "../dates";
import { shrinkImage } from "../flyerImage";
import { hapticFeedback } from "../haptics";
import { Button, EventImage, MobileHeader, MobileScreen } from "./MobileShell";
import { CodesSection, PoliciesSection, TicketTypesSection } from "./EventTicketFields";

const TABS: { id: ScreenTab; label: string }[] = [
  { id: "details", label: "Details" },
  { id: "tickets", label: "Tickets" },
  { id: "review", label: "Review" },
];

const ARTWORK_PRESETS = [
  { key: "fourthRopeArena", label: "4th Rope Arena" },
  { key: "westsideConcert", label: "Live concert" },
  { key: "vipLounge", label: "VIP Lounge" },
  { key: "championshipRing", label: "Championship Ring" },
];
const isPreset = (image: string) => !image || ARTWORK_PRESETS.some((art) => art.key === image);

const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);

/**
 * The event screen: new and edited events, in demo and production alike. Details, Tickets and
 * Review; Back and Next move between them and the only save is on Review.
 */
export function EventEditor({
  event,
  initialTab = "details",
  canEditBasics,
  onSave,
  onUploadFlyer,
  onCreated,
  onDone,
  onClose,
}: {
  /** The event being edited; none for a new event. */
  event?: Event | undefined;
  initialTab?: ScreenTab;
  /** Managers change the Covert OS event's name, type, date, time and place. */
  canEditBasics: boolean;
  onSave: (input: EventScreenSave) => Promise<string>;
  onUploadFlyer: (image: Blob, eventId: string | null) => Promise<string>;
  /** A new event was created but its tickets weren't saved: keep editing that event. */
  onCreated: (eventId: string) => void;
  onDone: (eventId: string, saved: Event, created: boolean) => void;
  onClose: () => void;
}) {
  const isNew = !event;
  const [state, setState] = useState<ScreenState>(() => screenFromEvent(event));
  const [tab, setTab] = useState<ScreenTab>(initialTab);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [triedSave, setTriedSave] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<ScreenState>) => setState((current) => ({ ...current, ...patch }));
  const problems = screenProblems(state, event);
  const basicsLocked = !isNew && !canEditBasics;
  const salesLocked = hasSales(event);
  const vipSold = Boolean(event?.tiers.some((tier) => tier.kind === "table" && tier.sold > 0));

  const go = (next: ScreenTab) => {
    setTab(next);
    scroller.current?.scrollIntoView?.({ block: "start" });
  };
  const index = TABS.findIndex((item) => item.id === tab);

  const save = async () => {
    setTriedSave(true);
    if (problems.length) {
      hapticFeedback("error");
      return;
    }
    setSaving(true);
    setError(null);
    const saved = eventFromScreen(state, event);
    try {
      const eventId = await onSave({
        event: saved,
        isNew,
        basicsChanged: basicsChanged(state, event),
        readinessAutofill: state.readinessAutofill,
      });
      hapticFeedback("success");
      onDone(eventId, { ...saved, id: eventId }, isNew);
    } catch (cause) {
      hapticFeedback("error");
      if (cause instanceof EventCreatedError) onCreated(cause.eventId);
      setError(cause instanceof Error ? cause.message : "The event couldn't be saved. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const bottomBar =
    tab === "review" ? (
      <div className="flex w-full gap-2.5">
        <Button variant="secondary" className="flex-1" disabled={saving} onClick={() => go("tickets")}>
          <ChevronLeft size={16} /> Back
        </Button>
        <Button variant="gold" className="flex-[2]" disabled={saving} onClick={() => void save()}>
          {saving ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Saving…
            </>
          ) : isNew ? (
            "Create event"
          ) : (
            "Save changes"
          )}
        </Button>
      </div>
    ) : (
      <div className="flex w-full gap-2.5">
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => (index === 0 ? onClose() : go(TABS[index - 1]!.id))}
        >
          <ChevronLeft size={16} /> {index === 0 ? "Cancel" : "Back"}
        </Button>
        <Button variant="primary" className="flex-1" onClick={() => go(TABS[index + 1]!.id)}>
          Next <ChevronRight size={16} />
        </Button>
      </div>
    );

  return (
    <MobileScreen
      contentWidth="narrow"
      header={
        <MobileHeader
          title={isNew ? "New Event" : "Edit Event"}
          {...(isNew ? {} : { subtitle: event.name })}
          onBack={onClose}
        />
      }
      bottomBar={bottomBar}
    >
      <div ref={scroller} className="space-y-5 pb-2">
        <div className="posh-tab-bar" role="tablist" aria-label="Event">
          {TABS.map((item) => {
            const count = item.id !== "review" ? problems.filter((p) => p.tab === item.id).length : 0;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => go(item.id)}
                className={tab === item.id ? "is-active" : ""}
              >
                {item.label}
                {triedSave && count > 0 ? <span className="ml-1.5 text-[#F87171]">· {count}</span> : null}
              </button>
            );
          })}
        </div>

        {tab === "details" && (
          <DetailsTab
            state={state}
            set={set}
            event={event}
            isNew={isNew}
            basicsLocked={basicsLocked}
            onUploadFlyer={onUploadFlyer}
          />
        )}
        {tab === "tickets" && (
          <TicketsTab state={state} set={set} salesLocked={salesLocked} vipSold={vipSold} />
        )}
        {tab === "review" && (
          <ReviewTab
            state={state}
            set={set}
            event={event}
            problems={triedSave ? problems : []}
            error={error}
            onEdit={go}
            onDismissError={() => setError(null)}
          />
        )}
      </div>
    </MobileScreen>
  );
}

// ------------------------------------------------------------------ parts

function SectionHeader({ label }: { label: string }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="text-[13px] font-bold text-[#F5A524]">{label}</span>
      <div className="h-px flex-1 bg-[#F5A524]/20" />
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <span className="mb-1.5 block text-[13px] font-semibold text-white/60">{children}</span>;
}

/** A setting with an on/off switch; its own settings show under it while it's on. */
function ToggleRow({
  label,
  desc,
  on,
  onToggle,
  disabled = false,
  lockedNote,
  children,
}: {
  label: string;
  desc: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  disabled?: boolean;
  lockedNote?: string | undefined;
  children?: React.ReactNode;
}) {
  return (
    <div className="border-b border-white/[0.05] last:border-b-0">
      <div className="flex items-center justify-between gap-3 px-4 py-4">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-white">{label}</p>
          <p className="text-[12px] text-white/40">{disabled && lockedNote ? lockedNote : desc}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={label}
          disabled={disabled}
          onClick={() => onToggle(!on)}
          className={`h-7 w-12 shrink-0 rounded-full p-1 transition-colors disabled:opacity-40 ${on ? "bg-[#F5A524]" : "bg-[#2B3040]"}`}
        >
          <div className={`h-5 w-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : "translate-x-0"}`} />
        </button>
      </div>
      {on && children ? <div className="space-y-3 px-4 pb-4">{children}</div> : null}
    </div>
  );
}

const card = "overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]";

function DetailsTab({
  state,
  set,
  event,
  isNew,
  basicsLocked,
  onUploadFlyer,
}: {
  state: ScreenState;
  set: (patch: Partial<ScreenState>) => void;
  event?: Event | undefined;
  isNew: boolean;
  basicsLocked: boolean;
  onUploadFlyer: (image: Blob, eventId: string | null) => Promise<string>;
}) {
  const [uploading, setUploading] = useState(false);
  const [flyerError, setFlyerError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const customFlyer = !isPreset(state.image);
  const linkBase = `${typeof window === "undefined" ? "" : window.location.origin}/events/`;

  const pickFlyer = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setFlyerError(null);
    try {
      const image = await shrinkImage(file);
      set({ image: await onUploadFlyer(image, event?.id || null) });
      hapticFeedback("success");
    } catch (cause) {
      setFlyerError(cause instanceof Error ? cause.message : "The flyer couldn't be uploaded.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section>
        <SectionHeader label="Event" />
        {basicsLocked && (
          <p className="mb-3 rounded-xl bg-white/[0.04] px-3.5 py-3 text-[12px] text-white/55">
            Only managers can change the event's type, name, date and place.
          </p>
        )}
        <div className="space-y-4">
          <div>
            <Label>Event type</Label>
            <div className="grid grid-cols-2 gap-2">
              {EVENT_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  disabled={basicsLocked}
                  aria-pressed={state.type === type}
                  onClick={() => set({ type })}
                  className={`min-h-[42px] rounded-xl border px-3 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                    state.type === type
                      ? "border-[#F5A524]/40 bg-[#232734] text-white"
                      : "border-white/[0.08] bg-[#111] text-white/50"
                  }`}
                >
                  {EVENT_TYPE_LABEL[type]}
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <Label>Event name</Label>
            <input
              name="event-name"
              className="co-input"
              disabled={basicsLocked}
              value={state.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. 4th Rope: Heels Have Eyes IV"
            />
          </label>
          {/* Side by side only when there's room: date and time pickers can't shrink. */}
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <label className="block min-w-0">
              <Label>Date</Label>
              <input
                name="event-date"
                type="date"
                className="co-input min-w-0"
                disabled={basicsLocked}
                value={state.date}
                onChange={(e) => set({ date: e.target.value })}
              />
            </label>
            <label className="block min-w-0">
              <Label>Doors time</Label>
              <input
                name="doors-time"
                type="time"
                className="co-input min-w-0"
                disabled={basicsLocked}
                value={state.doors}
                onChange={(e) => set({ doors: e.target.value })}
              />
            </label>
          </div>
          <label className="block">
            <Label>Venue</Label>
            <input
              name="venue"
              className="co-input"
              disabled={basicsLocked}
              value={state.venue}
              onChange={(e) => set({ venue: e.target.value })}
              placeholder="Buffalo RiverWorks"
            />
          </label>
          <label className="block">
            <Label>City</Label>
            <input
              name="city"
              className="co-input"
              disabled={basicsLocked}
              value={state.city}
              onChange={(e) => set({ city: e.target.value })}
              placeholder="Buffalo, NY"
            />
          </label>
        </div>
      </section>

      <section>
        <SectionHeader label="Cover artwork" />
        <div className="space-y-3">
          {customFlyer ? (
            <div className="relative overflow-hidden rounded-2xl border border-[#F5A524]">
              <EventImage src={state.image} alt="Event flyer" className="h-44 w-full object-cover" />
              <span className="absolute bottom-2 left-2.5 rounded-lg bg-black/70 px-2 py-0.5 text-[10px] font-bold text-[#F5A524]">
                Your flyer
              </span>
              <button
                type="button"
                aria-label="Remove flyer"
                onClick={() => set({ image: "" })}
                className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full bg-black/70 text-white"
              >
                <X size={15} />
              </button>
            </div>
          ) : null}
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInput.current?.click()}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#F5A524]/40 text-[13px] font-semibold text-[#F5A524] disabled:opacity-60"
          >
            {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
            {uploading ? "Uploading flyer…" : customFlyer ? "Replace flyer" : "Upload flyer"}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            className="hidden"
            aria-label="Flyer image"
            onChange={(e) => {
              void pickFlyer(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {flyerError && <p className="text-[12px] text-red-300">{flyerError}</p>}
          <p className="text-[12px] text-white/40">Or use built-in artwork:</p>
          <div className="grid grid-cols-4 gap-2">
            {ARTWORK_PRESETS.map((art) => (
              <button
                key={art.key}
                type="button"
                aria-label={art.label}
                aria-pressed={state.image === art.key}
                onClick={() => set({ image: art.key })}
                className={`overflow-hidden rounded-xl border-2 transition-all ${state.image === art.key ? "border-[#F5A524]" : "border-transparent opacity-60"}`}
              >
                <EventImage src={resolveEventImage(art.key)} alt={art.label} className="h-14 w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section>
        <SectionHeader label="Additional details" />
        <label className="block">
          <Label>
            Event summary <span className="font-normal text-white/30">(optional)</span>
          </Label>
          <textarea
            name="event-summary"
            value={state.description}
            onChange={(e) => set({ description: e.target.value })}
            rows={4}
            placeholder="Match card, lineup, VIP perks…"
            className="co-input resize-none"
          />
        </label>
      </section>

      <section>
        <SectionHeader label="Visibility" />
        <div className={card}>
          <ToggleRow
            label="Show on Explore"
            desc={state.listed ? "Listed in the fan store" : "Only people with the link can find it"}
            on={state.listed}
            onToggle={(listed) => set({ listed })}
          />
          <ToggleRow
            label="Password protected"
            desc="Fans enter a password to see and buy tickets"
            on={state.passwordOn}
            onToggle={(passwordOn) =>
              set({
                passwordOn,
                // Switched off: the tickets the password guarded are open to everyone again.
                ...(passwordOn
                  ? {}
                  : {
                      tiers: state.tiers.map((tier) =>
                        tier.visibility === "code" ? { ...tier, visibility: "public" as const } : tier,
                      ),
                    }),
              })
            }
          >
            <label className="block">
              <Label>Password</Label>
              <input
                name="event-password"
                className="co-input font-mono uppercase tracking-wider"
                value={state.password}
                autoComplete="off"
                onChange={(e) => set({ password: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })}
                placeholder="VIPNIGHT"
              />
              <span className="mt-1.5 block text-[11px] text-white/40">
                3–40 letters, numbers, dashes or underscores. Share it with the fans you invite.
              </span>
            </label>
          </ToggleRow>
          <div className="space-y-1.5 px-4 py-4">
            <Label>Public link</Label>
            <div className="flex items-center overflow-hidden rounded-[0.875rem] border border-white/[0.08] bg-white/[0.05]">
              <span className="shrink-0 truncate pl-3 text-[12px] text-white/35 max-[420px]:hidden">{linkBase}</span>
              <input
                name="public-slug"
                aria-label="Public link name"
                className="min-h-12 min-w-0 flex-1 bg-transparent px-3 font-mono text-[13px] text-white outline-none"
                value={state.slug}
                onChange={(e) => set({ slug: e.target.value })}
                placeholder={slugify(state.name) || "my-event"}
              />
            </div>
          </div>
        </div>
      </section>

      {isNew && (
        <section>
          <SectionHeader label="Covert OS" />
          <div className={card}>
            <ToggleRow
              label="Add the readiness checklist"
              desc={`The ${state.type} checklist goes on the event's tasks in Covert OS`}
              on={state.readinessAutofill}
              onToggle={(readinessAutofill) => set({ readinessAutofill })}
            />
          </div>
        </section>
      )}
    </div>
  );
}

function TicketsTab({
  state,
  set,
  salesLocked,
  vipSold,
}: {
  state: ScreenState;
  set: (patch: Partial<ScreenState>) => void;
  salesLocked: boolean;
  vipSold: boolean;
}) {
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const policiesFilled = Object.values(state.policy).every((value) => value.trim());
  return (
    <div className="space-y-6">
      <section>
        <SectionHeader label="Ticket types" />
        <div className={`${card} mb-3`}>
          <ToggleRow
            label="RSVP only"
            desc="Free RSVPs instead of paid tickets, no fees"
            on={state.rsvpOnly}
            onToggle={(rsvpOnly) =>
              set({
                rsvpOnly,
                tiers: state.tiers.map(
                  (tier): TicketTier =>
                    rsvpOnly
                      ? { ...tier, kind: "rsvp", price: 0 }
                      : tier.kind === "rsvp"
                        ? { ...tier, kind: "admission" }
                        : tier,
                ),
              })
            }
          />
        </div>
        <TicketTypesSection
          tiers={state.tiers}
          setTiers={(tiers: TicketTier[]) => set({ tiers })}
          rsvpOnly={state.rsvpOnly}
          capacityOn={state.capacityOn}
          passwordOn={state.passwordOn}
        />
      </section>

      <section>
        <SectionHeader label="Capacity & tables" />
        <div className={card}>
          <ToggleRow
            label="Limit event capacity"
            desc="One total for all ticket types together"
            on={state.capacityOn}
            disabled={salesLocked}
            lockedNote={state.capacityOn ? "Tickets are sold: change the number, not the setting" : "Can't be added once tickets are sold"}
            onToggle={(capacityOn) =>
              set({
                capacityOn,
                capacity:
                  state.capacity ||
                  state.tiers.reduce((sum, tier) => sum + (Number.isFinite(tier.quantity) ? tier.quantity : 0), 0),
              })
            }
          >
            <label className="block">
              <Label>Total capacity</Label>
              <input
                name="event-capacity"
                type="number"
                inputMode="numeric"
                min={1}
                className="co-input tabular-nums"
                value={state.capacity || ""}
                onChange={(e) => set({ capacity: e.target.value === "" ? 0 : Math.floor(Number(e.target.value)) })}
              />
              <span className="mt-1.5 block text-[11px] text-white/40">
                Every ticket type counts toward this. Each type's own number is the most of that type.
              </span>
            </label>
          </ToggleRow>
          {!state.rsvpOnly && (
            <ToggleRow
              label="VIP tables & suite deposits"
              desc="Fans pay a deposit to hold a table or suite"
              on={state.vipOn}
              disabled={vipSold}
              lockedNote="Tables are booked: change the details, not the setting"
              onToggle={(vipOn) =>
                set({ vipOn, ...(vipOn && !state.vipDeposit ? { vipDeposit: 500, vipTables: state.vipTables || 4 } : {}) })
              }
            >
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <label className="block min-w-0">
                  <Label>Deposit ($)</Label>
                  <input
                    name="vip-deposit"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    className="co-input min-w-0 tabular-nums"
                    value={state.vipDeposit || ""}
                    onChange={(e) => set({ vipDeposit: e.target.value === "" ? 0 : Number(e.target.value) })}
                  />
                </label>
                <label className="block min-w-0">
                  <Label>Tables or suites</Label>
                  <input
                    name="vip-tables"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    className="co-input min-w-0 tabular-nums"
                    value={state.vipTables || ""}
                    onChange={(e) => set({ vipTables: e.target.value === "" ? 0 : Math.floor(Number(e.target.value)) })}
                  />
                </label>
              </div>
              <label className="block">
                <Label>What's included</Label>
                <input
                  name="vip-details"
                  className="co-input"
                  value={state.vipNotes}
                  onChange={(e) => set({ vipNotes: e.target.value })}
                  placeholder="e.g. 6 passes + meet & greet"
                />
              </label>
            </ToggleRow>
          )}
        </div>
      </section>

      <section>
        <SectionHeader label="Sales window" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            <Label>Sales open</Label>
            <input
              name="sales-open"
              type="datetime-local"
              className="co-input min-w-0 text-[13px]"
              value={toLocalInput(state.salesStartAt)}
              onChange={(e) => set({ salesStartAt: fromLocalInput(e.target.value) || "" })}
            />
          </label>
          <label className="block min-w-0">
            <Label>Sales close</Label>
            <input
              name="sales-close"
              type="datetime-local"
              className="co-input min-w-0 text-[13px]"
              value={toLocalInput(state.salesEndAt)}
              onChange={(e) => set({ salesEndAt: fromLocalInput(e.target.value) || "" })}
            />
          </label>
        </div>
        <p className="mt-1.5 text-[11px] text-white/40">Leave empty to sell from publishing until the event.</p>
      </section>

      <section>
        <SectionHeader label="Promo & access codes" />
        <CodesSection promoCodes={state.promoCodes} setPromoCodes={(promoCodes) => set({ promoCodes })} />
      </section>

      <section>
        <button
          type="button"
          aria-expanded={policiesOpen}
          onClick={() => setPoliciesOpen((open) => !open)}
          className="mb-3 flex w-full items-center gap-3 text-left"
        >
          <span className="text-[13px] font-bold text-[#F5A524]">Buyer policies</span>
          <span className="text-[12px] text-white/40">{policiesFilled ? "· all filled in" : "· needs attention"}</span>
          <div className="h-px flex-1 bg-[#F5A524]/20" />
          <ChevronDown size={16} className={`text-white/50 transition-transform ${policiesOpen ? "rotate-180" : ""}`} />
        </button>
        {policiesOpen && <PoliciesSection policy={state.policy} setPolicy={(policy) => set({ policy })} />}
      </section>
    </div>
  );
}

function ReviewTab({
  state,
  set,
  event,
  problems,
  error,
  onEdit,
  onDismissError,
}: {
  state: ScreenState;
  set: (patch: Partial<ScreenState>) => void;
  event?: Event | undefined;
  problems: ReturnType<typeof screenProblems>;
  error: string | null;
  onEdit: (tab: ScreenTab) => void;
  onDismissError: () => void;
}) {
  const preview = eventFromScreen(state, event);
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4 py-2 text-[13px]">
      <span className="shrink-0 text-white/45">{label}</span>
      <span className="min-w-0 text-right font-semibold text-white">{value}</span>
    </div>
  );
  const summaryCard = (title: string, tab: ScreenTab, children: React.ReactNode) => (
    <div className={`${card} p-4`}>
      <div className="mb-1 flex items-center justify-between">
        <p className="text-[13px] font-bold text-white">{title}</p>
        <button type="button" onClick={() => onEdit(tab)} className="text-[12px] font-semibold text-[#F5A524]">
          Edit
        </button>
      </div>
      <div className="divide-y divide-white/[0.05]">{children}</div>
    </div>
  );
  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-[13px] text-red-200">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          <p className="min-w-0 flex-1">{error}</p>
          <button type="button" aria-label="Dismiss" onClick={onDismissError} className="shrink-0 text-red-200/70">
            <X size={15} />
          </button>
        </div>
      )}
      {problems.length > 0 && (
        <div role="alert" className="space-y-2 rounded-2xl border border-[#F5A524]/30 bg-[#F5A524]/10 p-3.5">
          <p className="text-[13px] font-bold text-[#F5A524]">Fix these to save</p>
          {problems.map((problem) => (
            <button
              key={`${problem.tab}-${problem.text}`}
              type="button"
              onClick={() => onEdit(problem.tab)}
              className="flex w-full items-start justify-between gap-3 text-left text-[12.5px] text-white/85"
            >
              <span>{problem.text}</span>
              <span className="shrink-0 font-semibold text-[#F5A524]">
                {problem.tab === "details" ? "Details" : "Tickets"}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className={`${card} p-0`}>
        <div className="relative h-44 md:h-52">
          <EventImage src={resolveEventImage(state.image)} alt={state.name || "Preview"} className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111] via-black/30 to-transparent" />
          <div className="absolute bottom-3 left-4 right-4">
            <p className="text-[11px] font-semibold text-[#F5A524]">{EVENT_TYPE_LABEL[state.type]}</p>
            <h3 className="font-display-title text-2xl font-extrabold text-[#F0F1F5]">{state.name || "Untitled event"}</h3>
          </div>
        </div>
        <div className="p-4">
          {row("Venue", [state.venue, state.city].filter(Boolean).join(" · ") || "—")}
          {row("Date & doors", state.date ? formatEventWhen({ date: state.date, time: state.doors }) : "Date to be announced")}
        </div>
      </div>

      {summaryCard(
        "Details",
        "details",
        <>
          {row("Explore", state.listed ? "Listed in the fan store" : "Hidden (link only)")}
          {row("Access", state.passwordOn ? `Password: ${state.password || "—"}` : "Open to everyone")}
          {row("Link", <span className="font-mono text-[12px]">/events/{preview.publicSlug || "—"}</span>)}
          {state.description ? row("Summary", <span className="line-clamp-2 font-normal text-white/75">{state.description}</span>) : null}
          {event ? null : row("Readiness checklist", state.readinessAutofill ? "Added in Covert OS" : "Not added")}
        </>,
      )}

      {summaryCard(
        "Tickets",
        "tickets",
        <>
          {state.tiers.map((tier) => (
            <div key={tier.id} className="py-2 text-[13px]">
              <div className="flex items-start justify-between gap-4">
                <span className="min-w-0 font-semibold text-white">{tier.name || "Untitled ticket"}</span>
                <span className="shrink-0 tabular-nums text-white/75">
                  {state.rsvpOnly || tier.kind === "rsvp" ? "Free" : money(tier.price)} · {tier.quantity}
                </span>
              </div>
              {tier.description ? <p className="mt-0.5 line-clamp-2 text-[12px] text-white/45">{tier.description}</p> : null}
            </div>
          ))}
          {row("RSVP only", state.rsvpOnly ? "On" : "Off")}
          {row("Capacity", state.capacityOn ? `${state.capacity} total` : "Each ticket type's own number")}
          {!state.rsvpOnly && state.vipOn
            ? row("VIP tables", `${state.vipTables} · ${money(state.vipDeposit)} deposit`)
            : null}
          {row(
            "Sales",
            state.salesStartAt || state.salesEndAt
              ? `${state.salesStartAt ? formatDateTime(state.salesStartAt) : "On publish"} – ${state.salesEndAt ? formatDateTime(state.salesEndAt) : "the event"}`
              : "From publishing until the event",
          )}
          {row("Codes", state.promoCodes.length ? `${state.promoCodes.length}` : "None")}
        </>,
      )}

      <div className={`${card} space-y-2.5 p-4`}>
        <p className="text-[13px] font-bold text-white">Status</p>
        <div className="grid grid-cols-2 gap-2">
          {(["Draft", "Live"] as const).map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={state.status === status}
              onClick={() => set({ status })}
              className={`min-h-[44px] rounded-xl border text-[13px] font-semibold transition-colors ${
                state.status === status
                  ? status === "Live"
                    ? "border-[#34D399]/40 bg-[#34D399]/15 text-[#34D399]"
                    : "border-[#F5A524]/40 bg-[#232734] text-[#F0F1F5]"
                  : "border-white/[0.08] bg-[#0B0C10] text-[#8C92A0]"
              }`}
            >
              {status === "Live" ? "Live (on sale)" : "Draft (hidden)"}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-white/40">
          {state.status === "Live"
            ? "Fans can buy as soon as you save."
            : "Fans can't see it until you set it live."}
        </p>
      </div>
    </div>
  );
}
