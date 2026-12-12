// @ts-nocheck -- ported prototype code; strict types pending
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  CheckSquare,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  Mail,
  MessageSquare,
  Plus,
  Search,
  Send,
  Square,
  Tag,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  AudienceDefinition,
  AutomationRule,
  Campaign,
  Customer,
  Event,
  FanFilter,
  SmsUsage,
  TicketRecord,
} from "../types";
import {
  Button,
  Card,
  MobileHeader,
  MobileScreen,
  RevealStack,
  StickySectionHeader,
  hapticFeedback,
} from "./MobileShell";
import { AudiencePicker } from "./AudiencePicker";
import { AutomationSettingsView } from "./AutomationSettingsView";
import { TrackingLinksPanel } from "./TrackingLinksPanel";
import { MessageComposer, type MessageChannel } from "./MessageComposer";
import { audienceLabel, renderTemplate, sampleVariables } from "../messaging";
import { SmsUsageNote } from "./SmsUsageNote";
import { BuyTextsSheet } from "./BuyTextsSheet";
import { smsSegments, withOptOut } from "../../../supabase/functions/_shared/smsSegments";
import { formatSuggestion, timingSuggestions, toLocalInput } from "../campaignTiming";
import { getTicketingService } from "../services";
import { HelpButton } from "./HelpButton";
import { formatDateTime, formatEventDate } from "../dates";

const BLAST_RECIPES: {
  id: string;
  label: string;
  channel: MessageChannel;
  subject: string;
  body: string;
  audience: "event" | "all";
}[] = [
  {
    id: "doors",
    label: "Doors tonight",
    channel: "sms",
    audience: "event",
    subject: "Tonight: {{event_name}}",
    body: "Hey {{first_name}}, doors open tonight for {{event_name}} at {{venue}} ({{event_time}}). Have your QR pass ready: {{ticket_link}}",
  },
  {
    id: "last-call",
    label: "Last chance",
    channel: "sms",
    audience: "all",
    subject: "Final tickets for {{event_name}}",
    body: "{{first_name}}, the last tickets for {{event_name}} at {{venue}} are going fast: {{event_link}}",
  },
  {
    id: "presale",
    label: "Presale drop",
    channel: "both",
    audience: "all",
    subject: "Early access: {{event_name}}",
    body: "Early access is live for {{event_name}} at {{venue}} on {{event_date}}. Get yours before the public sale: {{event_link}}",
  },
  {
    id: "update",
    label: "Show update",
    channel: "both",
    audience: "event",
    subject: "Update for {{event_name}}",
    body: "Hi {{first_name}}, a quick update about {{event_name}}: ",
  },
  {
    id: "thanks",
    label: "Thank you",
    channel: "email",
    audience: "event",
    subject: "Thanks for coming to {{event_name}}",
    body: "Thanks for pulling up to {{event_name}}, {{first_name}}. Watch for the next drop: {{event_link}}",
  },
];

const inAnHour = () => {
  const d = new Date(Date.now() + 3600000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
};

const CAMPAIGN_STATUS: Record<Campaign["status"], { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "bg-white/[0.06] text-white/50" },
  scheduled: { label: "Scheduled", tone: "bg-[#F5A524]/12 text-[#F5A524]" },
  queued: { label: "Queued", tone: "bg-sky-400/10 text-sky-300" },
  sending: { label: "Sending", tone: "bg-sky-400/10 text-sky-300" },
  sent: { label: "Sent", tone: "bg-emerald-400/10 text-emerald-300" },
  cancelled: { label: "Cancelled", tone: "bg-white/[0.06] text-white/40" },
  failed: { label: "Failed", tone: "bg-red-500/10 text-red-300" },
};

const formatWhen = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDateTime(date);
};

/**
 * Campaigns: Blasts (send once, now or later, to an audience you pick) and Automations
 * (rules that send on their own when something happens). Both use the same composer.
 */
