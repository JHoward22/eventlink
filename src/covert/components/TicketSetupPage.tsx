// @ts-nocheck -- ported prototype code; strict types pending
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { Event, EventPolicy, PromoCode, TicketTier } from "../types";
import {
  PERK_KIND_LABEL,
  PERK_PRESETS,
  POLICY_LABEL,
  TIER_KIND_LABEL,
  TIER_NAME_PRESETS,
  fromLocalInput,
  setupProblems,
  slugify,
  toLocalInput,
} from "../ticketSetup";
import { MobileScreen, MobileHeader, hapticFeedback } from "./MobileShell";

const EMPTY_POLICY: EventPolicy = {
  cancellation: "",
  reschedule: "",
  refund: "",
  transfer: "",
  reentry: "",
  age: "",
  accessibility: "",
  feeTaxDisplay: "",
  delivery: "",
};

const PRESETS: Record<"4th Rope" | "Concert", EventPolicy> = {
  "4th Rope": {
    cancellation: "Refund the ticket price if the event is cancelled and not rescheduled.",
    reschedule: "Tickets remain valid for the rescheduled date.",
    refund: "All sales are final except for a cancelled event.",
    transfer: "Tickets may be transferred before doors open.",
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
    transfer: "Tickets may be transferred before the event.",
    reentry: "Re-entry is not permitted unless venue staff approve it.",
    age: "Age restrictions appear on the public event listing.",
    accessibility: "Accessible inventory and venue assistance are available on request.",
    feeTaxDisplay: "The complete price, fees, and taxes are shown before confirmation.",
    delivery: "Digital passes are delivered by transactional email.",
  },
};

