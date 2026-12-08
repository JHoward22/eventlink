import React, { useEffect, useMemo, useState } from "react";
import { BellRing, Check, Clock3, Edit3, Lock, Plus, Trash2, WandSparkles, X } from "lucide-react";
import type { AutomationRule, AutomationTrigger, Event } from "../types";
import {
  Button,
  MobileHeader,
  MobileScreen,
  Reveal,
  RevealStack,
  StickySectionHeader,
} from "./MobileShell";
import { MessageComposer } from "./MessageComposer";

type Draft = {
  id: string | null;
  recipe?: string | undefined;
  systemKey?: AutomationRule["systemKey"] | undefined;
  name: string;
  triggerKind: AutomationTrigger;
  eventId: string;
  delaySeconds: number;
  thresholdPercent: number;
  channel: AutomationRule["channel"];
  subject: string;
  template: string;
};

/** Triggers someone can build a custom automation on. System messages cover the rest. */
const TRIGGERS: { value: AutomationTrigger; label: string; description: string }[] = [
  {
    value: "order_confirmed",
    label: "Ticket purchased",
    description: "Goes to the buyer after their order",
  },
  {
    value: "before_doors",
    label: "Before doors",
    description: "Goes to ticket holders before the event starts",
  },
  {
    value: "after_event",
    label: "After the event",
    description: "Goes to ticket holders after the event ends",
  },
  {
    value: "event_published",
    label: "Event goes on sale",
    description: "Goes to everyone subscribed",
  },
  {
    value: "inventory_threshold",
    label: "Tickets running low",
    description: "Goes to everyone subscribed when an event is nearly sold out",
  },
];

const ALL_TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  order_confirmed: "Ticket purchased",
  event_published: "Event goes on sale",
  inventory_threshold: "Tickets running low",
  before_doors: "Before doors",
  event_changed: "Event details change",
  event_rescheduled: "Event rescheduled",
  event_cancelled: "Event cancelled",
  refund_updated: "Refund issued",
  after_event: "After the event",
};

const TIMINGS: Record<"before" | "after" | "later", { label: string; seconds: number }[]> = {
  before: [
    { label: "2 hours before", seconds: -7200 },
    { label: "4 hours before", seconds: -14400 },
    { label: "24 hours before", seconds: -86400 },
    { label: "3 days before", seconds: -259200 },
  ],
  after: [
    { label: "2 hours after", seconds: 7200 },
    { label: "12 hours after", seconds: 43200 },
    { label: "24 hours after", seconds: 86400 },
    { label: "3 days after", seconds: 259200 },
  ],
  later: [
    { label: "Immediately", seconds: 0 },
    { label: "15 minutes later", seconds: 900 },
    { label: "1 hour later", seconds: 3600 },
    { label: "24 hours later", seconds: 86400 },
  ],
};

const timingGroup = (trigger: AutomationTrigger) =>
  trigger === "before_doors" ? "before" : trigger === "after_event" ? "after" : "later";

export const timingLabel = (trigger: AutomationTrigger, seconds: number) => {
  const match = TIMINGS[timingGroup(trigger)].find((t) => t.seconds === seconds);
  if (match) return match.label;
  if (seconds === 0) return "Immediately";
  const hours = Math.abs(Math.round(seconds / 3600));
  return `${hours}h ${seconds < 0 ? "before" : "after"}`;
};

