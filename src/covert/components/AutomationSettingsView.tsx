import React, { useMemo, useState } from "react";
import {
  BellRing,
  Check,
  ChevronRight,
  Clock3,
  Edit3,
  Mail,
  MessageSquareText,
  Plus,
  Trash2,
  WandSparkles,
} from "lucide-react";
import type { AutomationRule, AutomationTrigger, Event } from "../types";
import { Button, MobileHeader, MobileScreen } from "./MobileShell";

type AutomationDraft = {
  name: string;
  triggerKind: AutomationTrigger;
  eventId: string;
  timing: string;
  channel: AutomationRule["channel"];
  subject: string;
  template: string;
};

const TRIGGERS: Array<{
  value: AutomationTrigger;
  label: string;
  description: string;
}> = [
  { value: "order_confirmed", label: "Ticket purchased", description: "After a completed order" },
  { value: "event_published", label: "Event published", description: "When an event goes live" },
  {
    value: "inventory_threshold",
    label: "Tickets running low",
    description: "When inventory reaches its configured threshold",
  },
  {
    value: "before_doors",
    label: "Before doors",
    description: "A reminder before the event starts",
  },
  {
    value: "event_changed",
    label: "Event details changed",
    description: "When important event information changes",
  },
  {
    value: "event_rescheduled",
    label: "Event rescheduled",
    description: "When the date or time changes",
  },
  { value: "event_cancelled", label: "Event cancelled", description: "When an event is cancelled" },
  {
    value: "refund_updated",
    label: "Refund status changed",
    description: "When a refund is requested or completed",
  },
  { value: "after_event", label: "After the event", description: "Follow up after the event ends" },
];

const TIMINGS = [
  { value: "instant", label: "Immediately", seconds: 0 },
  { value: "15m", label: "15 minutes later", seconds: 900 },
  { value: "1h", label: "1 hour later", seconds: 3600 },
  { value: "2h-before", label: "2 hours before doors", seconds: -7200 },
  { value: "24h-before", label: "24 hours before doors", seconds: -86400 },
  { value: "12h-after", label: "12 hours later", seconds: 43200 },
  { value: "24h-after", label: "24 hours later", seconds: 86400 },
];

const RECIPES: Array<{
  title: string;
  description: string;
  draft: AutomationDraft;
}> = [
  {
    title: "Purchase follow-up",
    description: "Reassure the buyer and point them to their pass.",
    draft: {
      name: "Purchase follow-up",
      triggerKind: "order_confirmed",
      eventId: "",
      timing: "instant",
      channel: "both",
      subject: "Your tickets for {{event_name}}",
      template:
        "Hi {{first_name}}, your order for {{event_name}} is confirmed. View your pass: {{ticket_link}}",
    },
  },
  {
    title: "24-hour reminder",
    description: "Send venue and arrival details the day before doors.",
    draft: {
      name: "24-hour doors reminder",
      triggerKind: "before_doors",
      eventId: "",
      timing: "24h-before",
      channel: "both",
      subject: "Tomorrow: {{event_name}}",
      template:
        "Hi {{first_name}}, {{event_name}} is tomorrow at {{venue}}. Doors open at {{event_time}}. Keep your pass handy: {{ticket_link}}",
    },
  },
  {
    title: "Event update",
    description: "Notify ticket holders when important details change.",
    draft: {
      name: "Important event update",
      triggerKind: "event_changed",
      eventId: "",
      timing: "instant",
      channel: "both",
      subject: "Update for {{event_name}}",
      template:
        "Hi {{first_name}}, important details for {{event_name}} have changed. Review the latest information here: {{ticket_link}}",
    },
  },
  {
    title: "Refund update",
    description: "Keep buyers informed as their refund status changes.",
    draft: {
      name: "Refund status update",
      triggerKind: "refund_updated",
      eventId: "",
      timing: "instant",
      channel: "email",
      subject: "Refund update for {{event_name}}",
      template:
        "Hi {{first_name}}, there is an update to your refund for {{event_name}}. Sign in to review the latest status.",
    },
  },
];

const emptyDraft = (): AutomationDraft => ({
  name: "",
  triggerKind: "order_confirmed",
  eventId: "",
  timing: "instant",
  channel: "email",
  subject: "",
  template: "",
});

const timingFromSeconds = (seconds: number) =>
  TIMINGS.find((timing) => timing.seconds === seconds)?.value || "instant";

const triggerLabel = (trigger: AutomationTrigger) =>
  TRIGGERS.find((item) => item.value === trigger)?.label || trigger;