const money = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value || 0);
const when = (iso?: string) =>
  iso
    ? new Intl.DateTimeFormat("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(iso))
    : "";

type Draft = {
  slug: string;
  description: string;
  image: string;
  salesStartAt: string;
  salesEndAt: string;
  tiers: TicketTier[];
  promoCodes: PromoCode[];
  policy: EventPolicy;
};

const draftFrom = (event: Event): Draft => ({
  slug: event.publicSlug || slugify(event.name),
  description: event.description || "",
  image: event.image || "",
  salesStartAt: event.salesStartAt || "",
  salesEndAt: event.salesEndAt || "",
  tiers: structuredClone(event.tiers || []),
  promoCodes: structuredClone(event.promoCodes || []),
  policy: { ...EMPTY_POLICY, ...(event.ticketingPolicy || {}) },
});

type Notice = { tone: "success" | "error"; title: string; lines?: string[]; link?: string };

/**
 * Ticket setup for one event, the same way Covert OS edits a brief: it opens as a read-only
 * summary with an Edit button. Edit opens the fields; Save (draft) or Publish saves them and
 * returns to the summary with a message. Publishing again needs Edit and a change.
 */
export function TicketSetupPage({
  event,
  onSave,
  onBack,
}: {
  event: Event;
  onSave: (event: Event) => Promise<void>;
  onBack: () => void;
  canonicalEventUrl?: string;
}) {
  const published = event.status === "Live";
  // A first setup (nothing configured yet) opens straight into editing.
  const [editing, setEditing] = useState(() => !(event.tiers || []).length);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(event));
  const [saving, setSaving] = useState<"draft" | "publish" | "unpublish" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [expandedTiers, setExpandedTiers] = useState<Set<string>>(new Set());
  const policyKeys = useMemo(() => Object.keys(EMPTY_POLICY) as (keyof EventPolicy)[], []);
  const fanLink = `${window.location.origin}/events/${encodeURIComponent(event.publicSlug || event.id)}`;

  // Outside editing, always show what's really saved (after a save, a refresh or another device).
  useEffect(() => {
    if (!editing) setDraft(draftFrom(event));
  }, [editing, event]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(draftFrom(event));
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setTier = (index: number, patch: Partial<TicketTier>) =>
    set({ tiers: draft.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)) });

  const build = (status: Event["status"]): Event => ({
    ...event,
    publicSlug: slugify(draft.slug),
    description: draft.description,
    image: draft.image.trim(),
    salesStartAt: draft.salesStartAt || undefined,
    salesEndAt: draft.salesEndAt || undefined,
    tiers: draft.tiers,
    promoCodes: draft.promoCodes,
    ticketingPolicy: draft.policy,
    status,
  });

  const run = async (mode: "draft" | "publish" | "unpublish") => {
    const status = mode === "publish" ? "Live" : mode === "unpublish" ? "Draft" : event.status;
    const next = mode === "unpublish" ? { ...event, status: "Draft" as const } : build(status);
    const problems = setupProblems(next);
    if (problems.length) {
      hapticFeedback("error");
      setNotice({ tone: "error", title: "Fix these to save", lines: problems });
      return;
    }
    setSaving(mode);
    setNotice(null);
    try {
      await onSave(next);
      hapticFeedback("success");
      setEditing(false);
      setNotice(
        mode === "publish"
          ? { tone: "success", title: "Published. Tickets are on sale.", link: fanLink }
          : mode === "unpublish"
            ? { tone: "success", title: "Unpublished. The ticket page is hidden from fans." }
            : status === "Live"
              ? { tone: "success", title: "Changes saved and live.", link: fanLink }
              : {
                  tone: "success",
                  title: "Draft saved.",
                  lines: ["Fans can't see it until you publish."],
                },
      );
    } catch (reason) {
      hapticFeedback("error");
      setNotice({
        tone: "error",
        title: "Not saved",
        lines: [reason instanceof Error ? reason.message : "The ticket setup couldn't be saved."],
      });
    } finally {
      setSaving(null);
    }
  };

  const startEditing = () => {
    setDraft(draftFrom(event));
    setNotice(null);
    setEditing(true);
  };
  const cancelEditing = () => {
    setDraft(draftFrom(event));
    setNotice(null);
    setEditing(false);
  };

  const toggleTier = (id: string) =>
    setExpandedTiers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sectionHeader = (label: string) => (
    <div className="flex items-center gap-3 mt-7 mb-3 first:mt-0">
      <span className="text-[13px] font-bold text-[#F5A524]">{label}</span>
      <div className="flex-1 h-px bg-[#F5A524]/20" />
    </div>
  );

  const busy = saving !== null;
  const bottomBar = (
    <div className="space-y-2.5">
      {notice && <NoticeBox notice={notice} onClose={() => setNotice(null)} />}
      {editing ? (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={cancelEditing}
            className="min-h-[48px] rounded-full border border-white/10 px-4 text-[14px] font-semibold text-white/70 disabled:opacity-50"
          >
            <span className="flex items-center gap-1.5">
              <X size={16} /> Cancel
            </span>
          </button>
          <button
            type="button"
            disabled={busy || !dirty}
            onClick={() => void run("draft")}
            className="min-h-[48px] flex-1 rounded-full border border-white/15 text-[14px] font-bold text-white disabled:opacity-40"
          >
            {saving === "draft" ? "Saving…" : published ? "Save changes" : "Save draft"}
          </button>
          {!published && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run("publish")}
              className="min-h-[48px] flex-1 rounded-full bg-[#F5A524] text-[14px] font-bold text-black disabled:opacity-50"
            >
              {saving === "publish" ? "Publishing…" : "Publish"}
            </button>
          )}
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={startEditing}
            className="min-h-[48px] flex-1 rounded-full bg-[#F5A524] text-[14px] font-bold text-black disabled:opacity-50"
          >
            <span className="flex items-center justify-center gap-1.5">
              <Pencil size={16} /> Edit
            </span>
          </button>
          {published ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run("unpublish")}
              className="min-h-[48px] flex-1 rounded-full border border-white/15 text-[14px] font-bold text-white disabled:opacity-50"
            >
              {saving === "unpublish" ? "Unpublishing…" : "Unpublish"}
            </button>
          ) : (
            (event.tiers || []).length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run("publish")}
                className="min-h-[48px] flex-1 rounded-full border border-[#F5A524]/50 text-[14px] font-bold text-[#F5A524] disabled:opacity-50"
              >
                {saving === "publish" ? "Publishing…" : "Publish"}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );

  return (
    <MobileScreen
      header={<MobileHeader title="Ticket setup" subtitle={event.name} onBack={onBack} />}
      bottomBar={bottomBar}
      contentWidth="narrow"
    >
      <div className="pb-2">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-bold ${
              published ? "bg-[#34D399]/12 text-[#34D399]" : "bg-white/[0.07] text-white/60"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${published ? "bg-[#34D399]" : "bg-white/40"}`}
            />
            {published
              ? "Published · on sale"
              : event.pausedForReview
                ? "Paused · review needed"
                : "Draft · not on sale"}
          </span>
          {editing && (
            <span className="rounded-full bg-[#F5A524]/12 px-3 py-1 text-[12px] font-bold text-[#F5A524]">
              Editing
            </span>
          )}
        </div>

        {event.pausedForReview && !published && (
          <div className="mb-5 rounded-2xl border border-[#F5A524]/30 bg-[#F5A524]/10 p-3.5 text-[13px] text-white">
            <p className="font-bold text-[#F5A524]">Sales paused: the event changed in Covert OS</p>
            <p className="mt-1 text-white/75">
              The date, time or venue was changed in Covert OS, so ticket sales were paused. Check the
              details fans will see, then publish again to reopen sales.
            </p>
          </div>
        )}
        {editing ? (
          <EditForm
            draft={draft}
            set={set}
            setTier={setTier}
            expandedTiers={expandedTiers}
            toggleTier={toggleTier}
            policyKeys={policyKeys}
            sectionHeader={sectionHeader}
          />
        ) : (
          <Summary event={event} draft={draft} fanLink={fanLink} sectionHeader={sectionHeader} />
        )}
      </div>
    </MobileScreen>
  );
}

function NoticeBox({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const ok = notice.tone === "success";
  const [copied, setCopied] = useState(false);
  return (
    <div
      role={ok ? "status" : "alert"}
      className={`rounded-2xl border px-3.5 py-3 text-[13px] ${
        ok
          ? "border-[#34D399]/30 bg-[#34D399]/10 text-white"
          : "border-red-500/30 bg-red-500/10 text-red-100"
      }`}
    >
      <div className="flex items-start gap-2.5">
        {ok ? (
          <CheckCircle2 size={18} className="mt-px shrink-0 text-[#34D399]" />
        ) : (
          <TriangleAlert size={18} className="mt-px shrink-0 text-red-300" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-bold">{notice.title}</p>
          {notice.lines && notice.lines.length > 1 ? (
            <ul className="list-disc space-y-0.5 pl-4 text-[12px] opacity-90">
              {notice.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            notice.lines?.[0] && <p className="text-[12px] opacity-90">{notice.lines[0]}</p>
          )}
          {notice.link && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(notice.link!);
                setCopied(true);
              }}
              className="mt-1 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#F5A524]"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? "Link copied" : "Copy the ticket link"}
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={onClose}
          className="shrink-0 opacity-60"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

/** The saved setup, read-only (what fans get). */
function Summary({ event, draft, fanLink, sectionHeader }) {
  const row = (label, value, key = String(label)) => (
    <div
      key={key}
      className="flex items-start justify-between gap-4 border-t border-white/[0.05] py-2.5 first:border-t-0"
    >
      <span className="shrink-0 text-[13px] text-white/45">{label}</span>
      <span className="min-w-0 text-right text-[13px] font-semibold text-white break-words">
        {value}
      </span>
    </div>
  );
  return (
    <>
      {sectionHeader("Event details")}
      <div className="rounded-2xl border border-white/[0.07] bg-[#111] px-4 py-1.5">
        {row(
          "Ticket page",
          <span className="font-mono text-[12px]">/events/{draft.slug || event.id}</span>,
        )}
        {row(
          "Sales",
          draft.salesStartAt || draft.salesEndAt
            ? `${draft.salesStartAt ? `Open ${when(draft.salesStartAt)}` : "Open now"} · ${
                draft.salesEndAt ? `close ${when(draft.salesEndAt)}` : "no close date"
              }`
            : "Open as soon as it's published",
        )}
        {row("Artwork", draft.image ? "Added" : "None")}
      </div>
      {draft.description && (
        <p className="mt-3 whitespace-pre-line text-[13px] leading-relaxed text-white/70">
          {draft.description}
        </p>
      )}

      {sectionHeader("Tickets")}
      {draft.tiers.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/15 px-4 py-6 text-center text-[13px] text-white/45">
          No tickets yet. Tap Edit to add them.
        </p>
      ) : (
        <div className="space-y-2.5">
          {draft.tiers.map((tier) => (
            <div key={tier.id} className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-bold text-white">{tier.name}</p>
                  <p className="mt-0.5 text-[12px] text-white/45">
                    {TIER_KIND_LABEL[tier.kind || "admission"]} ·{" "}
                    {tier.quantity
                      ? `${tier.quantity} ${tier.kind === "rsvp" ? "spots" : "tickets"}`
                      : "No limit"}{" "}
                    · {tier.sold} {tier.kind === "rsvp" ? "going" : "sold"}
                    {tier.visibility && tier.visibility !== "public"
                      ? ` · ${tier.visibility === "code" ? "access code" : tier.visibility}`
                      : ""}
                  </p>
                </div>
                <p className="shrink-0 text-right text-[15px] font-bold text-[#F5A524] tabular-nums">
                  {tier.kind === "rsvp" ? "Free RSVP" : tier.price ? money(tier.price) : "Free"}
                  {tier.kind === "rsvp" && (
                    <span className="block text-[11px] font-semibold text-white/40">No fees</span>
                  )}
                </p>
              </div>
              {tier.description && (
                <p className="mt-2 whitespace-pre-line text-[13px] text-white/65">
                  {tier.description}
                </p>
              )}
              {(tier.entitlements || []).length > 0 && (
                <ul className="mt-2.5 space-y-1 border-t border-white/[0.05] pt-2.5">
                  {tier.entitlements.map((perk, i) => (
                    <li key={`${perk.code}-${i}`} className="text-[12px] text-white/70">
                      <span className="font-semibold text-white">
                        {perk.quantity > 1 ? `${perk.quantity}× ` : ""}
                        {perk.name}
                      </span>
                      {perk.description ? ` · ${perk.description}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {draft.promoCodes.length > 0 && (
        <>
          {sectionHeader("Promo & access codes")}
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] px-4 py-1.5">
            {draft.promoCodes.map((code) =>
              row(
                <span className="font-mono">{code.code}</span>,
                code.codeKind === "access"
                  ? "Access code"
                  : `${code.discountType === "percent" ? `${code.value}%` : money(code.value)} off${
                      code.active === false ? " · paused" : ""
                    }`,
                code.id,
              ),
            )}
          </div>
        </>
      )}

      {sectionHeader("Buyer policies")}
      <div className="rounded-2xl border border-white/[0.07] bg-[#111] px-4 py-1.5">
        {(Object.keys(POLICY_LABEL) as (keyof EventPolicy)[]).map((key) =>
          row(
            POLICY_LABEL[key],
            draft.policy[key] || <span className="text-red-300">Missing</span>,
          ),
        )}
      </div>
      {event.status === "Live" && (
        <p className="mt-4 break-all text-[12px] text-white/40">Fans buy at {fanLink}</p>
      )}
    </>
  );
}