/** Ready-made automations. Turning one on creates its rule; it is matched back by conditions.recipe. */
export const RECIPES: {
  key: string;
  title: string;
  description: string;
  draft: Omit<Draft, "id" | "eventId" | "thresholdPercent">;
}[] = [
  {
    key: "day_before",
    title: "Day-before reminder",
    description: "Ticket holders get the venue, doors time and their tickets the day before.",
    draft: {
      name: "Day-before reminder",
      triggerKind: "before_doors",
      delaySeconds: -86400,
      channel: "sms",
      subject: "Tomorrow: {{event_name}}",
      template:
        "Hi {{first_name}}, {{event_name}} is tomorrow at {{venue}}. Doors {{event_time}}. Your tickets: {{ticket_link}}",
    },
  },
  {
    key: "doors_soon",
    title: "Doors in 2 hours",
    description: "A short nudge on show day so people arrive with tickets ready.",
    draft: {
      name: "Doors in 2 hours",
      triggerKind: "before_doors",
      delaySeconds: -7200,
      channel: "sms",
      subject: "Doors soon: {{event_name}}",
      template:
        "{{first_name}}, doors for {{event_name}} open at {{event_time}}. Have your QR pass ready: {{ticket_link}}",
    },
  },
  {
    key: "purchase_thanks",
    title: "Purchase thank-you",
    description: "A personal thank-you shortly after someone buys (tickets are already emailed).",
    draft: {
      name: "Purchase thank-you",
      triggerKind: "order_confirmed",
      delaySeconds: 900,
      channel: "email",
      subject: "You're going to {{event_name}}",
      template:
        "Thanks {{first_name}}! You're set for {{event_name}} on {{event_date}} at {{venue}}. Your tickets are always here: {{ticket_link}}",
    },
  },
  {
    key: "new_show",
    title: "New show announcement",
    description: "Everyone subscribed hears the moment an event goes on sale.",
    draft: {
      name: "New show announcement",
      triggerKind: "event_published",
      delaySeconds: 0,
      channel: "both",
      subject: "{{event_name}} tickets are live",
      template:
        "{{first_name}}, tickets for {{event_name}} at {{venue}} on {{event_date}} just dropped: {{event_link}}",
    },
  },
  {
    key: "low_tickets",
    title: "Last tickets alert",
    description: "Subscribers get a heads-up when an event is about 90% sold.",
    draft: {
      name: "Last tickets alert",
      triggerKind: "inventory_threshold",
      delaySeconds: 0,
      channel: "sms",
      subject: "Almost gone: {{event_name}}",
      template: "{{first_name}}, {{event_name}} is almost sold out. Grab yours: {{event_link}}",
    },
  },
  {
    key: "post_event",
    title: "Post-event thank-you",
    description: "Thank the crowd the morning after and point them at the next show.",
    draft: {
      name: "Post-event thank-you",
      triggerKind: "after_event",
      delaySeconds: 43200,
      channel: "email",
      subject: "Thanks for coming to {{event_name}}",
      template:
        "Thanks for pulling up to {{event_name}}, {{first_name}}. Watch for the next drop: {{event_link}}",
    },
  },
];

const recipeOf = (rule: AutomationRule) =>
  typeof rule.conditions?.["recipe"] === "string"
    ? (rule.conditions["recipe"] as string)
    : undefined;

/** Finds the rule behind each recipe: tagged rules first, then a matching older rule. */
function matchRecipes(rules: AutomationRule[]) {
  const byRecipe = new Map<string, AutomationRule>();
  const used = new Set<string>();
  rules.forEach((rule) => {
    const key = recipeOf(rule);
    if (key && !byRecipe.has(key)) {
      byRecipe.set(key, rule);
      used.add(rule.id);
    }
  });
  RECIPES.forEach((recipe) => {
    if (byRecipe.has(recipe.key)) return;
    const legacy = rules.find(
      (rule) =>
        !used.has(rule.id) &&
        !rule.systemKey &&
        !recipeOf(rule) &&
        !rule.eventId &&
        rule.triggerKind === recipe.draft.triggerKind &&
        rule.delaySeconds === recipe.draft.delaySeconds,
    );
    if (legacy) {
      byRecipe.set(recipe.key, legacy);
      used.add(legacy.id);
    }
  });
  return { byRecipe, used };
}