export function AutomationSettingsView({
  automations,
  events,
  onToggleAutomation,
  onUpdateAutomation,
  onCreateAutomation,
  onDeleteAutomation,
  onBack,
  bottomNav,
}: {
  automations: AutomationRule[];
  events: Event[];
  onToggleAutomation: (id: string) => Promise<void> | void;
  onUpdateAutomation: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation: (id: string) => Promise<void>;
  onBack: () => void;
  bottomNav: React.ReactNode;
}) {
  const [draft, setDraft] = useState<AutomationDraft>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const selectedTrigger = useMemo(
    () => TRIGGERS.find((item) => item.value === draft.triggerKind) || TRIGGERS[0]!,
    [draft.triggerKind],
  );

  const openDraft = (next: AutomationDraft, id: string | null = null) => {
    setDraft(next);
    setEditingId(id);
    setShowBuilder(true);
    setError(null);
    setSaved(false);
    requestAnimationFrame(() =>
      document
        .getElementById("automation-builder")
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  };

  const resetBuilder = () => {
    setDraft(emptyDraft());
    setEditingId(null);
    setShowBuilder(false);
    setError(null);
  };

  const saveRule = async () => {
    if (!draft.name.trim() || !draft.template.trim()) return;
    const timing = TIMINGS.find((item) => item.value === draft.timing) || TIMINGS[0]!;
    const trigger = triggerLabel(draft.triggerKind);
    const payload: Omit<AutomationRule, "id" | "sentCount"> = {
      name: draft.name.trim(),
      trigger,
      triggerKind: draft.triggerKind,
      delayLabel: timing.label,
      delaySeconds: timing.seconds,
      channel: draft.channel,
      enabled: true,
      subject: draft.channel === "sms" ? "" : draft.subject.trim(),
      template: draft.template.trim(),
      conditions: {},
      ...(draft.eventId ? { eventId: draft.eventId } : {}),
    };
    setBusyId(editingId || "new");
    setError(null);
    try {
      if (editingId) await onUpdateAutomation(editingId, payload);
      else await onCreateAutomation(payload);
      setSaved(true);
      resetBuilder();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this automation.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Automations"
          subtitle={`${automations.filter((rule) => rule.enabled).length} active rules`}
          onBack={onBack}
        />
      }
      bottomBar={bottomNav}
    >
      <div className="mx-auto max-w-[760px] space-y-5">
        <div className="rounded-2xl border border-[#F5A524]/20 bg-[#F5A524]/[0.06] p-4">
          <div className="flex gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#F5A524]/12 text-[#F5A524]">
              <WandSparkles size={19} />
            </div>
            <div>
              <p className="text-[14px] font-bold text-white">Set it once, then let it run</p>
              <p className="mt-1 text-[12px] leading-relaxed text-white/45">
                Choose a suggested workflow or build your own. Rules save now; email and SMS
                delivery starts once provider credentials and the dispatch worker are connected.
              </p>
            </div>
          </div>
        </div>

        {saved && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-[12px] text-emerald-300">
            <Check size={15} /> Automation saved and enabled.
          </div>
        )}

        <section className="space-y-3">
          <div>
            <p className="text-[13px] font-bold text-[#F5A524]">Suggested automations</p>
            <p className="mt-0.5 text-[12px] text-white/35">
              Start with a proven message and customize it before saving.
            </p>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {RECIPES.map((recipe) => (
              <button
                key={recipe.title}
                type="button"
                onClick={() => openDraft(recipe.draft)}
                className="flex min-h-[112px] items-start justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4 text-left transition-colors hover:border-[#F5A524]/35 hover:bg-white/[0.03]"
              >
                <div>
                  <p className="text-[14px] font-bold text-white">{recipe.title}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-white/40">
                    {recipe.description}
                  </p>
                </div>
                <ChevronRight size={17} className="mt-0.5 shrink-0 text-[#F5A524]" />
              </button>
            ))}
          </div>
          <Button variant="outline" className="w-full" onClick={() => openDraft(emptyDraft())}>
            <Plus size={16} /> Build a custom automation
          </Button>
        </section>

        {showBuilder && (
          <section
            id="automation-builder"
            className="scroll-mt-3 rounded-2xl border border-[#F5A524]/25 bg-[#111] p-4 sm:p-5"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-[15px] font-bold text-white">
                  {editingId ? "Edit automation" : "New automation"}
                </p>
                <p className="mt-0.5 text-[11px] text-white/35">{selectedTrigger.description}</p>
              </div>
              <button
                type="button"
                onClick={resetBuilder}
                className="text-[12px] font-semibold text-white/45 hover:text-white"
              >
                Cancel
              </button>
            </div>

            {error && (
              <p className="mb-3 rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300">{error}</p>
            )}

            <div className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-[11px] font-semibold text-white/50">Automation name</span>
                <input
                  className="co-input"
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder="Example: Day-before reminder"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold text-white/50">When this happens</span>
                  <select
                    className="co-input"
                    value={draft.triggerKind}
                    onChange={(event) =>
                      setDraft({ ...draft, triggerKind: event.target.value as AutomationTrigger })
                    }
                  >
                    {TRIGGERS.map((trigger) => (
                      <option key={trigger.value} value={trigger.value}>
                        {trigger.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold text-white/50">Event</span>
                  <select
                    className="co-input"
                    value={draft.eventId}
                    onChange={(event) => setDraft({ ...draft, eventId: event.target.value })}
                  >
                    <option value="">All events</option>
                    {events
                      .filter((event) => !event.isTemplate)
                      .map((event) => (
                        <option key={event.id} value={event.id}>
                          {event.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white/50">
                    <Clock3 size={12} /> Timing
                  </span>
                  <select
                    className="co-input"
                    value={draft.timing}
                    onChange={(event) => setDraft({ ...draft, timing: event.target.value })}
                  >
                    {TIMINGS.map((timing) => (
                      <option key={timing.value} value={timing.value}>
                        {timing.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-white/50">Send by</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["email", "sms", "both"] as const).map((channel) => (
                      <button
                        key={channel}
                        type="button"
                        onClick={() => setDraft({ ...draft, channel })}
                        className={`min-h-11 rounded-xl border text-[11px] font-bold uppercase ${draft.channel === channel ? "border-[#F5A524]/50 bg-[#F5A524]/10 text-[#F5A524]" : "border-white/[0.08] bg-[#0B0C10] text-white/40"}`}
                      >
                        {channel}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {draft.channel !== "sms" && (
                <label className="block space-y-1.5">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white/50">
                    <Mail size={12} /> Email subject
                  </span>
                  <input
                    className="co-input"
                    value={draft.subject}
                    onChange={(event) => setDraft({ ...draft, subject: event.target.value })}
                    placeholder="Your update for {{event_name}}"
                  />
                </label>
              )}

              <label className="block space-y-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white/50">
                  <MessageSquareText size={12} /> Message
                </span>
                <textarea
                  className="co-input min-h-28 resize-y"
                  value={draft.template}
                  onChange={(event) => setDraft({ ...draft, template: event.target.value })}
                  placeholder="Write what the buyer should receive…"
                />
                <span className="block text-[10px] leading-relaxed text-white/25">
                  Available fields: {"{{first_name}}"}, {"{{event_name}}"}, {"{{venue}}"},{" "}
                  {"{{event_time}}"}, {"{{ticket_link}}"}
                </span>
              </label>

              <Button
                variant="gold"
                className="w-full"
                disabled={!draft.name.trim() || !draft.template.trim() || busyId !== null}
                onClick={() => void saveRule()}
              >
                {busyId ? "Saving…" : editingId ? "Save changes" : "Create and enable"}
              </Button>
            </div>
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[13px] font-bold text-[#F5A524]">Your automations</p>
              <p className="mt-0.5 text-[12px] text-white/35">
                Pause, edit, or remove a workflow at any time.
              </p>
            </div>
            <span className="text-[11px] font-semibold text-white/30">
              {automations.length} total
            </span>
          </div>

          {automations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-8 text-center">
              <BellRing size={24} className="mx-auto text-white/25" />
              <p className="mt-3 text-[14px] font-semibold text-white">No automations yet</p>
              <p className="mt-1 text-[12px] text-white/35">
                Choose a suggestion above to create your first one.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {automations.map((rule) => {
                const eventName = events.find((event) => event.id === rule.eventId)?.name;
                return (
                  <div
                    key={rule.id}
                    className="rounded-2xl border border-white/[0.07] bg-[#111] p-4"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        aria-label={`${rule.enabled ? "Pause" : "Enable"} ${rule.name}`}
                        disabled={busyId === rule.id}
                        onClick={async () => {
                          setBusyId(rule.id);
                          setError(null);
                          try {
                            await onToggleAutomation(rule.id);
                          } catch (cause) {
                            setError(
                              cause instanceof Error
                                ? cause.message
                                : "Unable to update automation.",
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className={`mt-0.5 h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors ${rule.enabled ? "bg-emerald-400" : "bg-[#2B3040]"}`}
                      >
                        <span
                          className={`block size-5 rounded-full bg-white transition-transform ${rule.enabled ? "translate-x-5" : "translate-x-0"}`}
                        />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-[14px] font-bold text-white">{rule.name}</p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${rule.enabled ? "bg-emerald-400/10 text-emerald-300" : "bg-white/[0.06] text-white/35"}`}
                          >
                            {rule.enabled ? "Active" : "Paused"}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-white/40">
                          {triggerLabel(rule.triggerKind)} · {rule.delayLabel || "Immediately"} ·{" "}
                          {rule.channel.toUpperCase()}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-white/25">
                          {eventName || "All events"}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-white/[0.05] pt-3">
                      <button
                        type="button"
                        onClick={() =>
                          openDraft(
                            {
                              name: rule.name,
                              triggerKind: rule.triggerKind,
                              eventId: rule.eventId || "",
                              timing: timingFromSeconds(rule.delaySeconds),
                              channel: rule.channel,
                              subject: rule.subject || "",
                              template: rule.template,
                            },
                            rule.id,
                          )
                        }
                        className="flex min-h-8 items-center gap-1.5 px-2 text-[11px] font-semibold text-[#F5A524]"
                      >
                        <Edit3 size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rule.id}
                        onClick={async () => {
                          if (!window.confirm(`Remove “${rule.name}”?`)) return;
                          setBusyId(rule.id);
                          try {
                            await onDeleteAutomation(rule.id);
                          } catch (cause) {
                            setError(
                              cause instanceof Error
                                ? cause.message
                                : "Unable to remove automation.",
                            );
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="flex min-h-8 items-center gap-1.5 px-2 text-[11px] font-semibold text-red-300/75"
                      >
                        <Trash2 size={12} /> Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </MobileScreen>
  );
}