export function AlertsHubView({
  customers,
  events,
  campaigns,
  onSendCampaign,
  onDispatchCampaign,
  onDeleteCampaign,
  automations,
  onToggleAutomation,
  onUpdateAutomation,
  onCreateAutomation,
  onDeleteAutomation,
  onBack,
  showToast,
  bottomNav,
  onOpenIntegrations,
  lockedEventId,
  embedded = false,
  presetAudience,
}: {
  /**
   * Orders › Message buyers (fanIds) or Fans › Message this segment (filter): start a new message to
   * those people. The key changes each time.
   */
  presetAudience?: { fanIds?: string[]; filter?: FanFilter; label: string; key: number } | null;
  /** Managers: open Settings › Integrations when nothing can send. */
  onOpenIntegrations?: () => void;
  /** An event's Marketing tab: everything here is about this one event. */
  lockedEventId?: string;
  /** Inside another screen (the event page): no screen chrome or sticky bar of its own. */
  embedded?: boolean;
  customers: Customer[];
  events: Event[];
  tickets?: TicketRecord[];
  campaigns: Campaign[];
  onSendCampaign: (c: Campaign) => Promise<void> | void;
  onDispatchCampaign?: (id: string) => Promise<void>;
  onDeleteCampaign?: (id: string) => Promise<void>;
  automations: AutomationRule[];
  onToggleAutomation: (id: string) => Promise<void> | void;
  onUpdateAutomation?: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation?: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation?: (id: string) => Promise<void>;
  onBack?: () => void;
  showToast: (m: string) => void;
  bottomNav?: React.ReactNode;
}) {
  // Section headings stick just under the Blasts / Automations bar, so measure its height.
  const tabBarRef = useRef<HTMLDivElement>(null);
  const [tabBarHeight, setTabBarHeight] = useState(0);
  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setTabBarHeight(bar.offsetHeight));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  type HubTab = "new" | "upcoming" | "sent" | "automations" | "links";
  const [tab, setTab] = useState<HubTab>(() => {
    const asked =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null;
    return asked === "automations" ||
      asked === "upcoming" ||
      asked === "sent" ||
      (asked === "links" && lockedEventId)
      ? (asked as HubTab)
      : "new";
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [sentFilter, setSentFilter] = useState<"all" | "email" | "sms" | "failed">("all");
  const [sentLimit, setSentLimit] = useState(15);
  const [showName, setShowName] = useState(false);
  // Send a test to me: the address is remembered on this device.
  const [testTo, setTestTo] = useState(() => {
    try {
      return localStorage.getItem("covert-campaign-test-to") || "";
    } catch {
      return "";
    }
  });
  const [testing, setTesting] = useState(false);
  const [testNote, setTestNote] = useState<{ ok: boolean; text: string } | null>(null);
  const service = useMemo(() => getTicketingService(), []);
  // Which channels can actually send (the team's own account or the platform's default).
  const [missingChannels, setMissingChannels] = useState<string[]>([]);
  useEffect(() => {
    if (!onOpenIntegrations) return;
    let alive = true;
    service
      .getIntegrations()
      .then((status) => {
        if (!alive) return;
        const has = (channel: "email" | "sms") =>
          status.integrations.some((i) => i.channel === channel && i.status === "connected") ||
          Boolean(channel === "email" ? status.platform.email : status.platform.sms);
        setMissingChannels(
          [!has("email") ? "email" : "", !has("sms") ? "SMS" : ""].filter(Boolean),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [service, onOpenIntegrations]);
  const selectable = events.filter(
    (e) => !e.isTemplate && (!lockedEventId || e.id === lockedEventId),
  );
  const defaultEvent =
    (lockedEventId && selectable[0]) ||
    selectable.find((e) => e.status === "Live" && !e.isPast) ||
    selectable[0];
  // On an event page only that event's messages and automations show.
  const scopedCampaigns = lockedEventId
    ? campaigns.filter((c) => c.eventId === lockedEventId)
    : campaigns;
  const scopedAutomations = lockedEventId
    ? automations.filter((a) => a.eventId === lockedEventId)
    : automations;
  const allEventsAutomations = lockedEventId
    ? automations.filter((a) => !a.eventId && a.enabled).length
    : 0;

  const [recipeId, setRecipeId] = useState<string>("");
  const [eventId, setEventId] = useState(defaultEvent?.id || "");
  const [audience, setAudience] = useState<AudienceDefinition>(
    defaultEvent
      ? { kind: "event_ticket_holders", event_id: defaultEvent.id }
      : { kind: "all_subscribers" },
  );
  const [channel, setChannel] = useState<MessageChannel>("sms");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [scheduledAt, setScheduledAt] = useState(inAnHour);
  const [reachable, setReachable] = useState<number | null>(null);
  /** People this audience reaches by text, and this month's blast texts (for the estimate). */
  const [smsReach, setSmsReach] = useState<number | null>(null);
  const [smsUsage, setSmsUsage] = useState<SmsUsage | null>(null);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const event = selectable.find((e) => e.id === eventId);

  // Orders › Message buyers opens a new message to exactly those people.
  useEffect(() => {
    if (!presetAudience?.filter && !presetAudience?.fanIds?.length) return;
    setTab("new");
    setOpenId(null);
    setRecipeId("");
    setAudience(
      presetAudience.filter
        ? { kind: "segment", filter: presetAudience.filter }
        : { kind: "fan_ids", fan_ids: presetAudience.fanIds! },
    );
    setName(`Message to ${presetAudience.label}`);
    setShowName(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetAudience?.key]);
  const sampleName = customers[0]?.name.split(" ")[0] || "Jordan";

  const [buyingTexts, setBuyingTexts] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () =>
      service
        .getSmsUsage()
        .then((usage) => active && setSmsUsage(usage))
        .catch(() => active && setSmsUsage(null));
    // Back from buying texts on Stripe: add them now if the webhook hasn't yet, then say so.
    const params = new URLSearchParams(window.location.search);
    const bought = params.get("texts");
    const sessionId = params.get("session_id");
    if (bought) {
      params.delete("texts");
      params.delete("session_id");
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}`,
      );
    }
    if (bought === "success" && sessionId) {
      service
        .confirmTextPurchase(sessionId)
        .then((result) =>
          showToast(
            result.status === "paid"
              ? `${result.segments.toLocaleString()} texts added.`
              : "Payment received. Your texts appear in a minute.",
          ),
        )
        .catch((cause) =>
          showToast(cause instanceof Error ? cause.message : "Couldn't check the purchase."),
        )
        .finally(() => void load());
    } else {
      if (bought === "cancelled") showToast("No texts were bought.");
      void load();
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);
  // Segments per text, as sent: the message with a sample name filled in and the STOP line added.
  const segmentsPerText = message.trim()
    ? smsSegments(withOptOut(renderTemplate(message, sampleVariables(event, sampleName)))).segments
    : 0;
  const activeCount = scopedAutomations.filter((a) => a.enabled && !a.systemKey).length;
  const scheduled = scopedCampaigns.filter(
    (c) =>
      c.status === "scheduled" ||
      c.status === "queued" ||
      c.status === "sending" ||
      c.status === "draft",
  );
  const history = scopedCampaigns.filter((c) => !scheduled.includes(c));

  const pickEvent = (id: string) => {
    setEventId(id);
    if (audience.kind === "event_ticket_holders") setAudience({ ...audience, event_id: id });
  };

  const applyRecipe = (recipe: (typeof BLAST_RECIPES)[number]) => {
    setRecipeId(recipe.id);
    setChannel(recipe.channel);
    setSubject(recipe.subject);
    setMessage(recipe.body);
    setName(recipe.label);
    setAudience(
      (recipe.audience === "event" || lockedEventId) && eventId
        ? { kind: "event_ticket_holders", event_id: eventId }
        : { kind: "all_subscribers" },
    );
    hapticFeedback("light");
  };

  const reset = () => {
    setShowName(false);
    setRecipeId("");
    setSubject("");
    setMessage("");
    setName("");
    setWhen("now");
    setScheduledAt(inAnHour());
  };

  const scheduleIso =
    when === "later" ? new Date(scheduledAt).toISOString() : new Date().toISOString();
  const scheduleInPast = when === "later" && new Date(scheduledAt).getTime() < Date.now() - 60000;
  const needsSubject = channel !== "sms" && !subject.trim();
  const canSend =
    !sending &&
    message.trim().length > 0 &&
    !needsSubject &&
    (reachable ?? 0) > 0 &&
    !scheduleInPast;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const label = audienceLabel(audience, selectable);
    const campaign: Campaign = {
      id: `cmp-${Date.now()}`,
      name:
        name.trim() ||
        `${event && audience.kind === "event_ticket_holders" ? `${event.name} · ` : ""}${label}`,
      channel,
      segment: label,
      ...(audience.kind === "event_ticket_holders"
        ? { eventId: audience.event_id }
        : event
          ? { eventId: event.id }
          : {}),
      audienceDefinition: { ...audience, label },
      ...(channel === "sms" ? {} : { subject: subject.trim() }),
      message: message.trim(),
      recipientCount: reachable ?? 0,
      sentAt: when === "later" ? scheduleIso : new Date().toISOString(),
      deliveryRate: "Pending",
      engagementRate: when === "later" ? "Scheduled" : "Sending",
      status: when === "later" ? "scheduled" : "sent",
      scheduledFor: scheduleIso,
    };
    try {
      await onSendCampaign(campaign);
      hapticFeedback("success");
      showToast(
        when === "later"
          ? `Scheduled for ${formatWhen(scheduleIso)} · ${reachable} ${reachable === 1 ? "person" : "people"}.`
          : `Sending to ${reachable} ${reachable === 1 ? "person" : "people"}.`,
      );
      reset();
      // Show it where it now lives: Upcoming while it's scheduled or sending.
      setTab("upcoming");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't send this message.");
    } finally {
      setSending(false);
    }
  };

  const duplicate = (c: Campaign) => {
    setChannel(c.channel);
    setSubject(c.subject || "");
    setMessage(c.message);
    setName(`${c.name} (copy)`);
    const def = c.audienceDefinition as AudienceDefinition | undefined;
    if (
      def &&
      [
        "all_subscribers",
        "event_ticket_holders",
        "past_attendees",
        "repeat_buyers",
        "fan_ids",
        "segment",
      ].includes(def.kind)
    ) {
      setAudience(def);
      if (def.kind === "event_ticket_holders") setEventId(def.event_id);
    }
    setTab("new");
    setOpenId(null);
    setShowName(true);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
    showToast("Copied into a new message.");
  };

  const act = async (id: string, fn: () => Promise<void>, done: string) => {
    setBusyId(id);
    try {
      await fn();
      showToast(done);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "That didn't work. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const statusOf = (c: Campaign) => CAMPAIGN_STATUS[c.status] || CAMPAIGN_STATUS.draft;
  const channelIcon = (c: Campaign) =>
    c.channel === "email" ? (
      <Mail size={15} />
    ) : c.channel === "sms" ? (
      <MessageSquare size={15} />
    ) : (
      <Send size={15} />
    );
  const channelName = (c: Campaign) =>
    c.channel === "both" ? "SMS + Email" : c.channel === "sms" ? "SMS" : "Email";

  /** One compact line per campaign; tap to see the message and its actions. */
  const campaignRow = (c: Campaign, kind: "upcoming" | "sent") => {
    const status = statusOf(c);
    const open = openId === c.id;
    const when =
      kind === "upcoming"
        ? c.status === "draft"
          ? "Draft"
          : c.status === "scheduled"
            ? `Sends ${formatWhen(c.scheduledFor)}`
            : "Sending now…"
        : formatWhen(c.sentAt);
    const r = results(c);
    const stats =
      kind === "sent"
        ? [
            c.deliveredCount != null
              ? `${c.deliveredCount} sent`
              : c.recipientCount
                ? `${c.recipientCount} people`
                : "",
            r.openRate != null ? `${r.openRate}% opened` : "",
            r.clickRate != null ? `${r.clickRate}% clicked` : "",
            c.failedCount ? `${c.failedCount} failed` : "",
          ]
        : [
            c.recipientCount
              ? `${c.recipientCount} ${c.recipientCount === 1 ? "person" : "people"}`
              : "",
          ];
    const showPill = kind === "upcoming" || c.status !== "sent";
    return (
      <div key={c.id} className="border-b border-white/[0.05] last:border-b-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpenId(open ? null : c.id)}
          className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-white/[0.03]"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.05] text-white/70">
            {channelIcon(c)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-[#F0F1F5]">
              {c.name}
            </span>
            <span className="block truncate text-[11px] tabular-nums text-[#8C92A0]">
              {[when, ...stats].filter(Boolean).join(" · ")}
            </span>
          </span>
          {showPill && (
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${status.tone}`}
            >
              {status.label}
            </span>
          )}
          <ChevronRight
            size={15}
            className={`shrink-0 text-white/25 transition-transform ${open ? "rotate-90" : ""}`}
          />
        </button>
        {open && (
          <div className="space-y-2.5 px-4 pb-4 pl-16">
            <p className="text-[11px] text-[#8C92A0]">
              {channelName(c)} · {c.segment}
              {c.subject ? ` · “${c.subject}”` : ""}
            </p>
            {kind === "sent" && (c.deliveredCount || c.failedCount) ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Results">
                <ResultTile label="Sent" value={c.deliveredCount ?? 0} />
                {c.channel !== "email" && (c.confirmedCount ?? 0) > 0 && (
                  <ResultTile label="Texts delivered" value={c.confirmedCount ?? 0} />
                )}
                {r.openRate != null && (
                  <ResultTile label="Opened" value={c.openCount ?? 0} rate={r.openRate} />
                )}
                <ResultTile label="Clicked" value={c.clickCount ?? 0} rate={r.clickRate ?? 0} />
                <ResultTile
                  label="Failed"
                  value={c.failedCount ?? 0}
                  warn={(c.failedCount ?? 0) > 0}
                />
              </div>
            ) : null}
            {kind === "sent" && r.openRate != null && (
              <p className="text-[10px] text-[#676C7A]">
                Opens are approximate: some mail apps load images without the email being opened.
              </p>
            )}
            <p className="whitespace-pre-wrap rounded-xl bg-white/[0.03] p-3 text-[13px] leading-relaxed text-[#C8CDD8]">
              {c.message}
            </p>
            {c.lastError && <p className="text-[11px] text-[#F87171]">{c.lastError}</p>}
            <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
              {(c.status === "draft" || c.status === "scheduled") && onDispatchCampaign && (
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => void act(c.id, () => onDispatchCampaign(c.id), "Sending now.")}
                  className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-[10px] co-press bg-[#F5A524] px-3.5 text-[12px] font-bold text-black disabled:opacity-50"
                >
                  <Send size={13} /> Send now
                </button>
              )}
              {c.status === "scheduled" && onDeleteCampaign && (
                <button
                  type="button"
                  aria-label={`Cancel ${c.name}`}
                  disabled={busyId === c.id}
                  onClick={() =>
                    void act(c.id, () => onDeleteCampaign(c.id), "Scheduled message cancelled.")
                  }
                  className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-[10px] co-press border border-white/10 px-3.5 text-[12px] font-semibold text-[#F87171] disabled:opacity-50"
                >
                  <X size={13} /> Cancel
                </button>
              )}
              <button
                type="button"
                onClick={() => duplicate(c)}
                className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-[10px] co-press border border-white/10 px-3.5 text-[12px] font-semibold text-white/80"
              >
                <Copy size={13} /> Use again
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const shownSent = history.filter((c) =>
    sentFilter === "all"
      ? true
      : sentFilter === "failed"
        ? c.status === "failed" || Boolean(c.failedCount)
        : sentFilter === "sms"
          ? c.channel !== "email"
          : c.channel !== "sms",
  );
  const pagedSent = shownSent.slice(0, sentLimit);
  const sentGroups: { label: string; items: Campaign[] }[] = [];
  for (const c of pagedSent) {
    const date = new Date(c.sentAt);
    const label = Number.isNaN(date.getTime())
      ? "Earlier"
      : date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const group = sentGroups.find((g) => g.label === label);
    if (group) group.items.push(c);
    else sentGroups.push({ label, items: [c] });
  }
  const upcomingSorted = [...scheduled].sort(
    (a, b) =>
      (a.status === "draft" ? 1 : 0) - (b.status === "draft" ? 1 : 0) ||
      String(a.scheduledFor || a.sentAt).localeCompare(String(b.scheduledFor || b.sentAt)),
  );

  // Suggested send times for the chosen template and event (event's own timezone).
  const suggestions = timingSuggestions(recipeId, event);

  // Which channel a test goes out on: the message's, or for SMS + Email whatever was typed.
  const testChannel: "email" | "sms" =
    channel === "both" ? (testTo.includes("@") ? "email" : "sms") : channel;
  const sendTest = async () => {
    setTesting(true);
    setTestNote(null);
    const vars = sampleVariables(event, sampleName);
    try {
      await service.sendTestMessage({
        channel: testChannel,
        to: testTo.trim(),
        subject: renderTemplate(subject, vars),
        message: renderTemplate(message, vars),
      });
      try {
        localStorage.setItem("covert-campaign-test-to", testTo.trim());
      } catch {
        // Storage unavailable: nothing to remember.
      }
      setTestNote({
        ok: true,
        text: `Test sent to ${testTo.trim()}. It can take a minute to arrive.`,
      });
    } catch (cause) {
      setTestNote({
        ok: false,
        text: cause instanceof Error ? cause.message : "The test didn't send.",
      });
    } finally {
      setTesting(false);
    }
  };

  // Why the send button can't be used yet, in plain words (shown under it).
  const blockedReason = !message.trim()
    ? "Write your message to continue."
    : needsSubject
      ? "Add an email subject."
      : scheduleInPast
        ? "Pick a time in the future."
        : reachable === 0
          ? "Nobody in this audience can receive it yet (see Who gets it)."
          : "";

  const tabs = [
    { id: "new", label: "New" },
    { id: "upcoming", label: `Upcoming${scheduled.length ? ` · ${scheduled.length}` : ""}` },
    { id: "sent", label: "Sent" },
    { id: "automations", label: `Automations${activeCount ? ` · ${activeCount}` : ""}` },
    // Tracking links belong to one event, so they live on its Marketing tab.
    ...(lockedEventId ? [{ id: "links", label: "Tracking links" }] : []),
  ] as { id: HubTab; label: string }[];

  const stepTitle = (n: number, title: string, hint?: string) => (
    <div className="flex items-baseline gap-2">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#F5A524]/15 text-[11px] font-bold text-[#F5A524]">
        {n}
      </span>
      <span className="text-[14px] font-bold text-[#F0F1F5]">{title}</span>
      {hint && <span className="truncate text-[11px] text-[#676C7A]">{hint}</span>}
    </div>
  );

  const content = (
    <div
      className="max-w-[760px] space-y-5"
      style={{ "--sticky-offset": `${embedded ? 0 : tabBarHeight}px` } as React.CSSProperties}
    >
      <div
        ref={tabBarRef}
        {...(embedded ? {} : { "data-mobile-header-lock": true })}
        className={embedded ? "" : "sticky top-0 z-10 -mx-4 bg-black px-4 pt-1"}
      >
        <div className="posh-tab-bar" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                hapticFeedback("light");
                setTab(t.id);
                setOpenId(null);
              }}
              className={tab === t.id ? "is-active" : ""}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "links" && lockedEventId && event ? (
        <RevealStack key="links" className="space-y-4">
          <TrackingLinksPanel event={event} />
        </RevealStack>
      ) : tab === "automations" &&
        onCreateAutomation &&
        onUpdateAutomation &&
        onDeleteAutomation ? (
        <RevealStack key="automations" className="space-y-4">
          <HelpButton title="Automations" label="How automations work">
            <p>
              Automations send themselves, one person at a time, when something happens: a purchase,
              an upcoming show, a change.
            </p>
            <p>
              <strong className="text-white">Recommended</strong> ones switch on with one tap.{" "}
              <strong className="text-white">Always sent</strong> ones (like order confirmations)
              can be reworded but not switched off. <strong className="text-white">Custom</strong>{" "}
              ones are your own rules.
            </p>
            {lockedEventId ? (
              <p>
                The ones here are for this event only.{" "}
                {allEventsAutomations
                  ? `${allEventsAutomations} more for every event also apply; they're in Campaigns › Automations.`
                  : "Ones for every event are in Campaigns › Automations."}
              </p>
            ) : null}
          </HelpButton>
          <AutomationSettingsView
            embedded
            lockedEventId={lockedEventId}
            automations={scopedAutomations}
            events={selectable}
            onToggleAutomation={onToggleAutomation}
            onUpdateAutomation={onUpdateAutomation}
            onCreateAutomation={onCreateAutomation}
            onDeleteAutomation={onDeleteAutomation}
          />
        </RevealStack>
      ) : tab === "upcoming" ? (
        <RevealStack key="upcoming" className="space-y-3">
          {upcomingSorted.length === 0 ? (
            <EmptyCampaigns
              title="Nothing scheduled"
              detail="Messages you schedule, and ones sending right now, show here."
              action="Write a message"
              onAction={() => setTab("new")}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
              {upcomingSorted.map((c) => campaignRow(c, "upcoming"))}
            </div>
          )}
        </RevealStack>
      ) : tab === "sent" ? (
        <RevealStack key="sent" className="space-y-4">
          {history.length === 0 ? (
            <EmptyCampaigns
              title="Nothing sent yet"
              detail="Every message you send shows here with how many people it reached."
              action="Write a message"
              onAction={() => setTab("new")}
            />
          ) : (
            <>
              <div
                className="posh-tab-bar posh-tab-bar-sub"
                role="group"
                aria-label="Filter sent messages"
              >
                {(
                  [
                    ["all", `All · ${history.length}`],
                    ["email", "Email"],
                    ["sms", "SMS"],
                    ["failed", "Had failures"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={sentFilter === id}
                    onClick={() => {
                      setSentFilter(id);
                      setSentLimit(15);
                    }}
                    className={sentFilter === id ? "is-active" : ""}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {shownSent.length === 0 && (
                <p className="text-center text-[12px] text-[#8C92A0]">
                  Nothing matches this filter.
                </p>
              )}
              {sentGroups.map((group) => (
                <section key={group.label} className="space-y-2">
                  <StickySectionHeader label={group.label} />
                  <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                    {group.items.map((c) => campaignRow(c, "sent"))}
                  </div>
                </section>
              ))}
              {shownSent.length > sentLimit && (
                <button
                  type="button"
                  onClick={() => setSentLimit((n) => n + 15)}
                  className="w-full py-2 text-[13px] font-semibold text-[#F5A524]"
                >
                  Show {Math.min(15, shownSent.length - sentLimit)} more
                </button>
              )}
            </>
          )}
        </RevealStack>
      ) : (
        <RevealStack key="new" className="space-y-4">
          {missingChannels.length > 0 && onOpenIntegrations && (
            <button
              type="button"
              onClick={onOpenIntegrations}
              className="w-full rounded-xl border border-[#F5A524]/25 bg-[#F5A524]/10 px-3 py-2 text-left text-[12px] text-white/80"
            >
              <span className="font-semibold text-white">
                Nothing to send {missingChannels.join(" or ")} through yet.
              </span>{" "}
              Connect {missingChannels.includes("email") ? "an email account" : ""}
              {missingChannels.length === 2 ? " and " : ""}
              {missingChannels.includes("SMS") ? "Twilio" : ""} in Settings › Integrations{" "}
              <span className="font-semibold text-[#F5A524]">Open</span>
            </button>
          )}

          <Card className="space-y-3">
            {stepTitle(1, "Start with", "a template or a blank message")}
            <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5">
              <button
                type="button"
                aria-pressed={!recipeId}
                onClick={reset}
                className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-xl border px-3 text-[12px] font-semibold ${
                  !recipeId
                    ? "border-[#F5A524]/60 bg-[#F5A524]/15 text-[#F5A524]"
                    : "border-white/[0.08] bg-[#13151B] text-[#C8CDD8]"
                }`}
              >
                Blank
              </button>
              {BLAST_RECIPES.map((recipe) => (
                <button
                  key={recipe.id}
                  type="button"
                  aria-pressed={recipeId === recipe.id}
                  onClick={() => applyRecipe(recipe)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-xl border px-3 text-[12px] font-semibold transition-colors ${
                    recipeId === recipe.id
                      ? "border-[#F5A524]/60 bg-[#F5A524]/15 text-[#F5A524]"
                      : "border-white/[0.08] bg-[#13151B] text-[#C8CDD8] hover:border-white/20"
                  }`}
                >
                  {recipe.label}
                </button>
              ))}
            </div>
            {lockedEventId && event ? (
              <p className="text-[12px] text-[#8C92A0]">
                About <span className="font-semibold text-[#F0F1F5]">{event.name}</span>: its name,
                venue, date and links fill in.
              </p>
            ) : (
              selectable.length > 0 && (
                <label className="block space-y-1">
                  <span className="block text-[11px] font-semibold text-[#8C92A0]">
                    About which event
                  </span>
                  <select
                    value={eventId}
                    onChange={(e) => pickEvent(e.target.value)}
                    className="co-input py-2.5 text-[13px]"
                  >
                    {selectable.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name} ({ev.status})
                      </option>
                    ))}
                  </select>
                </label>
              )
            )}
          </Card>

          <Card className="space-y-3">
            {stepTitle(2, "Who gets it")}
            <AudiencePicker
              value={audience}
              onChange={(next) => {
                setAudience(next);
                if (next.kind === "event_ticket_holders") setEventId(next.event_id);
              }}
              events={selectable}
              channel={channel}
              onPreview={(def, ch) =>
                service.previewAudience(def, ch).then((preview) => {
                  if (ch === channel) setSmsReach(preview.sms);
                  return preview;
                })
              }
              onReachable={setReachable}
              hideEventSelect={selectable.length > 0}
              onSuggestChannel={setChannel}
              {...(lockedEventId ? { lockedEventId } : {})}
            />
          </Card>

          <Card className="space-y-3">
            {stepTitle(3, "Message")}
            <MessageComposer
              channel={channel}
              onChannel={setChannel}
              subject={subject}
              onSubject={setSubject}
              message={message}
              onMessage={setMessage}
              sampleEvent={event}
              sampleName={sampleName}
            />
            {channel !== "email" && (
              <SmsUsageNote
                usage={smsUsage}
                segmentsPerText={segmentsPerText}
                people={smsReach}
                onBuy={() => setBuyingTexts(true)}
              />
            )}
            <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
              <span className="block text-[11px] font-semibold text-[#8C92A0]">
                Send a test to me
              </span>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <input
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  aria-label="Send a test to"
                  type={channel === "sms" ? "tel" : channel === "email" ? "email" : "text"}
                  placeholder={
                    channel === "sms"
                      ? "+15551234567"
                      : channel === "email"
                        ? "you@example.com"
                        : "Email or mobile number"
                  }
                  className="co-input py-2 text-[13px]"
                />
                <button
                  type="button"
                  disabled={testing || !testTo.trim() || !message.trim()}
                  onClick={() => void sendTest()}
                  className="flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 px-3 text-[12px] font-semibold text-white/80 disabled:opacity-40"
                >
                  <Send size={13} /> {testing ? "Sending…" : "Send test"}
                </button>
              </div>
              {testNote && (
                <p
                  className={`text-[11px] ${testNote.ok ? "text-emerald-300" : "text-[#F87171]"}`}
                  role="status"
                >
                  {testNote.text}
                </p>
              )}
              {!testNote && (
                <p className="text-[10px] text-[#676C7A]">
                  Sample names fill the merge fields; it arrives marked [Test].
                </p>
              )}
            </div>
          </Card>

          <Card className="space-y-3">
            {stepTitle(4, "When")}
            <div className="grid grid-cols-2 gap-1.5">
              {(["now", "later"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={when === mode}
                  onClick={() => setWhen(mode)}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-[12px] font-semibold ${
                    when === mode
                      ? "border-[#F5A524]/50 bg-[#232734] text-[#F5A524]"
                      : "border-white/[0.07] bg-[#0B0C10] text-[#8C92A0]"
                  }`}
                >
                  {mode === "now" ? <Send size={13} /> : <CalendarClock size={13} />}
                  {mode === "now" ? "Send now" : "Schedule"}
                </button>
              ))}
            </div>
            {suggestions.length > 0 && (
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold text-[#8C92A0]">Suggested</span>
                <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                  {suggestions.map((s) => {
                    const value = toLocalInput(s.at);
                    const on = when === "later" && scheduledAt === value;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setWhen("later");
                          setScheduledAt(value);
                          hapticFeedback("light");
                        }}
                        className={`flex shrink-0 flex-col items-start whitespace-nowrap rounded-xl border px-3 py-1.5 text-left ${
                          on
                            ? "border-[#F5A524]/50 bg-[#F5A524]/12"
                            : "border-white/[0.08] bg-[#0B0C10]"
                        }`}
                      >
                        <span
                          className={`text-[12px] font-semibold ${on ? "text-[#F5A524]" : "text-[#F0F1F5]"}`}
                        >
                          {s.label}
                        </span>
                        <span className="text-[10px] tabular-nums text-[#8C92A0]">
                          {formatSuggestion(s.at)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {when === "later" && (
              <input
                type="datetime-local"
                aria-label="Send at"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="co-input py-2 text-[13px] tabular-nums"
              />
            )}
            {showName ? (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name for your records"
                aria-label="Name for your records"
                className="co-input py-2 text-[13px]"
              />
            ) : (
              <button
                type="button"
                onClick={() => setShowName(true)}
                className="text-[12px] font-semibold text-[#8C92A0] hover:text-[#F0F1F5]"
              >
                + Name it for your records (optional)
              </button>
            )}
            <Button
              variant="gold"
              className="w-full"
              disabled={!canSend}
              onClick={() => void send()}
            >
              {when === "later" ? <CalendarClock size={16} /> : <Send size={16} />}
              {sending
                ? "Sending…"
                : reachable && reachable > 0
                  ? when === "later"
                    ? `Schedule for ${reachable} ${reachable === 1 ? "person" : "people"}`
                    : `Send to ${reachable} ${reachable === 1 ? "person" : "people"}`
                  : when === "later"
                    ? "Schedule"
                    : "Send"}
            </Button>
            {!sending && blockedReason && (
              <p className="text-center text-[11px] text-[#8C92A0]" role="status">
                {blockedReason}
              </p>
            )}
          </Card>
        </RevealStack>
      )}
      {buyingTexts && smsUsage && (
        <BuyTextsSheet
          pricePerTextCenticents={smsUsage.pricePerTextCenticents}
          onClose={() => setBuyingTexts(false)}
          onBuy={async (segments) => {
            const result = await service.buyTexts(segments);
            // Card payment on Stripe's page; the texts are added when it's paid.
            if (result.redirectUrl) {
              window.location.assign(result.redirectUrl);
              return;
            }
            setBuyingTexts(false);
            showToast(`${segments.toLocaleString()} texts added.`);
            setSmsUsage(await service.getSmsUsage());
          }}
        />
      )}
    </div>
  );

  if (embedded) return content;
  return (
    <MobileScreen
      header={<MobileHeader title="Campaigns" subtitle="Blasts and automations" onBack={onBack} />}
      bottomBar={bottomNav}
    >
      {content}
    </MobileScreen>
  );
}

/** Open and click rates for a sent campaign (null when they don't apply). */
function results(c: Campaign) {
  const sent = c.deliveredCount ?? 0;
  const emails = c.emailSentCount ?? 0;
  return {
    openRate: emails > 0 ? Math.round(((c.openCount ?? 0) / emails) * 100) : null,
    clickRate:
      sent > 0 && c.clickCount != null ? Math.round(((c.clickCount ?? 0) / sent) * 100) : null,
  };
}

function ResultTile({
  label,
  value,
  rate,
  warn,
}: {
  label: string;
  value: number;
  rate?: number;
  warn?: boolean;
}) {
  return (
    <div className="rounded-xl bg-white/[0.04] px-3 py-2">
      <p
        className={`text-[16px] font-bold tabular-nums ${warn ? "text-[#F87171]" : "text-[#F0F1F5]"}`}
      >
        {value}
        {rate != null && (
          <span className="ml-1 text-[11px] font-semibold text-[#8C92A0]">{rate}%</span>
        )}
      </p>
      <p className="text-[11px] text-[#8C92A0]">{label}</p>
    </div>
  );
}

function EmptyCampaigns({
  title,
  detail,
  action,
  onAction,
}: {
  title: string;
  detail: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-8 text-center">
      <p className="text-[14px] font-semibold text-[#F0F1F5]">{title}</p>
      <p className="mx-auto mt-1 max-w-[300px] text-[12px] text-[#8C92A0]">{detail}</p>
      <button
        type="button"
        onClick={onAction}
        className="mt-3 text-[13px] font-semibold text-[#F5A524]"
      >
        {action}
      </button>
    </div>
  );
}