/**
 * Free text with suggestions: type anything, or open the list and pick one. The list opens in
 * place (no floating layer), so it works inside cards and with the phone keyboard up.
 */
function PresetInput({
  value,
  onChange,
  presets,
  label,
  placeholder,
  onPick,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  presets: string[];
  label: string;
  placeholder?: string;
  onPick?: (value: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  // Every suggestion on opening; once typing starts, only the ones that match.
  const [typed, setTyped] = useState(false);
  const query = value.trim().toLowerCase();
  const shown = typed && query ? presets.filter((p) => p.toLowerCase().includes(query)) : presets;
  return (
    <div className={className}>
      <div className="relative">
        <input
          aria-label={label}
          name={label.toLowerCase().replace(/\s+/g, "-")}
          className="co-input pr-11 text-[14px] font-semibold"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => {
            setTyped(false);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            onChange(e.target.value);
            setTyped(true);
            setOpen(true);
          }}
        />
        <button
          type="button"
          aria-label={open ? `Hide ${label} suggestions` : `Show ${label} suggestions`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setTyped(false);
            setOpen((o) => !o);
          }}
          className="absolute inset-y-0 right-1 my-auto flex size-9 items-center justify-center rounded-xl text-white/45"
        >
          <ChevronDown
            size={16}
            className={open ? "rotate-180 transition-transform" : "transition-transform"}
          />
        </button>
      </div>
      {open && shown.length > 0 && (
        <div
          role="listbox"
          aria-label={label}
          className="mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-[#161616] p-1"
        >
          {shown.map((preset) => (
            <button
              key={preset}
              type="button"
              role="option"
              aria-selected={preset.toLowerCase() === query}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(preset);
                onPick?.(preset);
                setOpen(false);
              }}
              className="flex min-h-10 w-full items-center justify-between rounded-lg px-3 text-left text-[13px] text-white/85 hover:bg-white/[0.06]"
            >
              {preset}
              {preset.toLowerCase() === query && <Check size={14} className="text-[#F5A524]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const Field = ({ label, children, className = "" }) => (
  <label className={`block ${className}`}>
    <span className="mb-1.5 block text-[12px] font-semibold text-white/50">{label}</span>
    {children}
  </label>
);

function EditForm({ draft, set, setTier, expandedTiers, toggleTier, policyKeys, sectionHeader }) {
  const { tiers, promoCodes, policy } = draft;
  const setTiers = (next: TicketTier[]) => set({ tiers: next });
  const setPromoCodes = (next: PromoCode[]) => set({ promoCodes: next });
  const setPerk = (tierIndex: number, perkIndex: number, patch) =>
    setTier(tierIndex, {
      entitlements: (tiers[tierIndex].entitlements || []).map((perk, j) =>
        j === perkIndex ? { ...perk, ...patch } : perk,
      ),
    });

  return (
    <>
      {/* ── Event details ── */}
      {sectionHeader("Event details")}
      <div className="space-y-3.5">
        <Field label="Public link name (the end of the ticket page address)">
          <input
            name="public-slug"
            className="co-input font-mono text-[13px]"
            value={draft.slug}
            onChange={(e) => set({ slug: e.target.value })}
            placeholder="my-event-slug"
          />
        </Field>
        <Field label="Artwork URL">
          <input
            name="artwork-url"
            className="co-input text-[13px]"
            value={draft.image}
            onChange={(e) => set({ image: e.target.value })}
            placeholder="https://…"
          />
        </Field>
        {/* Stacked on phones (the date pickers are wide), side by side from tablets up. */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
          <Field label="Sales open">
            <input
              name="sales-open"
              className="co-input text-[13px]"
              type="datetime-local"
              value={toLocalInput(draft.salesStartAt)}
              onChange={(e) => set({ salesStartAt: fromLocalInput(e.target.value) || "" })}
            />
          </Field>
          <Field label="Sales close">
            <input
              name="sales-close"
              className="co-input text-[13px]"
              type="datetime-local"
              value={toLocalInput(draft.salesEndAt)}
              onChange={(e) => set({ salesEndAt: fromLocalInput(e.target.value) || "" })}
            />
          </Field>
        </div>
        <Field label="Public description">
          <textarea
            name="public-description"
            className="co-input min-h-[88px] resize-y text-[13px]"
            value={draft.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="Describe the event for fans…"
          />
        </Field>
      </div>

      {/* ── Tickets ── */}
      {sectionHeader("Tickets")}
      <div className="space-y-3">
        {tiers.map((tier, index) => {
          const expanded = expandedTiers.has(tier.id);
          return (
            <div
              key={tier.id}
              className="rounded-2xl border border-white/[0.07] bg-[#111] p-3.5 space-y-3"
            >
              <div className="flex items-start gap-2">
                <PresetInput
                  className="min-w-0 flex-1"
                  label="Ticket name"
                  value={tier.name}
                  presets={TIER_NAME_PRESETS}
                  placeholder="Pick or type a ticket name"
                  onChange={(name) =>
                    setTier(index, {
                      name,
                      // The release name follows the ticket name unless it was set separately.
                      ...(tier.releaseName === tier.name || !tier.releaseName
                        ? { releaseName: name }
                        : {}),
                    })
                  }
                  onPick={(name) => {
                    // Picking "RSVP" makes it an RSVP: always free, no fees.
                    if (name === "RSVP")
                      setTier(index, { name, releaseName: name, kind: "rsvp", price: 0 });
                  }}
                />
                <button
                  aria-label="Remove ticket"
                  title={
                    tier.sold > 0
                      ? "Tickets were sold: set the number of tickets to what's sold instead"
                      : "Remove ticket"
                  }
                  type="button"
                  disabled={tier.sold > 0}
                  onClick={() => setTiers(tiers.filter((_, i) => i !== index))}
                  className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-red-400/70 hover:text-red-400 disabled:opacity-25"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {tier.kind === "rsvp" ? (
                  <div>
                    <span className="mb-1.5 block text-[12px] font-semibold text-white/50">
                      Price
                    </span>
                    <p className="flex min-h-12 items-center rounded-[0.875rem] border border-[#34D399]/25 bg-[#34D399]/10 px-4 text-[13px] font-semibold text-[#34D399]">
                      Free · no fees
                    </p>
                  </div>
                ) : (
                  <Field label="Price ($)">
                    <input
                      name="ticket-price"
                      className="co-input text-[14px]"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={Number.isFinite(tier.price) ? tier.price : ""}
                      onChange={(e) =>
                        setTier(index, {
                          price: e.target.value === "" ? 0 : Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                )}
                <Field label={tier.kind === "rsvp" ? "Number of spots" : "Number of tickets"}>
                  <input
                    name="ticket-quantity"
                    className="co-input text-[14px]"
                    type="number"
                    inputMode="numeric"
                    min={tier.sold}
                    step="1"
                    value={tier.quantity}
                    onChange={(e) => {
                      const quantity =
                        e.target.value === "" ? 0 : Math.floor(Number(e.target.value));
                      setTiers(
                        tiers.map((item, i) =>
                          i === index ||
                          (tier.inventoryPoolId && item.inventoryPoolId === tier.inventoryPoolId)
                            ? { ...item, quantity }
                            : item,
                        ),
                      );
                    }}
                  />
                </Field>
              </div>
              <p className="text-[11px] text-white/35">
                {tier.sold} sold
                {tier.quantity > 0 ? ` · ${Math.max(0, tier.quantity - tier.sold)} left` : ""}
              </p>
              <Field label="Description (optional)">
                <textarea
                  name="ticket-description"
                  className="co-input min-h-[64px] resize-y text-[13px]"
                  value={tier.description || ""}
                  placeholder="What's included, where it's located, anything buyers should know"
                  onChange={(e) => setTier(index, { description: e.target.value })}
                />
              </Field>

              {/* Perks */}
              <div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-bold text-white/55">Included perks</p>
                  <button
                    type="button"
                    onClick={() =>
                      setTier(index, {
                        entitlements: [
                          ...(tier.entitlements || []),
                          {
                            code: `perk-${Date.now().toString(36)}`,
                            name: "",
                            kind: "other",
                            quantity: 1,
                            description: "",
                          },
                        ],
                      })
                    }
                    className="text-[12px] font-semibold text-[#F5A524]"
                  >
                    + Add perk
                  </button>
                </div>
                {(tier.entitlements || []).length === 0 && (
                  <p className="text-[12px] text-white/35">
                    None. Add early entry, a meet & greet, merch…
                  </p>
                )}
                {(tier.entitlements || []).map((perk, perkIndex) => (
                  <div
                    key={`${perk.code}-${perkIndex}`}
                    className="space-y-2 border-t border-white/[0.05] pt-2.5 first:border-t-0 first:pt-0"
                  >
                    <div className="flex items-start gap-2">
                      <PresetInput
                        className="min-w-0 flex-1"
                        label="Perk name"
                        value={perk.name}
                        presets={PERK_PRESETS.map((p) => p.name)}
                        placeholder="Pick or type a perk"
                        onChange={(name) => setPerk(index, perkIndex, { name })}
                        onPick={(name) => {
                          const preset = PERK_PRESETS.find((p) => p.name === name);
                          if (preset) setPerk(index, perkIndex, { name, kind: preset.kind });
                        }}
                      />
                      <button
                        aria-label="Remove perk"
                        type="button"
                        onClick={() =>
                          setTier(index, {
                            entitlements: (tier.entitlements || []).filter(
                              (_, j) => j !== perkIndex,
                            ),
                          })
                        }
                        className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-red-400/70"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <div className="grid grid-cols-[1fr_88px] gap-2">
                      <select
                        aria-label="Perk type"
                        name="perk-type"
                        className="co-input text-[13px]"
                        value={perk.kind}
                        onChange={(e) => setPerk(index, perkIndex, { kind: e.target.value })}
                      >
                        {Object.entries(PERK_KIND_LABEL).map(([kind, text]) => (
                          <option key={kind} value={kind}>
                            {text}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Perk quantity"
                        name="perk-quantity"
                        className="co-input text-center text-[13px]"
                        type="number"
                        min="1"
                        max="100"
                        value={perk.quantity}
                        onChange={(e) =>
                          setPerk(index, perkIndex, {
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                      />
                    </div>
                    <input
                      aria-label="Perk description"
                      name="perk-description"
                      className="co-input text-[13px]"
                      value={perk.description || ""}
                      placeholder="Details (optional): time, where to go, what's included"
                      onChange={(e) => setPerk(index, perkIndex, { description: e.target.value })}
                    />
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => toggleTier(tier.id)}
                className="flex w-full items-center justify-between rounded-xl px-1 py-1.5 text-[12px] font-semibold text-white/55"
              >
                More options (type, visibility, limits, release window)
                {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {expanded && (
                <div className="space-y-3.5 border-t border-white/[0.07] pt-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Type">
                      <select
                        name="ticket-type"
                        className="co-input text-[13px]"
                        value={tier.kind || "admission"}
                        onChange={(e) =>
                          setTier(index, {
                            kind: e.target.value,
                            ...(e.target.value === "rsvp" ? { price: 0 } : {}),
                          })
                        }
                      >
                        {Object.entries(TIER_KIND_LABEL).map(([kind, text]) => (
                          <option key={kind} value={kind}>
                            {text}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Who can buy it">
                      <select
                        name="ticket-visibility"
                        className="co-input text-[13px]"
                        value={tier.visibility || "public"}
                        onChange={(e) => setTier(index, { visibility: e.target.value })}
                      >
                        <option value="public">Everyone (public)</option>
                        <option value="code">With an access code</option>
                        <option value="staff">Staff only</option>
                        <option value="hidden">Hidden</option>
                      </select>
                    </Field>
                    <Field label="Zone (optional)">
                      <input
                        name="ticket-zone"
                        className="co-input text-[13px]"
                        placeholder="GA, Floor, VIP…"
                        value={tier.zone || ""}
                        onChange={(e) => setTier(index, { zone: e.target.value })}
                      />
                    </Field>
                    <Field label="Most one buyer can get">
                      <input
                        name="ticket-limit"
                        className="co-input text-[13px]"
                        type="number"
                        min="1"
                        max="100"
                        value={tier.purchaseLimit ?? 8}
                        onChange={(e) => setTier(index, { purchaseLimit: Number(e.target.value) })}
                      />
                    </Field>
                    <Field label="People each ticket admits">
                      <input
                        name="ticket-admits"
                        className="co-input text-[13px]"
                        type="number"
                        min="1"
                        max="100"
                        value={tier.admissionCount ?? 1}
                        onChange={(e) => setTier(index, { admissionCount: Number(e.target.value) })}
                      />
                    </Field>
                    <Field label="Inventory">
                      <select
                        name="ticket-pool"
                        className="co-input text-[13px]"
                        value={tier.inventoryPoolId || ""}
                        onChange={(e) => {
                          const poolId = e.target.value || undefined;
                          const shared = tiers.find((item) => item.inventoryPoolId === poolId);
                          setTier(index, {
                            inventoryPoolId: poolId,
                            quantity: shared?.quantity ?? tier.quantity,
                          });
                        }}
                      >
                        <option value="">Its own tickets</option>
                        {tiers
                          .filter((other) => other.inventoryPoolId && other.id !== tier.id)
                          .map((other) => (
                            <option key={other.id} value={other.inventoryPoolId}>
                              Share with {other.name || "another ticket"}
                            </option>
                          ))}
                      </select>
                    </Field>
                  </div>

                  <div>
                    <p className="mb-2 text-[12px] font-semibold text-white/50">
                      Release window (optional)
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Starts">
                        <input
                          name="release-start"
                          className="co-input text-[13px]"
                          type="datetime-local"
                          value={toLocalInput(tier.releaseStartAt)}
                          onChange={(e) =>
                            setTier(index, { releaseStartAt: fromLocalInput(e.target.value) })
                          }
                        />
                      </Field>
                      <Field label="Ends">
                        <input
                          name="release-end"
                          className="co-input text-[13px]"
                          type="datetime-local"
                          value={toLocalInput(tier.releaseEndAt)}
                          onChange={(e) =>
                            setTier(index, { releaseEndAt: fromLocalInput(e.target.value) })
                          }
                        />
                      </Field>
                      <Field label="Release name">
                        <input
                          name="release-name"
                          className="co-input text-[13px]"
                          value={tier.releaseName || tier.name}
                          onChange={(e) => setTier(index, { releaseName: e.target.value })}
                        />
                      </Field>
                      <Field label="Release cap">
                        <input
                          name="release-cap"
                          className="co-input text-[13px]"
                          type="number"
                          min="0"
                          placeholder="No limit"
                          value={tier.releaseLimit ?? ""}
                          onChange={(e) =>
                            setTier(index, {
                              releaseLimit:
                                e.target.value === "" ? undefined : Number(e.target.value),
                            })
                          }
                        />
                      </Field>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 py-1">
                    <input
                      type="checkbox"
                      name="ticket-accessible"
                      checked={tier.accessibility || false}
                      onChange={(e) => setTier(index, { accessibility: e.target.checked })}
                      className="size-4 rounded"
                    />
                    <span className="text-[13px] text-white/65">Accessible tickets</span>
                  </label>

                  {(tier.kind === "table" || tier.kind === "deposit") && (
                    <div className="space-y-2 rounded-xl bg-white/[0.03] p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-[12px] font-bold text-white/50">
                          Tables / reserved units
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setTier(index, {
                              reservedUnits: [
                                ...(tier.reservedUnits || []),
                                {
                                  label: `Table ${(tier.reservedUnits || []).length + 1}`,
                                  partySize: tier.admissionCount || 1,
                                  status: "available",
                                },
                              ],
                            })
                          }
                          className="text-[12px] font-semibold text-[#F5A524]"
                        >
                          + Add table
                        </button>
                      </div>
                      {(tier.reservedUnits || []).map((unit, unitIndex) => {
                        const locked = unit.status === "held" || unit.status === "sold";
                        const setUnit = (patch) =>
                          setTier(index, {
                            reservedUnits: (tier.reservedUnits || []).map((entry, j) =>
                              j === unitIndex ? { ...entry, ...patch } : entry,
                            ),
                          });
                        return (
                          <div
                            key={`${unit.label}-${unitIndex}`}
                            className="flex items-center gap-2"
                          >
                            <input
                              aria-label="Table name"
                              name="unit-label"
                              disabled={locked}
                              className="co-input flex-1 text-[12px] disabled:opacity-50"
                              value={unit.label}
                              onChange={(e) => setUnit({ label: e.target.value })}
                            />
                            <input
                              aria-label="Party size"
                              name="unit-party"
                              disabled={locked}
                              className="co-input w-20 text-[12px] disabled:opacity-50"
                              type="number"
                              min="1"
                              max="100"
                              value={unit.partySize}
                              onChange={(e) => setUnit({ partySize: Number(e.target.value) })}
                            />
                            {locked ? (
                              <span className="w-12 shrink-0 text-center text-[11px] text-white/40">
                                {unit.status}
                              </span>
                            ) : (
                              <button
                                aria-label="Remove table"
                                type="button"
                                onClick={() =>
                                  setTier(index, {
                                    reservedUnits: (tier.reservedUnits || []).filter(
                                      (_, j) => j !== unitIndex,
                                    ),
                                  })
                                }
                                className="shrink-0 text-red-400/60 hover:text-red-400"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {/* A ticket (priced) or an RSVP (always free, no fees). */}
        <div className="grid grid-cols-2 gap-2.5">
          {(["admission", "rsvp"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                const name = kind === "rsvp" ? "RSVP" : tiers.length ? "" : "General Admission";
                setTiers([
                  ...tiers,
                  {
                    id: `new-${crypto.randomUUID()}`,
                    name,
                    price: 0,
                    quantity: 0,
                    sold: 0,
                    purchaseLimit: kind === "rsvp" ? 2 : 8,
                    admissionCount: 1,
                    kind,
                    visibility: "public",
                    releaseSequence: tiers.length + 1,
                    releaseName: name,
                    description: "",
                    entitlements: [],
                  },
                ]);
              }}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-white/50 transition-colors hover:border-[#F5A524]/40 hover:text-white/80"
            >
              <Plus size={15} />
              {kind === "rsvp" ? "Add an RSVP" : "Add a ticket"}
            </button>
          ))}
        </div>
      </div>

      {/* ── Promo & access codes ── */}
      {sectionHeader("Promo & access codes")}
      <div className="space-y-3">
        {promoCodes.map((code, index) => {
          const setCode = (patch) =>
            setPromoCodes(
              promoCodes.map((item, i) => (i === index ? { ...item, ...patch } : item)),
            );
          const active = code.active !== false;
          return (
            <div
              key={code.id}
              className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#111] p-3.5"
            >
              <div className="flex items-center gap-2">
                <input
                  aria-label="Code"
                  name="promo-code"
                  className="co-input flex-1 font-mono text-[14px] font-bold uppercase tracking-wider"
                  value={code.code}
                  onChange={(e) =>
                    setCode({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })
                  }
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  aria-label={active ? "Code is on" : "Code is paused"}
                  onClick={() => setCode({ active: !active })}
                  className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${active ? "bg-[#F5A524]" : "bg-white/[0.12]"}`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${active ? "translate-x-4" : ""}`}
                  />
                </button>
                <button
                  aria-label="Remove code"
                  type="button"
                  onClick={() => setPromoCodes(promoCodes.filter((_, i) => i !== index))}
                  className="flex size-10 shrink-0 items-center justify-center text-red-400/60 hover:text-red-400"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Kind">
                  <select
                    name="promo-kind"
                    className="co-input text-[13px]"
                    value={code.codeKind || "discount"}
                    onChange={(e) => setCode({ codeKind: e.target.value })}
                  >
                    <option value="discount">Discount</option>
                    <option value="access">Access (unlocks hidden tickets)</option>
                  </select>
                </Field>
                <Field label="Discount">
                  <select
                    name="promo-discount-type"
                    disabled={code.codeKind === "access"}
                    className="co-input text-[13px] disabled:opacity-40"
                    value={code.discountType}
                    onChange={(e) => setCode({ discountType: e.target.value })}
                  >
                    <option value="percent">Percent off</option>
                    <option value="fixed">Dollars off</option>
                  </select>
                </Field>
                <Field label="Amount">
                  <input
                    name="promo-value"
                    disabled={code.codeKind === "access"}
                    className="co-input text-[13px] disabled:opacity-40"
                    type="number"
                    min="0"
                    max={code.discountType === "percent" ? 100 : undefined}
                    value={code.value}
                    onChange={(e) => setCode({ value: Number(e.target.value) })}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Valid from">
                  <input
                    name="promo-from"
                    className="co-input text-[13px]"
                    type="datetime-local"
                    value={toLocalInput(code.validFrom)}
                    onChange={(e) => setCode({ validFrom: fromLocalInput(e.target.value) })}
                  />
                </Field>
                <Field label="Valid until">
                  <input
                    name="promo-until"
                    className="co-input text-[13px]"
                    type="datetime-local"
                    value={toLocalInput(code.validUntil)}
                    onChange={(e) => setCode({ validUntil: fromLocalInput(e.target.value) })}
                  />
                </Field>
                <Field label="Max uses">
                  <input
                    name="promo-max"
                    className="co-input text-[13px]"
                    type="number"
                    min="1"
                    placeholder="Unlimited"
                    value={code.maxUsage ?? ""}
                    onChange={(e) =>
                      setCode({
                        maxUsage: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                  />
                </Field>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() =>
            setPromoCodes([
              ...promoCodes,
              {
                id: `new-${crypto.randomUUID()}`,
                code: "NEWCODE",
                codeKind: "discount",
                discountType: "percent",
                value: 10,
                usageCount: 0,
                active: true,
              },
            ])
          }
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-white/50 transition-colors hover:border-[#F5A524]/40 hover:text-white/80"
        >
          <Plus size={15} />
          Add a code
        </button>
      </div>

      {/* ── Buyer policies ── */}
      {sectionHeader("Buyer policies")}
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <p className="w-full text-[12px] text-white/45">
            Every policy is required. A preset fills them all in:
          </p>
          {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => set({ policy: PRESETS[name] })}
              className="min-h-[38px] rounded-full border border-white/[0.12] px-4 text-[12px] font-semibold text-white/70 transition-colors hover:border-[#F5A524]/40 hover:text-white"
            >
              {name} preset
            </button>
          ))}
        </div>
        {policyKeys.map((key) => (
          <Field key={key} label={POLICY_LABEL[key]}>
            <textarea
              name={`policy-${key}`}
              className="co-input min-h-[72px] resize-y text-[13px]"
              value={policy[key]}
              onChange={(e) => set({ policy: { ...policy, [key]: e.target.value } })}
            />
          </Field>
        ))}
      </div>
    </>
  );
}