function Toggle({
  on,
  label,
  disabled,
  onClick,
}: {
  on: boolean;
  label: string;
  disabled?: boolean | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-50 ${on ? "bg-emerald-400" : "bg-[#2B3040]"}`}
    >
      <span
        className={`block size-5 rounded-full bg-white transition-transform ${on ? "translate-x-5" : "translate-x-0"}`}
      />
    </button>
  );
}

export function AutomationSettingsView({
  automations,
  events,
  onToggleAutomation,
  onUpdateAutomation,
  onCreateAutomation,
  onDeleteAutomation,
  onBack,
  bottomNav,
  embedded = false,
  lockedEventId,
}: {
  /** An event's Marketing tab: only this event's rules, and new ones are for this event. */
  lockedEventId?: string;
  automations: AutomationRule[];
  events: Event[];
  onToggleAutomation: (id: string) => Promise<void> | void;
  onUpdateAutomation: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation: (id: string) => Promise<void>;
  onBack?: () => void;
  bottomNav?: React.ReactNode;
  /** Inside Campaigns: no screen chrome of its own. */
  embedded?: boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const { byRecipe, used } = useMemo(() => matchRecipes(automations), [automations]);
  const draftKey = draft ? `${draft.id}:${draft.recipe}` : "";
  useEffect(() => {
    if (!draftKey) return;
    requestAnimationFrame(() =>
      document
        .getElementById("automation-builder")
        ?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
    );
  }, [draftKey]);
  const systemRules = automations.filter((rule) => rule.systemKey);
  const customRules = automations.filter((rule) => !rule.systemKey && !used.has(rule.id));
  const sampleEvent =
    events.find((e) => e.id === draft?.eventId) ||
    events.find((e) => e.status === "Live") ||
    events[0];

  const run = async (key: string, action: () => Promise<unknown> | unknown, done?: string) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (done) setNotice(done);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const payloadOf = (d: Draft, enabled: boolean): Omit<AutomationRule, "id" | "sentCount"> => ({
    name: d.name.trim(),
    trigger: ALL_TRIGGER_LABELS[d.triggerKind],
    triggerKind: d.triggerKind,
    delaySeconds: d.delaySeconds,
    delayLabel: timingLabel(d.triggerKind, d.delaySeconds),
    channel: d.channel,
    enabled,
    subject: d.channel === "sms" ? "" : d.subject.trim(),
    template: d.template.trim(),
    conditions: {
      ...(d.recipe ? { recipe: d.recipe } : {}),
      ...(d.triggerKind === "inventory_threshold" ? { thresholdPercent: d.thresholdPercent } : {}),
    },
    ...(d.eventId ? { eventId: d.eventId } : {}),
  });

  const toggleRecipe = (recipe: (typeof RECIPES)[number]) => {
    const rule = byRecipe.get(recipe.key);
    if (rule) {
      void run(
        rule.id,
        () => onToggleAutomation(rule.id),
        rule.enabled ? `${recipe.title} paused.` : `${recipe.title} is on.`,
      );
      return;
    }
    void run(
      recipe.key,
      () =>
        onCreateAutomation(
          payloadOf(
            { ...recipe.draft, id: null, recipe: recipe.key, eventId: lockedEventId || "", thresholdPercent: 10 },
            true,
          ),
        ),
      `${recipe.title} is on.`,
    );
  };

  const editRule = (rule: AutomationRule) =>
    setDraft({
      id: rule.id,
      recipe: recipeOf(rule),
      systemKey: rule.systemKey,
      name: rule.name,
      triggerKind: rule.triggerKind,
      eventId: rule.eventId || "",
      delaySeconds: rule.delaySeconds,
      thresholdPercent: Number(rule.conditions?.["thresholdPercent"] ?? 10),
      channel: rule.channel,
      subject: rule.subject || "",
      template: rule.template,
    });

  const editRecipe = (recipe: (typeof RECIPES)[number]) => {
    const rule = byRecipe.get(recipe.key);
    if (rule) editRule(rule);
    else
      setDraft({
        ...recipe.draft,
        id: null,
        recipe: recipe.key,
        eventId: lockedEventId || "",
        thresholdPercent: 10,
      });
  };

  const saveDraft = async () => {
    if (!draft || !draft.name.trim() || !draft.template.trim()) return;
    if (draft.channel !== "sms" && !draft.subject.trim()) {
      setError("Add an email subject.");
      return;
    }
    const ok = await run(
      draft.id || "new",
      () => {
        if (draft.systemKey && draft.id) {
          return onUpdateAutomation(draft.id, {
            channel: draft.channel,
            subject: draft.channel === "sms" ? "" : draft.subject.trim(),
            template: draft.template.trim(),
          });
        }
        if (draft.id) {
          const current = automations.find((r) => r.id === draft.id);
          return onUpdateAutomation(draft.id, payloadOf(draft, current?.enabled ?? true));
        }
        return onCreateAutomation(payloadOf(draft, true));
      },
      draft.id ? "Saved." : "Automation created and turned on.",
    );
    if (ok) setDraft(null);
  };

  const timingOptions = draft ? TIMINGS[timingGroup(draft.triggerKind)] : [];

  const body = (
    <RevealStack className="mx-auto max-w-[760px] space-y-6">
      {!embedded && (
        <div className="rounded-2xl border border-[#F5A524]/20 bg-[#F5A524]/[0.06] p-4">
          <div className="flex gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#F5A524]/12 text-[#F5A524]">
              <WandSparkles size={19} />
            </div>
            <p className="text-[12px] leading-relaxed text-white/55">
              Automations send themselves to one person at a time when something happens. Turn on
              the ones you want; each person gets their own name and event details.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-[12px] text-emerald-300"
          role="status"
        >
          <Check size={15} /> {notice}
        </div>
      )}
      {error && !draft && (
        <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
          {error}
        </p>
      )}

      {draft && (
        <section
          id="automation-builder"
          className="rounded-2xl border border-[#F5A524]/25 bg-[#111] p-4 sm:p-5"
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="text-[15px] font-bold text-white">
                {draft.systemKey
                  ? `Edit “${draft.name}”`
                  : draft.id
                    ? "Edit automation"
                    : draft.recipe
                      ? draft.name
                      : "New automation"}
              </p>
              <p className="mt-0.5 text-[11px] text-white/40">
                {draft.systemKey
                  ? "This message always sends. You can change its wording and channel."
                  : TRIGGERS.find((t) => t.value === draft.triggerKind)?.description}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
              className="text-white/45 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>

          {error && (
            <p className="mb-3 rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
              {error}
            </p>
          )}

          <div className="space-y-3">
            {!draft.systemKey && (
              <>
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold text-white/50">Name</span>
                  <input
                    className="co-input"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="Example: Parking reminder"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-semibold text-white/50">When</span>
                    <select
                      className="co-input"
                      value={draft.triggerKind}
                      onChange={(e) => {
                        const triggerKind = e.target.value as AutomationTrigger;
                        setDraft({
                          ...draft,
                          triggerKind,
                          delaySeconds: TIMINGS[timingGroup(triggerKind)][0]!.seconds,
                        });
                      }}
                    >
                      {TRIGGERS.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {draft.triggerKind === "inventory_threshold" ? (
                    <label className="block space-y-1.5">
                      <span className="text-[11px] font-semibold text-white/50">
                        Send when tickets left are
                      </span>
                      <select
                        className="co-input"
                        value={draft.thresholdPercent}
                        onChange={(e) =>
                          setDraft({ ...draft, thresholdPercent: Number(e.target.value) })
                        }
                      >
                        {[5, 10, 15, 25].map((p) => (
                          <option key={p} value={p}>
                            {p}% or fewer
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <label className="block space-y-1.5">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white/50">
                        <Clock3 size={12} /> Timing
                      </span>
                      <select
                        className="co-input"
                        value={draft.delaySeconds}
                        onChange={(e) =>
                          setDraft({ ...draft, delaySeconds: Number(e.target.value) })
                        }
                      >
                        {!timingOptions.some((t) => t.seconds === draft.delaySeconds) && (
                          <option value={draft.delaySeconds}>
                            {timingLabel(draft.triggerKind, draft.delaySeconds)}
                          </option>
                        )}
                        {timingOptions.map((t) => (
                          <option key={t.seconds} value={t.seconds}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {!lockedEventId && (
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold text-white/50">Events</span>
                  <select
                    className="co-input"
                    value={draft.eventId}
                    onChange={(e) => setDraft({ ...draft, eventId: e.target.value })}
                  >
                    <option value="">All events</option>
                    {events
                      .filter((e) => !e.isTemplate)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          Only {e.name}
                        </option>
                      ))}
                  </select>
                </label>
                )}
              </>
            )}

            <MessageComposer
              channel={draft.channel}
              onChannel={(channel) => setDraft({ ...draft, channel })}
              subject={draft.subject}
              onSubject={(subject) => setDraft({ ...draft, subject })}
              message={draft.template}
              onMessage={(template) => setDraft({ ...draft, template })}
              sampleEvent={sampleEvent}
              includeRefundField={draft.triggerKind === "refund_updated"}
            />

            <Button
              variant="gold"
              className="w-full"
              disabled={!draft.name.trim() || !draft.template.trim() || busy !== null}
              onClick={() => void saveDraft()}
            >
              {busy ? "Saving…" : draft.id ? "Save changes" : "Create and turn on"}
            </Button>
          </div>
        </section>
      )}

      <section className="space-y-3">
        <StickySectionHeader label="Recommended" />
        <div>
          <p className="text-[12px] text-white/40">
            Switch on what you want. Edit the wording any time.
          </p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {RECIPES.map((recipe, index) => {
            const rule = byRecipe.get(recipe.key);
            const on = Boolean(rule?.enabled);
            return (
              <Reveal
                key={recipe.key}
                index={index}
                className="flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[14px] font-bold text-white">{recipe.title}</p>
                    <p className="mt-1 text-[12px] leading-relaxed text-white/40">
                      {recipe.description}
                    </p>
                  </div>
                  <Toggle
                    on={on}
                    label={`${on ? "Turn off" : "Turn on"} ${recipe.title}`}
                    disabled={busy === recipe.key || (rule && busy === rule.id)}
                    onClick={() => toggleRecipe(recipe)}
                  />
                </div>
                <div className="flex items-center justify-between border-t border-white/[0.05] pt-2.5 text-[11px]">
                  <span className="text-white/30">
                    {timingLabel(
                      recipe.draft.triggerKind,
                      rule?.delaySeconds ?? recipe.draft.delaySeconds,
                    )}{" "}
                    · {(rule?.channel ?? recipe.draft.channel).toUpperCase()}
                    {rule?.sentCount ? ` · ${rule.sentCount.toLocaleString()} sent` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => editRecipe(recipe)}
                    className="flex items-center gap-1 font-semibold text-[#F5A524]"
                  >
                    <Edit3 size={12} /> Edit message
                  </button>
                </div>
              </Reveal>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <StickySectionHeader label="Always sent" />
        <div>
          <p className="text-[12px] text-white/40">
            Buyers always get these, so they can't be switched off. You can reword them.
          </p>
        </div>
        <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
          <div className="flex items-center gap-3 px-4 py-3">
            <Lock size={14} className="shrink-0 text-white/30" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-white">Order confirmation & tickets</p>
              <p className="text-[11px] text-white/35">
                Right after purchase · Email with QR passes
              </p>
            </div>
          </div>
          {systemRules.map((rule) => (
            <div key={rule.id} className="flex items-center gap-3 px-4 py-3">
              <Lock size={14} className="shrink-0 text-white/30" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-white">{rule.name}</p>
                <p className="text-[11px] text-white/35">
                  {ALL_TRIGGER_LABELS[rule.triggerKind]} · {rule.channel.toUpperCase()}
                  {rule.sentCount ? ` · ${rule.sentCount.toLocaleString()} sent` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => editRule(rule)}
                className="flex items-center gap-1 text-[11px] font-semibold text-[#F5A524]"
              >
                <Edit3 size={12} /> Edit
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <StickySectionHeader label="Custom" />
        <p className="text-[12px] text-white/40">
          Your own rules for anything the list above doesn't cover.
        </p>
        {customRules.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-6 text-center">
            <BellRing size={22} className="mx-auto text-white/25" />
            <p className="mt-2 text-[12px] text-white/40">No custom automations yet.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {customRules.map((rule) => {
              const eventName = events.find((e) => e.id === rule.eventId)?.name;
              return (
                <div key={rule.id} className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                  <div className="flex items-start gap-3">
                    <Toggle
                      on={rule.enabled}
                      label={`${rule.enabled ? "Pause" : "Turn on"} ${rule.name}`}
                      disabled={busy === rule.id}
                      onClick={() => void run(rule.id, () => onToggleAutomation(rule.id))}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-bold text-white">{rule.name}</p>
                      <p className="mt-1 text-[11px] text-white/40">
                        {ALL_TRIGGER_LABELS[rule.triggerKind]} ·{" "}
                        {timingLabel(rule.triggerKind, rule.delaySeconds)} ·{" "}
                        {rule.channel.toUpperCase()}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-white/25">
                        {eventName ? `Only ${eventName}` : "All events"}
                        {rule.sentCount ? ` · ${rule.sentCount.toLocaleString()} sent` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-2 border-t border-white/[0.05] pt-3">
                    <button
                      type="button"
                      onClick={() => editRule(rule)}
                      className="flex min-h-8 items-center gap-1.5 px-2 text-[11px] font-semibold text-[#F5A524]"
                    >
                      <Edit3 size={12} /> Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy === rule.id}
                      onClick={() => {
                        if (!window.confirm(`Remove “${rule.name}”?`)) return;
                        void run(rule.id, () => onDeleteAutomation(rule.id), "Automation removed.");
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
        <Button
          variant="outline"
          className="w-full"
          onClick={() =>
            setDraft({
              id: null,
              name: "",
              triggerKind: "before_doors",
              eventId: lockedEventId || "",
              delaySeconds: -7200,
              thresholdPercent: 10,
              channel: "sms",
              subject: "",
              template: "",
            })
          }
        >
          <Plus size={16} /> Create custom automation
        </Button>
      </section>
    </RevealStack>
  );

  if (embedded) return body;
  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Automations"
          subtitle={`${automations.filter((rule) => rule.enabled && !rule.systemKey).length} on`}
          onBack={onBack}
        />
      }
      bottomBar={bottomNav}
    >
      {body}
    </MobileScreen>
  );
}
