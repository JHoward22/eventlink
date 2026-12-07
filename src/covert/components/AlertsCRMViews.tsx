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
import { AutomationRule, Campaign, Customer, Event, TicketRecord } from "../types";
import { Button, Card, MobileHeader, MobileScreen, hapticFeedback } from "./MobileShell";

function deriveLifecycleStage(c: Customer): NonNullable<Customer["lifecycleStage"]> {
  if (c.lifecycleStage) return c.lifecycleStage;
  if (c.tags.includes("VIP") || c.ltv >= 500) return "VIP";
  if (c.totalTickets >= 2 || c.tags.includes("Repeat")) return "Repeat Fan";
  if (c.totalTickets > 0) return "Ticket Buyer";
  return "Lead";
}

const ALERT_RECIPES = [
  {
    id: "doors",
    label: "Show Night Doors",
    channel: "sms" as const,
    suggestedSegment: "This Show Buyers",
    subject: "Tonight: Doors & Check-In Info for {{event_name}}",
    body: "Hey {{first_name}} — doors open tonight for {{event_name}} at {{venue}}. Have your QR pass ready on your phone for fast entry.",
  },
  {
    id: "low-tix",
    label: "Low Ticket Push",
    channel: "sms" as const,
    suggestedSegment: "All Contacts",
    subject: "Final Passes Remaining — {{event_name}}",
    body: "{{first_name}}, less than 15% of floor passes remain for {{event_name}} at {{venue}}. Lock yours in now: {{ticket_link}}",
  },
  {
    id: "vip-up",
    label: "VIP Upgrade",
    channel: "both" as const,
    suggestedSegment: "VIP & Ringside",
    subject: "VIP Ringside Upgrade Available — {{event_name}}",
    body: "Hey {{first_name}}, limited Front Row VIP & Ringside passes just opened for {{event_name}}. Upgrade here: {{ticket_link}}",
  },
  {
    id: "presale",
    label: "Presale Drop",
    channel: "both" as const,
    suggestedSegment: "All Contacts",
    subject: "Covert Ops Presale Access: {{event_name}}",
    body: "Early access is live for {{event_name}} at {{venue}}. Claim your tickets before public release: {{ticket_link}}",
  },
  {
    id: "post",
    label: "Post-Show Thanks",
    channel: "email" as const,
    suggestedSegment: "This Show Buyers",
    subject: "Thank You from Covert Operations · {{event_name}}",
    body: "Appreciate you pulling up to {{event_name}}, {{first_name}}. Watch for next week’s priority ticket drop: {{ticket_link}}",
  },
];

const FRIENDLY_TOKENS = [
  { token: "{{first_name}}", label: "First Name" },
  { token: "{{event_name}}", label: "Show Name" },
  { token: "{{venue}}", label: "Venue" },
  { token: "{{ticket_link}}", label: "Ticket Link" },
];

const AUTO_TOKENS = [
  { token: "{{first_name}}", label: "First Name" },
  { token: "{{event_name}}", label: "Show Name" },
  { token: "{{venue}}", label: "Venue" },
  { token: "{{event_time}}", label: "Doors Time" },
  { token: "{{ticket_code}}", label: "Ticket Code" },
  { token: "{{ticket_link}}", label: "Ticket Link" },
];

const TRIGGER_OPTIONS = [
  "Immediately on ticket purchase",
  "24 hours before doors open",
  "2 hours before doors open",
  "When a Covert Ops event switches to Live",
  "12 hours after event check-in closes",
];

const TIMING_PRESETS = ["Instant", "2h before doors", "24h before doors", "12h after show"];

const triggerKindFor = (trigger: string): AutomationRule["triggerKind"] => {
  if (trigger.includes("ticket purchase")) return "order_confirmed";
  if (trigger.includes("24 hours") || trigger.includes("2 hours")) return "before_doors";
  if (trigger.includes("switches to Live")) return "event_published";
  if (trigger.includes("after")) return "after_event";
  return "event_changed";
};

const delaySecondsFor = (label: string) => {
  if (label.includes("24h before")) return -86400;
  if (label.includes("2h before")) return -7200;
  if (label.includes("12h after")) return 43200;
  return 0;
};

function renderLiveTemplate(
  template: string,
  params: {
    firstName: string;
    event?: Event;
    ticketUrl: string;
  },
): string {
  return template
    .replace(/\{\{first_name\}\}/g, params.firstName)
    .replace(/\{\{event_name\}\}/g, params.event?.name || "Covert Operations Live")
    .replace(/\{\{venue\}\}/g, params.event?.venue || "Main Arena")
    .replace(/\{\{event_time\}\}/g, params.event?.time || "7:30 PM")
    .replace(/\{\{ticket_code\}\}/g, "CO-4819")
    .replace(/\{\{ticket_link\}\}/g, params.ticketUrl);
}

export function AlertsHubView({
  customers,
  events,
  tickets = [],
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
}: {
  customers: Customer[];
  events: Event[];
  tickets?: TicketRecord[];
  campaigns: Campaign[];
  onSendCampaign: (c: Campaign) => void;
  onDispatchCampaign?: (id: string) => Promise<void>;
  onDeleteCampaign?: (id: string) => Promise<void>;
  automations: AutomationRule[];
  onToggleAutomation: (id: string) => void;
  onUpdateAutomation?: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation?: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation?: (id: string) => Promise<void>;
  onBack?: () => void;
  showToast: (m: string) => void;
  bottomNav?: React.ReactNode;
}) {
  const [subTab, setSubTab] = useState<"compose" | "automations" | "history">("compose");
  const [activeRecipeId, setActiveRecipeId] = useState<string>("low-tix");
  const [channel, setChannel] = useState<"sms" | "email" | "both">("sms");
  const [segment, setSegment] = useState<string>("All Contacts");
  const [selectedEventId, setSelectedEventId] = useState<string>(
    events.find((e) => e.status === "Live")?.id || events[0]?.id || "",
  );
  const [campaignName, setCampaignName] = useState("");
  const [showCustomName, setShowCustomName] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState(ALERT_RECIPES[1].body);
  const [deliveryMode, setDeliveryMode] = useState<"now" | "schedule">("now");
  const [scheduledDateTime, setScheduledDateTime] = useState("2026-12-10T18:00");

  const [editingAutoId, setEditingAutoId] = useState<string | null>(null);
  const [autoDraft, setAutoDraft] = useState<{
    name: string;
    trigger: string;
    delayLabel: string;
    channel: "sms" | "email" | "both";
    template: string;
  }>({
    name: "",
    trigger: TRIGGER_OPTIONS[0],
    delayLabel: "Instant",
    channel: "sms",
    template: "",
  });
  const [showNewAutoModal, setShowNewAutoModal] = useState(false);
  const [newAuto, setNewAuto] = useState({
    name: "",
    trigger: TRIGGER_OPTIONS[2],
    delayLabel: "2h before doors",
    channel: "sms" as "sms" | "email" | "both",
    template:
      "Hey {{first_name}}, doors for {{event_name}} at {{venue}} open in 2 hours ({{event_time}}). Keep your QR pass handy!",
  });

  const summarySentinelRef = useRef<HTMLDivElement>(null);
  const [summaryScrolled, setSummaryScrolled] = useState(false);
  useEffect(() => {
    const el = summarySentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => { if (e) setSummaryScrolled(!e.isIntersecting); }, { threshold: 0 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const smsOptInTotal = customers.filter((c) => c.smsOptIn).length;
  const emailOptInTotal = customers.filter((c) => c.emailOptIn).length;
  const activeWorkflowsCount = automations.filter((a) => a.enabled).length;

  const eventBuyerIds = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    tickets.forEach((tk) => {
      if (!map[tk.eventId]) map[tk.eventId] = new Set();
      map[tk.eventId].add(tk.customerId);
    });
    return map;
  }, [tickets]);

  const activeEvent = events.find((e) => e.id === selectedEventId) || events[0];

  const segmentMatches: Record<string, Customer[]> = useMemo(
    () => ({
      "All Contacts": customers,
      "This Show Buyers": customers.filter((c) => eventBuyerIds[selectedEventId]?.has(c.id)),
      "VIP & Ringside": customers.filter(
        (c) =>
          c.tags.includes("VIP") ||
          c.tags.includes("Ringside") ||
          deriveLifecycleStage(c) === "VIP",
      ),
      "4th Rope Fans": customers.filter((c) => c.tags.includes("4th Rope")),
      "Westside Gunn": customers.filter((c) => c.tags.includes("Westside Gunn")),
      "Repeat Buyers": customers.filter((c) => c.totalTickets >= 2 || c.tags.includes("Repeat")),
    }),
    [customers, eventBuyerIds, selectedEventId],
  );

  const segmentOptions = Object.entries(segmentMatches).map(([label, list]) => {
    const reachable = list.filter((c) => {
      if (channel === "sms") return c.smsOptIn;
      if (channel === "email") return c.emailOptIn;
      return c.smsOptIn || c.emailOptIn;
    });
    return {
      label,
      totalCount: list.length,
      reachableCount: reachable.length,
      sampleFirstName: reachable[0]?.name.split(" ")[0] || list[0]?.name.split(" ")[0] || "Marcus",
    };
  });

  const activeSegment = segmentOptions.find((s) => s.label === segment) || segmentOptions[0];
  const resolvedTicketUrl = activeEvent
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/events/${encodeURIComponent(activeEvent.id)}`
    : typeof window !== "undefined"
      ? `${window.location.origin}/tickets`
      : "/tickets";

  const renderedPreview = renderLiveTemplate(message, {
    firstName: activeSegment.sampleFirstName,
    event: activeEvent,
    ticketUrl: resolvedTicketUrl,
  });

  const renderedSubject = subject.trim()
    ? renderLiveTemplate(subject, {
        firstName: activeSegment.sampleFirstName,
        event: activeEvent,
        ticketUrl: resolvedTicketUrl,
      })
    : "";

  const smsSegments = Math.max(1, Math.ceil(renderedPreview.length / 160));

  const applyRecipe = (recipe: (typeof ALERT_RECIPES)[number]) => {
    setActiveRecipeId(recipe.id);
    setChannel(recipe.channel);
    setSegment(recipe.suggestedSegment);
    setSubject(recipe.subject);
    setMessage(recipe.body);
    setCampaignName(recipe.label);
    hapticFeedback("light");
  };

  const handleSend = () => {
    if (!message.trim() || activeSegment.reachableCount === 0) return;
    if ((channel === "email" || channel === "both") && !subject.trim()) {
      showToast("Add an email subject line first.");
      return;
    }
    const isScheduled = deliveryMode === "schedule";
    const autoLabel =
      campaignName.trim() ||
      `${activeEvent ? `${activeEvent.name} · ` : ""}${segment} (${channel.toUpperCase()})`;

    const newCampaign: Campaign = {
      id: `cmp-${Date.now()}`,
      name: autoLabel,
      channel,
      segment:
        segment === "This Show Buyers" && activeEvent ? `Buyers: ${activeEvent.name}` : segment,
      subject: channel === "sms" ? undefined : renderedSubject || subject.trim(),
      message: renderedPreview.trim(),
      recipientCount: activeSegment.reachableCount,
      sentAt: isScheduled ? `Scheduled · ${scheduledDateTime.replace("T", " ")}` : "Just now",
      deliveryRate: isScheduled ? "Pending" : "100%",
      engagementRate: isScheduled ? "Scheduled" : "Delivered",
      status: isScheduled ? "scheduled" : "sent",
      scheduledFor: isScheduled ? scheduledDateTime : undefined,
    };
    onSendCampaign(newCampaign);
    hapticFeedback("success");
    showToast(
      isScheduled
        ? `Alert scheduled for ${newCampaign.recipientCount} opted-in contacts.`
        : `${channel.toUpperCase()} alert sent to ${newCampaign.recipientCount} opted-in contacts.`,
    );
    setCampaignName("");
    setShowCustomName(false);
    setDeliveryMode("now");
    setSubTab("history");
  };

  const insertToken = (token: string, setter: React.Dispatch<React.SetStateAction<string>>) => {
    setter((prev) => `${prev}${prev.endsWith(" ") || prev === "" ? "" : " "}${token}`);
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Outreach & Alerts"
          subtitle="Blasts, automated workflows & logs"
          onBack={onBack}
        />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-5">
        {/* Outreach Summary Strip */}
        <div className="grid grid-cols-3 divide-x divide-white/[0.07] bg-[#13151B] border border-white/[0.07] rounded-2xl">
          <div className="px-3 md:px-5 py-2.5 md:py-3.5">
            <p className="text-[11px] md:text-[12px] text-[#8C92A0]">SMS Reach</p>
            <p className="text-[16px] md:text-[20px] font-bold text-[#F0F1F5] tabular-nums mt-0.5">
              {smsOptInTotal}
              <span className="text-[11px] font-normal text-[#676C7A]"> / {customers.length}</span>
            </p>
          </div>
          <div className="px-3 md:px-5 py-2.5 md:py-3.5">
            <p className="text-[11px] md:text-[12px] text-[#8C92A0]">Email Reach</p>
            <p className="text-[16px] md:text-[20px] font-bold text-[#F0F1F5] tabular-nums mt-0.5">
              {emailOptInTotal}
              <span className="text-[11px] font-normal text-[#676C7A]"> / {customers.length}</span>
            </p>
          </div>
          <div className="px-3 md:px-5 py-2.5 md:py-3.5">
            <p className="text-[11px] md:text-[12px] text-[#8C92A0]">Active Auto-Alerts</p>
            <p className="text-[16px] md:text-[20px] font-bold text-[#F5A524] tabular-nums mt-0.5">
              {activeWorkflowsCount}
              <span className="text-[11px] font-normal text-[#676C7A]">
                {" "}
                / {automations.length}
              </span>
            </p>
          </div>
        </div>

        {/* Sentinel: fires when summary strip scrolls out of view */}
        <div ref={summarySentinelRef} style={{ height: 1 }} />

        {/* Section Navigation — sticky after summary strip scrolls away */}
        <div
          data-mobile-header-lock
          className={`sticky top-0 z-10 -mx-4 px-4 pb-3 pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 transition-all ${summaryScrolled ? "bg-black border-b border-white/[0.07]" : "bg-transparent"}`}
        >
          <div className="posh-segment">
            {[
              { id: "compose", label: "Send Alert" },
              { id: "automations", label: `Auto-Alerts (${activeWorkflowsCount})` },
              { id: "history", label: `History (${campaigns.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticFeedback("light");
                  setSubTab(tab.id as "compose" | "automations" | "history");
                }}
                className={subTab === tab.id ? "is-active" : ""}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {subTab === "automations" && onCreateAutomation && (
            <Button
              variant="gold"
              className="min-h-[40px] px-4 text-[12px] w-full sm:w-auto shrink-0"
              onClick={() => setShowNewAutoModal(true)}
            >
              <Plus size={15} />
              New Auto-Alert
            </Button>
          )}
        </div>

        {/* TAB 1: STREAMLINED CAMPAIGN COMPOSER */}
        {subTab === "compose" && (
          <div className="space-y-5">
            {/* Step 1: 1-Click Goal Recipes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#8C92A0]">
                    1. Pick a Quick Recipe (auto-fills below)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRecipeId("blank");
                      setSubject("");
                      setMessage("");
                      setCampaignName("");
                    }}
                    className="text-[11px] font-semibold text-[#8C92A0] hover:text-[#F0F1F5]"
                  >
                    Start Blank
                  </button>
                </div>
                <div className="flex gap-2 overflow-x-auto md:flex-wrap no-scrollbar pb-0.5">
                  {ALERT_RECIPES.map((recipe) => {
                    const selected = activeRecipeId === recipe.id;
                    return (
                      <button
                        key={recipe.id}
                        type="button"
                        onClick={() => applyRecipe(recipe)}
                        className={`min-h-[36px] px-3 rounded-xl border text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          selected
                            ? "bg-[#F5A524]/15 border-[#F5A524]/60 text-[#F5A524]"
                            : "bg-[#13151B] border-white/[0.08] text-[#C8CDD8] hover:border-white/20"
                        }`}
                      >
                        {recipe.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Show, Audience & Channel */}
              <Card className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[#8C92A0] block">
                      2. Show / Ticket Link
                    </label>
                    <select
                      value={activeEvent?.id || ""}
                      onChange={(e) => setSelectedEventId(e.target.value)}
                      className="co-input py-2.5 text-[13px]"
                    >
                      {events.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.name} ({ev.status})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold text-[#8C92A0] block">
                      Channel
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: "sms", label: "SMS", icon: MessageSquare },
                        { id: "email", label: "Email", icon: Mail },
                        { id: "both", label: "Both", icon: Send },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setChannel(opt.id as "sms" | "email" | "both")}
                          className={`min-h-[42px] px-2 rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                            channel === opt.id
                              ? "bg-[#232734] text-[#F5A524] border-[#F5A524]/50"
                              : "bg-[#0B0C10] text-[#8C92A0] border-white/[0.08] hover:text-[#F0F1F5]"
                          }`}
                        >
                          <opt.icon size={13} />
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Audience Selection */}
                <div className="space-y-2 pt-1 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Audience</span>
                    <span className="text-[12px] font-semibold text-[#34D399] tabular-nums">
                      {activeSegment.reachableCount} opted-in fans will receive this
                    </span>
                  </div>
                  <select
                    value={segment}
                    onChange={(e) => setSegment(e.target.value)}
                    className="co-input py-2.5 text-[13px]"
                  >
                    {segmentOptions.map((seg) => (
                      <option key={seg.label} value={seg.label}>
                        {seg.label} ({seg.reachableCount} opted-in)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Delivery Timing */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-white/[0.06]">
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDeliveryMode("now")}
                      className={`min-h-[40px] rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        deliveryMode === "now"
                          ? "bg-[#232734] border-white/[0.15] text-[#F0F1F5]"
                          : "bg-[#0B0C10] border-white/[0.07] text-[#8C92A0]"
                      }`}
                    >
                      <Send size={13} />
                      Send Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryMode("schedule")}
                      className={`min-h-[40px] rounded-xl border text-[12px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        deliveryMode === "schedule"
                          ? "bg-[#232734] border-[#F5A524]/50 text-[#F5A524]"
                          : "bg-[#0B0C10] border-white/[0.07] text-[#8C92A0]"
                      }`}
                    >
                      <CalendarClock size={13} />
                      Schedule
                    </button>
                  </div>

                  {deliveryMode === "schedule" ? (
                    <input
                      type="datetime-local"
                      value={scheduledDateTime}
                      onChange={(e) => setScheduledDateTime(e.target.value)}
                      className="co-input py-2 text-[13px] tabular-nums"
                    />
                  ) : (
                    <div className="flex items-center text-[12px] text-[#8C92A0] px-1">
                      Sends immediately upon confirmation
                    </div>
                  )}
                </div>
              </Card>

              {/* Step 3: Message Copy */}
              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#8C92A0]">3. Message Copy</span>
                  <span className="text-[11px] text-[#8C92A0] tabular-nums">
                    {renderedPreview.length} chars · {smsSegments} SMS{" "}
                    {smsSegments === 1 ? "part" : "parts"}
                  </span>
                </div>

                {(channel === "email" || channel === "both") && (
                  <div className="space-y-1">
                    <label className="text-[11px] text-[#8C92A0] block">Email Subject Line</label>
                    <input
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. Tonight at Buffalo RiverWorks — Doors & VIP Entry"
                      className="co-input py-2.5 text-[13px]"
                    />
                  </div>
                )}

                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={4}
                  placeholder="Write your announcement..."
                  className="co-input resize-none text-[13px] leading-relaxed"
                />

                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {FRIENDLY_TOKENS.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        onClick={() => insertToken(item.token, setMessage)}
                        className="px-2.5 py-1 rounded-lg bg-[#0B0C10] border border-white/[0.08] text-[11px] font-medium text-[#C8CDD8] hover:border-[#F5A524]/50 hover:text-[#F0F1F5] whitespace-nowrap"
                      >
                        + {item.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowCustomName((v) => !v)}
                    className="text-[11px] font-semibold text-[#8C92A0] hover:text-[#F5A524]"
                  >
                    {showCustomName ? "Hide log title" : "+ Custom log title"}
                  </button>
                </div>

                {showCustomName && (
                  <input
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    placeholder="Internal log name (auto-named if left blank)"
                    className="co-input py-2 text-[13px]"
                  />
                )}
              </Card>

            {/* Live Fan Preview & Send */}
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#101218] border border-white/[0.08] p-4 md:p-5 space-y-3">
                <div className="flex items-center justify-between text-[11px] text-[#8C92A0]">
                  <span className="font-semibold text-[#F5A524]">
                    Live Fan Preview ·{" "}
                    {channel === "email" ? "Email" : channel === "both" ? "SMS & Email" : "SMS"}
                  </span>
                  <span>Shown as: {activeSegment.sampleFirstName}</span>
                </div>

                {channel !== "sms" && (
                  <div className="pb-2 border-b border-white/[0.06]">
                    <p className="text-[11px] text-[#676C7A]">Subject</p>
                    <p className="text-[13px] font-semibold text-[#F0F1F5] mt-0.5">
                      {renderedSubject || "Add an email subject line..."}
                    </p>
                  </div>
                )}

                <div className="bg-[#1C212E] text-[#ECEEF2] rounded-2xl rounded-tl-sm px-4 py-3 text-[13px] leading-relaxed break-words">
                  {renderedPreview || "Your preview appears here as you type..."}
                </div>

                <div className="pt-2 border-t border-white/[0.06] space-y-1 text-[12px] text-[#8C92A0] tabular-nums">
                  <div className="flex justify-between">
                    <span>Recipients</span>
                    <span className="font-semibold text-[#F0F1F5]">
                      {activeSegment.reachableCount} opted-in · {segment}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Timing</span>
                    <span className="font-semibold text-[#F0F1F5]">
                      {deliveryMode === "schedule"
                        ? scheduledDateTime.replace("T", " ")
                        : "Send immediately"}
                    </span>
                  </div>
                </div>

                <Button
                  variant="gold"
                  disabled={activeSegment.reachableCount === 0 || !message.trim()}
                  className="w-full mt-1"
                  onClick={handleSend}
                >
                  {deliveryMode === "schedule" ? <CalendarClock size={16} /> : <Send size={16} />}
                  {activeSegment.reachableCount === 0
                    ? "No Opted-In Contacts Match"
                    : deliveryMode === "schedule"
                      ? `Schedule for ${activeSegment.reachableCount} Contacts`
                      : `Send Alert to ${activeSegment.reachableCount} Contacts`}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: STREAMLINED AUTO-ALERTS (WORKFLOWS) */}
        {subTab === "automations" && (
          <div className="space-y-4">
            <p className="text-[13px] text-[#8C92A0] leading-relaxed">
              Toggle automatic fan alerts on or off, or customize timing and copy. Every message
              renders live using your show details.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {automations.map((rule) => {
                const isEditing = editingAutoId === rule.id;
                const liveSample = renderLiveTemplate(
                  isEditing ? autoDraft.template : rule.template,
                  {
                    firstName: customers[0]?.name.split(" ")[0] || "Marcus",
                    event: activeEvent,
                    ticketUrl: resolvedTicketUrl,
                  },
                );

                return (
                  <Card key={rule.id} className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Zap
                            size={15}
                            className={
                              rule.enabled ? "text-[#F5A524] shrink-0" : "text-[#676C7A] shrink-0"
                            }
                          />
                          <p className="font-bold text-[15px] text-[#F0F1F5] truncate">
                            {rule.name}
                          </p>
                        </div>
                        <p className="text-[12px] text-[#8C92A0] mt-1">
                          {rule.trigger} · {rule.delayLabel || "Instant"} ·{" "}
                          {rule.channel === "both" ? "SMS + Email" : rule.channel.toUpperCase()}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Toggle ${rule.name}`}
                        onClick={() => {
                          hapticFeedback("medium");
                          onToggleAutomation(rule.id);
                        }}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          rule.enabled ? "bg-[#34D399]" : "bg-[#2B2F3C]"
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-[#0B0C10] transition-transform ${
                            rule.enabled ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>

                    {isEditing ? (
                      <div className="space-y-3 pt-2 border-t border-white/[0.06]">
                        <div className="space-y-1">
                          <label className="text-[11px] text-[#8C92A0] block">When it sends</label>
                          <select
                            value={autoDraft.trigger}
                            onChange={(e) =>
                              setAutoDraft({ ...autoDraft, trigger: e.target.value })
                            }
                            className="co-input py-2 text-[12px]"
                          >
                            {TRIGGER_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                            {!TRIGGER_OPTIONS.includes(autoDraft.trigger) && (
                              <option value={autoDraft.trigger}>{autoDraft.trigger}</option>
                            )}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] text-[#8C92A0] block">Timing</label>
                          <div className="flex flex-wrap gap-1.5">
                            {TIMING_PRESETS.map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setAutoDraft({ ...autoDraft, delayLabel: preset })}
                                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                                  autoDraft.delayLabel === preset
                                    ? "bg-[#232734] border-[#F5A524]/50 text-[#F5A524]"
                                    : "bg-[#0B0C10] border-white/[0.08] text-[#8C92A0]"
                                }`}
                              >
                                {preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] text-[#8C92A0] block">Channel</label>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(["sms", "email", "both"] as const).map((ch) => (
                              <button
                                key={ch}
                                type="button"
                                onClick={() => setAutoDraft({ ...autoDraft, channel: ch })}
                                className={`min-h-[36px] rounded-lg border text-[11px] font-semibold whitespace-nowrap ${
                                  autoDraft.channel === ch
                                    ? "bg-[#232734] border-[#F5A524]/50 text-[#F5A524]"
                                    : "bg-[#0B0C10] border-white/[0.08] text-[#8C92A0]"
                                }`}
                              >
                                {ch === "both" ? "SMS + Email" : ch.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-[11px] text-[#8C92A0] block">Message</label>
                          <textarea
                            value={autoDraft.template}
                            onChange={(e) =>
                              setAutoDraft({ ...autoDraft, template: e.target.value })
                            }
                            rows={3}
                            className="co-input text-[12px] leading-relaxed resize-none"
                          />
                          <div className="flex flex-wrap gap-1">
                            {AUTO_TOKENS.map((item) => (
                              <button
                                key={item.token}
                                type="button"
                                onClick={() =>
                                  setAutoDraft((prev) => ({
                                    ...prev,
                                    template: `${prev.template}${prev.template.endsWith(" ") || prev.template === "" ? "" : " "}${item.token}`,
                                  }))
                                }
                                className="px-2 py-1 rounded-md bg-[#0B0C10] border border-white/[0.08] text-[10px] font-medium text-[#C8CDD8] hover:border-[#F5A524]/50 whitespace-nowrap"
                              >
                                + {item.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#0B0C10] border border-white/[0.06] p-2.5 space-y-1">
                          <p className="text-[10px] font-semibold text-[#F5A524]">Live Sample</p>
                          <p className="text-[12px] text-[#D5D8E2] leading-relaxed">{liveSample}</p>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          {onDeleteAutomation && automations.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Delete ${rule.name}`}
                              onClick={async () => {
                                await onDeleteAutomation(rule.id);
                                setEditingAutoId(null);
                                showToast("Auto-alert deleted.");
                              }}
                              className="min-w-[38px] min-h-[38px] rounded-xl bg-[#1B1E27] border border-white/[0.08] flex items-center justify-center text-[#F87171]"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                          <Button
                            variant="secondary"
                            className="flex-1 min-h-[38px] text-xs"
                            onClick={() => setEditingAutoId(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="gold"
                            className="flex-1 min-h-[38px] text-xs"
                            onClick={async () => {
                              if (onUpdateAutomation) {
                                await onUpdateAutomation(rule.id, {
                                  trigger: autoDraft.trigger,
                                  delayLabel: autoDraft.delayLabel,
                                  channel: autoDraft.channel,
                                  template: autoDraft.template,
                                });
                                showToast(`${rule.name} updated.`);
                              }
                              setEditingAutoId(null);
                            }}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="bg-[#0B0C10] border border-white/[0.05] rounded-xl p-3 space-y-1">
                          <p className="text-[11px] font-semibold text-[#676C7A]">
                            What fans receive
                          </p>
                          <p className="text-[13px] text-[#D5D8E2] leading-relaxed">{liveSample}</p>
                        </div>
                        <div className="flex items-center justify-between text-[12px] pt-1 border-t border-white/[0.06]">
                          <div className="flex items-center gap-2 tabular-nums">
                            <span
                              className={
                                rule.enabled ? "text-[#34D399] font-semibold" : "text-[#676C7A]"
                              }
                            >
                              {rule.enabled ? "Active" : "Paused"}
                            </span>
                            <span className="text-[#676C7A]">·</span>
                            <span className="text-[#8C92A0]">
                              {rule.sentCount.toLocaleString()} sent
                            </span>
                          </div>
                          {onUpdateAutomation && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAutoId(rule.id);
                                setAutoDraft({
                                  name: rule.name,
                                  trigger: rule.trigger,
                                  delayLabel: rule.delayLabel || "Instant",
                                  channel: rule.channel,
                                  template: rule.template,
                                });
                              }}
                              className="text-[12px] font-semibold text-[#F5A524] flex items-center gap-1"
                            >
                              <Edit3 size={12} />
                              Customize
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: CAMPAIGN HISTORY */}
        {subTab === "history" && (
          <div>
            {campaigns.length === 0 ? (
              <Card className="py-12 text-center space-y-2">
                <Send size={30} className="mx-auto text-[#676C7A]" />
                <p className="text-sm text-[#8C92A0]">No alerts sent or scheduled yet.</p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {campaigns.map((cmp) => (
                  <Card key={cmp.id} className="space-y-2.5 flex flex-col justify-between">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-[14px] text-[#F0F1F5] truncate">
                            {cmp.name}
                          </p>
                          <p className="text-[12px] text-[#8C92A0] mt-0.5">
                            {cmp.channel.toUpperCase()} · {cmp.segment} · {cmp.sentAt}
                          </p>
                        </div>
                        <span
                          className={`text-[12px] font-semibold shrink-0 flex items-center gap-1 ${
                            cmp.status === "scheduled" ? "text-[#F5A524]" : "text-[#34D399]"
                          }`}
                        >
                          {cmp.status === "scheduled" && <Clock size={12} />}
                          {cmp.status}
                        </span>
                      </div>
                      <p className="text-[13px] text-[#C4C8D4] line-clamp-2 leading-relaxed">
                        {cmp.message}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-[12px] text-[#8C92A0] tabular-nums">
                      <div className="flex items-center gap-2">
                        <span>{cmp.recipientCount.toLocaleString()} recipients</span>
                        <span>·</span>
                        <span>{cmp.deliveryRate}</span>
                        <span>·</span>
                        <span className="text-[#F5A524]">{cmp.engagementRate}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        {cmp.status === "scheduled" && onDispatchCampaign && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDispatchCampaign(cmp.id);
                              showToast(`Dispatched "${cmp.name}" now.`);
                            }}
                            className="text-[11px] font-semibold text-[#34D399]"
                          >
                            Send Now
                          </button>
                        )}
                        {cmp.status === "scheduled" && onDeleteCampaign && (
                          <button
                            type="button"
                            aria-label={`Cancel ${cmp.name}`}
                            onClick={async () => {
                              await onDeleteCampaign(cmp.id);
                              showToast("Scheduled alert cancelled.");
                            }}
                            className="text-[#F87171]"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setChannel(cmp.channel);
                            setSubject(cmp.subject || "");
                            setMessage(cmp.message);
                            setCampaignName(`${cmp.name} (Copy)`);
                            setShowCustomName(true);
                            setSubTab("compose");
                            showToast("Loaded into alert composer.");
                          }}
                          className="text-[11px] font-semibold text-[#9499A6] hover:text-[#F0F1F5] flex items-center gap-1"
                        >
                          <Copy size={12} />
                          Duplicate
                        </button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create New Auto-Alert Sheet / Modal */}
      <AnimatePresence>
        {showNewAutoModal && onCreateAutomation && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-4">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="w-full md:max-w-lg bg-[#13151B] border-t md:border border-white/10 rounded-t-3xl md:rounded-2xl p-5 space-y-4 max-h-[90dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-bold text-[#F0F1F5]">New Auto-Alert</h3>
                <button
                  type="button"
                  onClick={() => setShowNewAutoModal(false)}
                  className="text-[#8C92A0] hover:text-[#F0F1F5]"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[#8C92A0] block">
                    Rule Name
                  </label>
                  <input
                    value={newAuto.name}
                    onChange={(e) => setNewAuto({ ...newAuto, name: e.target.value })}
                    placeholder="e.g. 2-Hour Doors Reminder"
                    className="co-input py-2.5 text-[13px]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#8C92A0] block">
                      When to Send
                    </label>
                    <select
                      value={newAuto.trigger}
                      onChange={(e) => setNewAuto({ ...newAuto, trigger: e.target.value })}
                      className="co-input py-2.5 text-[12px]"
                    >
                      {TRIGGER_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#8C92A0] block">
                      Channel
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(["sms", "email", "both"] as const).map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => setNewAuto({ ...newAuto, channel: ch })}
                          className={`min-h-[40px] rounded-xl border text-[11px] font-semibold ${
                            newAuto.channel === ch
                              ? "bg-[#232734] border-[#F5A524]/50 text-[#F5A524]"
                              : "bg-[#0B0C10] border-white/[0.08] text-[#8C92A0]"
                          }`}
                        >
                          {ch === "both" ? "Both" : ch.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[#8C92A0] block">Timing</label>
                  <div className="flex flex-wrap gap-1.5">
                    {TIMING_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setNewAuto({ ...newAuto, delayLabel: preset })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                          newAuto.delayLabel === preset
                            ? "bg-[#232734] border-[#F5A524]/50 text-[#F5A524]"
                            : "bg-[#0B0C10] border-white/[0.08] text-[#8C92A0]"
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[#8C92A0] block">Message</label>
                  <textarea
                    value={newAuto.template}
                    onChange={(e) => setNewAuto({ ...newAuto, template: e.target.value })}
                    rows={3}
                    className="co-input text-[12px] leading-relaxed resize-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {AUTO_TOKENS.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        onClick={() =>
                          setNewAuto((prev) => ({
                            ...prev,
                            template: `${prev.template}${prev.template.endsWith(" ") || prev.template === "" ? "" : " "}${item.token}`,
                          }))
                        }
                        className="px-2 py-1 rounded-md bg-[#0B0C10] border border-white/[0.08] text-[10px] font-medium text-[#C8CDD8] hover:border-[#F5A524]/50 whitespace-nowrap"
                      >
                        + {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#0B0C10] border border-white/[0.06] p-3 space-y-1">
                  <p className="text-[10px] font-semibold text-[#F5A524]">Live Sample Preview</p>
                  <p className="text-[12px] text-[#D5D8E2] leading-relaxed">
                    {renderLiveTemplate(newAuto.template, {
                      firstName: customers[0]?.name.split(" ")[0] || "Marcus",
                      event: activeEvent,
                      ticketUrl: resolvedTicketUrl,
                    })}
                  </p>
                </div>
              </div>

              <Button
                variant="gold"
                disabled={!newAuto.name.trim() || !newAuto.template.trim()}
                className="w-full"
                onClick={async () => {
                  await onCreateAutomation({
                    name: newAuto.name.trim(),
                    trigger: newAuto.trigger,
                    triggerKind: triggerKindFor(newAuto.trigger),
                    delayLabel: newAuto.delayLabel,
                    delaySeconds: delaySecondsFor(newAuto.delayLabel),
                    channel: newAuto.channel,
                    enabled: true,
                    template: newAuto.template.trim(),
                  });
                  setShowNewAutoModal(false);
                  setNewAuto({
                    name: "",
                    trigger: TRIGGER_OPTIONS[2],
                    delayLabel: "2h before doors",
                    channel: "sms",
                    template:
                      "Hey {{first_name}}, doors for {{event_name}} at {{venue}} open in 2 hours ({{event_time}}). Keep your QR pass handy!",
                  });
                  showToast("Auto-alert rule created and enabled.");
                }}
              >
                Create & Enable Auto-Alert
              </Button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </MobileScreen>
  );
}

function LoadMoreButton({ onLoadMore }: { onLoadMore: () => Promise<void> }) {
  const [loading, setLoading] = React.useState(false);
  return (
    <button
      type="button"
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        try { await onLoadMore(); } finally { setLoading(false); }
      }}
      className="w-full py-3 text-[13px] font-semibold text-[#F5A524] hover:text-[#F5A524]/80 transition-colors disabled:opacity-50"
    >
      {loading ? "Loading..." : "Load more contacts"}
    </button>
  );
}

export function CRMView({
  customers,
  onSelectCustomer,
  onAddCustomer,
  onLoadMore,
  onBulkAction,
  onSendCampaign,
  showToast,
  bottomNav,
}: {
  customers: Customer[];
  onSelectCustomer: (c: Customer) => void;
  onAddCustomer: (c: Customer) => void;
  onLoadMore?: () => Promise<void>;
  onBulkAction?: (payload: {
    customerIds: string[];
    action: "add-tag" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) => Promise<void>;
  onSendCampaign?: (c: Campaign) => void;
  showToast: (m: string) => void;
  bottomNav: React.ReactNode;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("All");
  const [sortBy, setSortBy] = useState<"ltv" | "tickets" | "name">("ltv");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState("");
  const [showBulkTagPrompt, setShowBulkTagPrompt] = useState(false);
  const [blastSheet, setBlastSheet] = useState<{ channel: "sms" | "email" } | null>(null);
  const [blastMessage, setBlastMessage] = useState("");
  const [blastSubject, setBlastSubject] = useState("");
  const [isSendingBlast, setIsSendingBlast] = useState(false);
  const [newContact, setNewContact] = useState({
    name: "",
    phone: "",
    email: "",
    city: "",
    tag: "4th Rope",
  });

  const filters = [
    "All",
    "VIP",
    "Ringside",
    "4th Rope",
    "Westside Gunn",
    "Repeat (2+)",
    "High LTV",
    "No marketing opt-in",
  ];

  const filtered = useMemo(() => {
    const q = searchQuery.toLowerCase();
    const list = customers.filter((c) => {
      const stage = deriveLifecycleStage(c);
      let matchesSegment = true;
      if (segmentFilter === "Repeat (2+)") matchesSegment = c.totalTickets >= 2;
      else if (segmentFilter === "High LTV") matchesSegment = c.ltv >= 250;
      else if (segmentFilter === "No marketing opt-in")
        matchesSegment = !c.smsOptIn && !c.emailOptIn;
      else if (segmentFilter !== "All")
        matchesSegment = c.tags.includes(segmentFilter) || stage === segmentFilter;

      const matchesQuery =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.phone.includes(searchQuery) ||
        (c.city || "").toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q));

      return matchesSegment && matchesQuery;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "ltv") return b.ltv - a.ltv;
      if (sortBy === "tickets") return b.totalTickets - a.totalTickets;
      return a.name.localeCompare(b.name);
    });
  }, [customers, searchQuery, segmentFilter, sortBy]);

  const exportCSV = (subset: Customer[]) => {
    const header = [
      "Name",
      "Stage",
      "Phone",
      "Email",
      "City",
      "Total Tickets",
      "LTV",
      "Tags",
      "Marketing Consent",
    ];
    const rows = subset.map((c) => [
      `"${c.name}"`,
      `"${deriveLifecycleStage(c)}"`,
      `"${c.phone}"`,
      `"${c.email}"`,
      `"${c.city || ""}"`,
      c.totalTickets,
      c.ltv,
      `"${c.tags.join("; ")}"`,
      c.smsOptIn || c.emailOptIn ? "Opted in" : "Not opted in",
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "covert-operations-customers.csv";
    a.click();
    URL.revokeObjectURL(url);
    hapticFeedback("success");
    showToast(`Exported ${subset.length} contacts to CSV.`);
  };

  const handleSaveContact = () => {
    if (!newContact.name.trim() || (!newContact.phone.trim() && !newContact.email.trim())) return;
    onAddCustomer({
      id: `c-${Date.now()}`,
      name: newContact.name.trim(),
      phone: newContact.phone.trim() || "N/A",
      email: newContact.email.trim() || "N/A",
      city: newContact.city.trim() || "Buffalo, NY",
      lastEvent: "Manual Entry",
      totalTickets: 0,
      tags: [newContact.tag],
      ltv: 0,
      smsOptIn: true,
      emailOptIn: true,
      lifecycleStage: "Lead",
      history: [],
    });
    setNewContact({ name: "", phone: "", email: "", city: "", tag: "4th Rope" });
    setShowAddSheet(false);
    showToast("Contact added to Covert Ops CRM.");
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSendBlast = async () => {
    if (!blastSheet || !blastMessage.trim() || selectedIds.length === 0 || !onSendCampaign) return;
    setIsSendingBlast(true);
    try {
      const names = customers
        .filter((c) => selectedIds.includes(c.id))
        .slice(0, 3)
        .map((c) => c.name.split(" ")[0])
        .join(", ");
      onSendCampaign({
        id: crypto.randomUUID(),
        name: `Blast to ${selectedIds.length} contact${selectedIds.length !== 1 ? "s" : ""}: ${names}${selectedIds.length > 3 ? "…" : ""}`,
        channel: blastSheet.channel,
        segment: "Direct Selection",
        audienceDefinition: { kind: "fan_ids", fan_ids: selectedIds },
        subject: blastSheet.channel === "email" ? blastSubject.trim() || "Message from Covert" : undefined,
        message: blastMessage.trim(),
        recipientCount: selectedIds.length,
        sentAt: new Date().toISOString(),
        deliveryRate: "",
        engagementRate: "",
        status: "scheduled",
        scheduledFor: new Date().toISOString(),
      });
      hapticFeedback("success");
      showToast(`${blastSheet.channel.toUpperCase()} blast queued for ${selectedIds.length} contact${selectedIds.length !== 1 ? "s" : ""}.`);
      setBlastMessage("");
      setBlastSubject("");
      setBlastSheet(null);
      setSelectedIds([]);
      setSelectMode(false);
    } finally {
      setIsSendingBlast(false);
    }
  };

  const totalLTV = customers.reduce((sum, c) => sum + c.ltv, 0);
  const avgLTV = customers.length > 0 ? Math.round(totalLTV / customers.length) : 0;

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Customer CRM"
          subtitle={`${customers.length} owned contacts · Smart Lists`}
          rightAction={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSelectMode(!selectMode);
                  setSelectedIds([]);
                }}
                className={`min-h-[38px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                  selectMode
                    ? "bg-[#F5A524]/15 border-[#F5A524]/60 text-[#F5A524]"
                    : "bg-[#171921] border-white/[0.08] text-[#9499A6]"
                }`}
              >
                {selectMode ? "Done" : "Select"}
              </button>
              <button
                type="button"
                aria-label="Add customer"
                onClick={() => setShowAddSheet(true)}
                className="min-w-[40px] min-h-[38px] rounded-lg bg-[#171921] border border-white/[0.08] flex items-center justify-center text-[#F0F1F5]"
              >
                <UserPlus size={17} />
              </button>
            </div>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-4">
        {/* Enterprise CRM Summary Bar */}
        <div className="grid grid-cols-3 divide-x divide-white/[0.07] bg-[#13151B] border border-white/[0.07] rounded-2xl">
          <div className="px-3 md:px-5 py-2.5 md:py-3.5">
            <p className="text-[11px] md:text-[12px] text-[#8C92A0]">Contacts</p>
            <p className="text-[16px] md:text-[20px] font-bold text-[#F0F1F5] tabular-nums mt-0.5">
              {customers.length}
            </p>
          </div>
          <div className="px-3 md:px-5 py-2.5 md:py-3.5">
            <p className="text-[11px] md:text-[12px] text-[#8C92A0]">Owned LTV</p>
            <p className="text-[16px] md:text-[20px] font-bold text-[#F5A524] tabular-nums mt-0.5">
              ${totalLTV.toLocaleString()}
            </p>
          </div>
          <div className="px-3 md:px-5 py-2.5 md:py-3.5">
            <p className="text-[11px] md:text-[12px] text-[#8C92A0]">Avg Spend</p>
            <p className="text-[16px] md:text-[20px] font-bold text-[#F0F1F5] tabular-nums mt-0.5">
              ${avgLTV.toLocaleString()}
            </p>
          </div>
        </div>

        {/* Search + Sort + Desktop Export */}
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#676C7A]"
              size={16}
            />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, phone, city, tag..."
              className="co-input pl-9 py-2.5 text-[13px]"
            />
          </div>
          <select
            aria-label="Sort contacts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "ltv" | "tickets" | "name")}
            className="co-input w-[112px] md:w-[140px] px-2.5 py-2.5 text-[12px] shrink-0"
          >
            <option value="ltv">Top LTV</option>
            <option value="tickets">Most Tix</option>
            <option value="name">A – Z</option>
          </select>
          <Button
            variant="outline"
            className="hidden md:flex min-h-[42px] px-4 text-xs"
            onClick={() => exportCSV(filtered)}
          >
            <Download size={15} />
            Export CSV ({filtered.length})
          </Button>
        </div>

        {/* Smart List Segments */}
        <div className="flex gap-1.5 overflow-x-auto md:flex-wrap no-scrollbar pb-0.5">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setSegmentFilter(f)}
              className={`min-h-[34px] px-3 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                segmentFilter === f
                  ? "bg-[#232734] border-white/[0.15] text-[#F0F1F5]"
                  : "bg-[#13151B] border-white/[0.07] text-[#8C92A0]"
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        {/* Multi-Select Bulk Action Bar */}
        {selectMode && (
          <div className="rounded-2xl bg-[#191C26] border border-[#F5A524]/40 p-3 md:p-4 space-y-2.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-[#F5A524] tabular-nums">
                {selectedIds.length} selected
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length === filtered.length ? [] : filtered.map((c) => c.id),
                  )
                }
                className="text-[#B7BCC9] font-medium"
              >
                {selectedIds.length === filtered.length ? "Clear All" : "Select All Visible"}
              </button>
            </div>
            {showBulkTagPrompt ? (
              <div className="flex gap-2">
                <input
                  value={bulkTagInput}
                  onChange={(e) => setBulkTagInput(e.target.value)}
                  placeholder="Tag name (e.g. BuffaloVIP)"
                  className="co-input py-2 text-[12px] flex-1"
                />
                <Button
                  variant="gold"
                  className="min-h-[36px] px-3 text-xs"
                  onClick={async () => {
                    if (bulkTagInput.trim() && onBulkAction && selectedIds.length > 0) {
                      await onBulkAction({
                        customerIds: selectedIds,
                        action: "add-tag",
                        tag: bulkTagInput.trim(),
                      });
                      showToast(`Tagged ${selectedIds.length} contacts.`);
                      setBulkTagInput("");
                      setShowBulkTagPrompt(false);
                    }
                  }}
                >
                  Apply
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 md:max-w-xs">
                <button
                  type="button"
                  disabled={selectedIds.length === 0 || !onSendCampaign}
                  onClick={() => { setBlastSheet({ channel: "sms" }); setBlastMessage(""); setBlastSubject(""); }}
                  className="min-h-[34px] rounded-lg bg-[#F5A524]/10 border border-[#F5A524]/30 text-[11px] font-semibold text-[#F5A524] disabled:opacity-40 flex items-center justify-center gap-1.5"
                >
                  <MessageSquare size={13} /> SMS Blast
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0 || !onSendCampaign}
                  onClick={() => { setBlastSheet({ channel: "email" }); setBlastMessage(""); setBlastSubject(""); }}
                  className="min-h-[34px] rounded-lg bg-[#111827] border border-white/[0.08] text-[11px] font-semibold text-[#C4B5FD] disabled:opacity-40 flex items-center justify-center gap-1.5"
                >
                  <Mail size={13} /> Email Blast
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => setShowBulkTagPrompt(true)}
                  className="min-h-[34px] rounded-lg bg-[#12141B] border border-white/[0.08] text-[11px] font-semibold text-[#E6E8EE] disabled:opacity-40"
                >
                  + Tag
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => exportCSV(filtered.filter((c) => selectedIds.includes(c.id)))}
                  className="min-h-[34px] rounded-lg bg-[#12141B] border border-white/[0.08] text-[11px] font-semibold text-[#9499A6] disabled:opacity-40"
                >
                  Export CSV
                </button>
              </div>
            )}
          </div>
        )}

        {/* Desktop High-Density CRM Table (>= 1024px) */}
        <div className="hidden lg:block bg-[#13151B] border border-white/[0.07] rounded-2xl overflow-hidden">
          {filtered.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <Users size={30} className="mx-auto text-[#676C7A]" />
              <p className="text-sm text-[#8C92A0]">No contacts match this smart list.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-semibold text-[#676C7A] uppercase tracking-wider bg-[#101218]">
                    {selectMode && <th className="py-3 pl-4 pr-2 w-10">Pick</th>}
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Stage</th>
                    <th className="py-3 px-4">Phone & Email</th>
                    <th className="py-3 px-4">City</th>
                    <th className="py-3 px-4">Tags</th>
                    <th className="py-3 px-4 text-right">Tickets</th>
                    <th className="py-3 px-4 text-right">LTV</th>
                    <th className="py-3 px-4 text-right">Consent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filtered.map((customer) => {
                    const stage = deriveLifecycleStage(customer);
                    const initials = customer.name
                      .split(" ")
                      .map((w) => w[0])
                      .join("")
                      .slice(0, 2)
                      .toUpperCase();
                    const isChecked = selectedIds.includes(customer.id);
                    return (
                      <tr
                        key={customer.id}
                        onClick={() => {
                          hapticFeedback("light");
                          if (selectMode) toggleSelected(customer.id);
                          else onSelectCustomer(customer);
                        }}
                        className="hover:bg-[#181B24] transition-colors cursor-pointer"
                      >
                        {selectMode && (
                          <td className="py-3 pl-4 pr-2">
                            <span className={isChecked ? "text-[#F5A524]" : "text-[#676C7A]"}>
                              {isChecked ? <CheckSquare size={18} /> : <Square size={18} />}
                            </span>
                          </td>
                        )}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                stage === "VIP"
                                  ? "bg-[#F5A524]/15 text-[#F5A524] border border-[#F5A524]/30"
                                  : "bg-[#1C1F2A] text-[#C4C8D4]"
                              }`}
                            >
                              {initials}
                            </div>
                            <span className="font-semibold text-[13px] text-[#F0F1F5] whitespace-nowrap">
                              {customer.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[12px]">
                          <span
                            className={
                              stage === "VIP" ? "text-[#F5A524] font-semibold" : "text-[#9499A6]"
                            }
                          >
                            {stage}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[12px] text-[#C4C8D4] tabular-nums">
                          <div>{customer.phone}</div>
                          <div className="text-[11px] text-[#676C7A] truncate max-w-[200px]">
                            {customer.email}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[12px] text-[#9499A6] whitespace-nowrap">
                          {customer.city || "Buffalo, NY"}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-[#8C92A0] max-w-[180px] truncate">
                          {customer.tags.join(", ") || "General"}
                        </td>
                        <td className="py-3 px-4 text-right text-[13px] font-medium text-[#ECEEF2] tabular-nums">
                          {customer.totalTickets}
                        </td>
                        <td className="py-3 px-4 text-right text-[13px] font-bold text-[#F5A524] tabular-nums">
                          ${customer.ltv.toLocaleString()}
                        </td>
                        <td className="py-3 px-4 text-right text-[11px] font-semibold whitespace-nowrap">
                          <span
                            className={
                              customer.smsOptIn || customer.emailOptIn
                                ? "text-[#34D399]"
                                : "text-[#676C7A]"
                            }
                          >
                            {customer.smsOptIn || customer.emailOptIn
                              ? "Opted in"
                              : "Transactional"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Mobile & Tablet Hairline Contact Directory List (< 1024px) */}
        <div className="lg:hidden bg-[#13151B] border border-white/[0.07] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
          {filtered.map((customer) => {
            const stage = deriveLifecycleStage(customer);
            const initials = customer.name
              .split(" ")
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();
            const isChecked = selectedIds.includes(customer.id);
            return (
              <button
                key={customer.id}
                type="button"
                onClick={() => {
                  hapticFeedback("light");
                  if (selectMode) toggleSelected(customer.id);
                  else onSelectCustomer(customer);
                }}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#181B23] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {selectMode ? (
                    <span className={isChecked ? "text-[#F5A524]" : "text-[#676C7A]"}>
                      {isChecked ? <CheckSquare size={20} /> : <Square size={20} />}
                    </span>
                  ) : (
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-[12px] font-bold shrink-0 ${
                        stage === "VIP"
                          ? "bg-[#F5A524]/15 text-[#F5A524] border border-[#F5A524]/30"
                          : "bg-[#1C1F2A] text-[#C4C8D4]"
                      }`}
                    >
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-semibold text-[14px] text-[#F0F1F5] truncate">
                        {customer.name}
                      </p>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          stage === "VIP" ? "text-[#F5A524]" : "text-[#676C7A]"
                        }`}
                      >
                        · {stage}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#8C92A0] truncate mt-0.5 tabular-nums">
                      {customer.phone} · {customer.city || "Buffalo, NY"}
                    </p>
                    <p className="text-[11px] text-[#676C7A] mt-0.5 truncate">
                      {customer.tags.join(" · ") || "General"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p className="font-bold text-[14px] text-[#F5A524] tabular-nums">
                      ${customer.ltv.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-[#8C92A0] tabular-nums">
                      {customer.totalTickets} tix
                    </p>
                  </div>
                  {!selectMode && <ChevronRight size={16} className="text-[#676C7A]" />}
                </div>
              </button>
            );
          })}

          {filtered.length === 0 && (
            <div className="py-12 px-4 text-center space-y-2">
              <Users size={30} className="mx-auto text-[#676C7A]" />
              <p className="text-sm text-[#8C92A0]">No contacts match this smart list.</p>
            </div>
          )}
        </div>

        {onLoadMore && customers.length % 100 === 0 && customers.length > 0 && (
          <LoadMoreButton onLoadMore={onLoadMore} />
        )}

        <Button variant="outline" className="w-full md:hidden" onClick={() => exportCSV(filtered)}>
          <Download size={16} />
          Export Filtered List ({filtered.length}) CSV
        </Button>
      </div>

      <AnimatePresence>
        {/* Blast compose sheet */}
        {blastSheet && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setBlastSheet(null)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            />
            <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center pointer-events-none md:p-4">
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                className="pointer-events-auto w-full max-w-[520px] bg-[#13151B] border-t md:border border-white/[0.1] rounded-t-3xl md:rounded-2xl p-6 space-y-4 shadow-2xl"
              >
                <div className="w-10 h-1 bg-[#2D3140] rounded-full mx-auto md:hidden" />
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[16px] font-bold text-[#F0F1F5]">
                      {blastSheet.channel === "sms" ? "SMS Blast" : "Email Blast"}
                    </h3>
                    <p className="text-[12px] text-[#8C92A0] mt-0.5">
                      Sending to {selectedIds.length} selected contact{selectedIds.length !== 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${blastSheet.channel === "sms" ? "bg-[#F5A524]/12 text-[#F5A524]" : "bg-[#C4B5FD]/12 text-[#C4B5FD]"}`}>
                    {blastSheet.channel.toUpperCase()}
                  </div>
                </div>
                <div className="space-y-3">
                  {blastSheet.channel === "email" && (
                    <input
                      value={blastSubject}
                      onChange={(e) => setBlastSubject(e.target.value)}
                      placeholder="Subject line"
                      className="co-input"
                    />
                  )}
                  <textarea
                    value={blastMessage}
                    onChange={(e) => setBlastMessage(e.target.value)}
                    placeholder={blastSheet.channel === "sms"
                      ? "Type your SMS message… Use {{first_name}} for personalization."
                      : "Type your email message…"}
                    rows={blastSheet.channel === "sms" ? 4 : 6}
                    className="co-input resize-none"
                  />
                  {blastSheet.channel === "sms" && (
                    <p className="text-[11px] text-[#676C7A] text-right">
                      {blastMessage.length}/160 chars
                    </p>
                  )}
                </div>
                <div className="flex gap-2.5 pt-1">
                  <Button variant="secondary" className="flex-1" onClick={() => setBlastSheet(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    className="flex-1"
                    disabled={!blastMessage.trim() || isSendingBlast}
                    onClick={handleSendBlast}
                  >
                    <Send size={15} />
                    {isSendingBlast ? "Sending…" : `Send to ${selectedIds.length}`}
                  </Button>
                </div>
              </motion.div>
            </div>
          </>
        )}

        {showAddSheet && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAddSheet(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            />
            <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center pointer-events-none md:p-4">
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                className="pointer-events-auto w-full max-w-[460px] bg-[#13151B] border-t md:border border-white/[0.1] rounded-t-3xl md:rounded-2xl p-6 space-y-4 shadow-2xl"
              >
                <div className="w-10 h-1 bg-[#2D3140] rounded-full mx-auto md:hidden" />
                <h3 className="text-lg font-bold text-[#F0F1F5]">Add CRM Contact</h3>
                <div className="space-y-3">
                  <input
                    value={newContact.name}
                    onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
                    placeholder="Full Name"
                    className="co-input"
                  />
                  <input
                    value={newContact.phone}
                    onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                    placeholder="Phone Number"
                    className="co-input"
                  />
                  <input
                    value={newContact.email}
                    onChange={(e) => setNewContact({ ...newContact, email: e.target.value })}
                    placeholder="Email Address"
                    className="co-input"
                  />
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      value={newContact.city}
                      onChange={(e) => setNewContact({ ...newContact, city: e.target.value })}
                      placeholder="City"
                      className="co-input"
                    />
                    <select
                      value={newContact.tag}
                      onChange={(e) => setNewContact({ ...newContact, tag: e.target.value })}
                      className="co-input"
                    >
                      <option value="4th Rope">4th Rope</option>
                      <option value="Westside Gunn">Westside Gunn</option>
                      <option value="VIP">VIP</option>
                      <option value="Ringside">Ringside</option>
                    </select>
                  </div>
                </div>
                <div className="flex gap-2.5 pt-2">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => setShowAddSheet(false)}
                  >
                    Cancel
                  </Button>
                  <Button variant="primary" className="flex-1" onClick={handleSaveContact}>
                    Save Contact
                  </Button>
                </div>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </MobileScreen>
  );
}

export function CustomerProfileView({
  customer,
  onBack,
  onUpdateCustomer,
  onSendDirectMessage,
  showToast,
}: {
  customer: Customer;
  onBack: () => void;
  onUpdateCustomer: (c: Customer) => void;
  onSendDirectMessage: (
    customerId: string,
    payload: { channel: "sms" | "email"; subject?: string; message: string },
  ) => Promise<void>;
  showToast: (m: string) => void;
}) {
  const [profileTab, setProfileTab] = useState<"timeline" | "orders" | "profile">("timeline");
  const [notes, setNotes] = useState(customer.staffNotes || "");
  const [tableInput, setTableInput] = useState(customer.tableNumber || "");
  const [composeMode, setComposeMode] = useState<"sms" | "email" | null>(null);
  const [directMsg, setDirectMsg] = useState("");
  const [directSubject, setDirectSubject] = useState("");
  const [isSending, setIsSending] = useState(false);

  const stage = deriveLifecycleStage(customer);
  const stages: NonNullable<Customer["lifecycleStage"]>[] = [
    "Lead",
    "Ticket Buyer",
    "Repeat Fan",
    "VIP",
  ];
  const availableTags = ["VIP", "Ringside", "4th Rope", "Westside Gunn", "Table", "Repeat", "Comp"];

  const timelineItems = useMemo(() => {
    const items: {
      id: string;
      kind: "order" | "sms" | "email";
      title: string;
      detail: string;
      date: string;
      amount?: number;
    }[] = [];
    customer.history.forEach((h, idx) => {
      items.push({
        id: `ord-${idx}`,
        kind: "order",
        title: `Purchased ${h.tickets} ${h.tickets === 1 ? "ticket" : "tickets"} · ${h.eventName}`,
        detail: `$${h.amount.toLocaleString()} order recorded`,
        date: h.date,
        amount: h.amount,
      });
    });
    (customer.commsLog || []).forEach((log) => {
      items.push({
        id: log.id,
        kind: log.channel,
        title: `${log.channel.toUpperCase()} Sent${log.subject ? `: ${log.subject}` : ""}`,
        detail: log.message,
        date: log.sentAt,
      });
    });
    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [customer.history, customer.commsLog]);

  const toggleTag = (tag: string) => {
    const nextTags = customer.tags.includes(tag)
      ? customer.tags.filter((t) => t !== tag)
      : [...customer.tags, tag];
    onUpdateCustomer({ ...customer, tags: nextTags });
    hapticFeedback("light");
  };

  const handleSaveDetails = () => {
    onUpdateCustomer({
      ...customer,
      staffNotes: notes,
      tableNumber: tableInput.trim() || undefined,
    });
    hapticFeedback("success");
    showToast("Customer record saved.");
  };

  const handleSendDirect = async () => {
    if (!directMsg.trim() || !composeMode || isSending) return;
    setIsSending(true);
    try {
      await onSendDirectMessage(customer.id, {
        channel: composeMode,
        subject: composeMode === "email" ? directSubject.trim() || undefined : undefined,
        message: directMsg.trim(),
      });
      hapticFeedback("success");
      showToast(`${composeMode === "sms" ? "SMS" : "Email"} logged & sent to ${customer.name}.`);
      setDirectMsg("");
      setDirectSubject("");
      setComposeMode(null);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <MobileScreen
      header={
        <MobileHeader
          title={customer.name}
          subtitle={`${stage} · ${customer.city || "Buffalo, NY"}`}
          onBack={onBack}
          rightAction={
            <span
              className={`text-[11px] font-semibold ${
                customer.smsOptIn || customer.emailOptIn ? "text-[#34D399]" : "text-[#8C92A0]"
              }`}
            >
              {customer.smsOptIn || customer.emailOptIn
                ? "Marketing opted in"
                : "Transactional only"}
            </span>
          }
        />
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Summary & Outreach Column */}
        <div className="lg:col-span-4 space-y-4">
          {/* Metrics Summary */}
          <div className="grid grid-cols-2 divide-x divide-white/[0.07] bg-[#13151B] border border-white/[0.07] rounded-2xl">
            <div className="p-3.5">
              <p className="text-[11px] text-[#8C92A0]">Lifetime Spend</p>
              <p className="text-2xl font-bold text-[#F5A524] tabular-nums mt-0.5">
                ${customer.ltv.toLocaleString()}
              </p>
            </div>
            <div className="p-3.5">
              <p className="text-[11px] text-[#8C92A0]">Tickets Bought</p>
              <p className="text-2xl font-bold text-[#F0F1F5] tabular-nums mt-0.5">
                {customer.totalTickets}
              </p>
            </div>
          </div>

          {/* Lifecycle Pipeline Selector */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-[#8C92A0] block">Pipeline Stage</span>
            <div className="grid grid-cols-4 lg:grid-cols-2 gap-1 p-1 bg-[#13151B] border border-white/[0.07] rounded-xl">
              {stages.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    onUpdateCustomer({ ...customer, lifecycleStage: st });
                    hapticFeedback("light");
                    showToast(`Moved to ${st} stage.`);
                  }}
                  className={`min-h-[34px] px-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap truncate ${
                    stage === st
                      ? "bg-[#F5A524]/18 text-[#F5A524] border border-[#F5A524]/40"
                      : "text-[#8C92A0] hover:text-[#F0F1F5]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* 1-on-1 Direct Outreach */}
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="primary" onClick={() => setComposeMode("sms")}>
              <MessageSquare size={16} />
              Direct SMS
            </Button>
            <Button variant="secondary" onClick={() => setComposeMode("email")}>
              <Mail size={16} />
              Direct Email
            </Button>
          </div>

          {/* Desktop Quick Contact Card */}
          <Card className="hidden lg:block space-y-2 text-[12px]">
            <p className="text-[11px] font-semibold text-[#8C92A0] uppercase tracking-wider">
              Contact Info
            </p>
            <div className="flex justify-between gap-2">
              <span className="text-[#8C92A0]">Phone</span>
              <span className="text-[#F0F1F5] tabular-nums">{customer.phone}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#8C92A0]">Email</span>
              <span className="text-[#F0F1F5] truncate">{customer.email}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#8C92A0]">Last Show</span>
              <span className="text-[#F0F1F5] truncate">{customer.lastEvent}</span>
            </div>
          </Card>
        </div>

        {/* Right Workspace Column */}
        <div className="lg:col-span-8 space-y-4">
          {/* Record Workspace Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#13151B] border border-white/[0.07] rounded-xl md:max-w-[440px]">
            {[
              { id: "timeline", label: `Activity (${timelineItems.length})` },
              { id: "orders", label: `Orders (${customer.history.length})` },
              { id: "profile", label: "Profile & Tags" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setProfileTab(t.id as "timeline" | "orders" | "profile")}
                className={`min-h-[36px] rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  profileTab === t.id
                    ? "bg-[#232734] text-[#F0F1F5] border border-white/[0.1]"
                    : "text-[#8C92A0] hover:text-[#F0F1F5]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {profileTab === "timeline" && (
            <div className="bg-[#13151B] border border-white/[0.07] rounded-2xl divide-y divide-white/[0.06]">
              {timelineItems.length === 0 ? (
                <div className="py-10 text-center text-sm text-[#8C92A0]">
                  No logged activity yet for this contact.
                </div>
              ) : (
                timelineItems.map((item) => (
                  <div key={item.id} className="p-3.5 md:p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`font-semibold uppercase ${
                          item.kind === "order" ? "text-[#F5A524]" : "text-[#34D399]"
                        }`}
                      >
                        {item.kind === "order" ? "Order" : item.kind}
                      </span>
                      <span className="text-[#676C7A] tabular-nums">{item.date}</span>
                    </div>
                    <p className="text-[13px] font-semibold text-[#F0F1F5]">{item.title}</p>
                    <p className="text-[12px] text-[#9499A6] leading-relaxed">{item.detail}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {profileTab === "orders" && (
            <div className="space-y-2.5">
              {customer.history.length === 0 ? (
                <Card className="py-8 text-center text-sm text-[#8C92A0]">
                  No ticket orders recorded yet.
                </Card>
              ) : (
                customer.history.map((h, i) => (
                  <Card key={i} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-[14px] text-[#F0F1F5] truncate">{h.eventName}</p>
                      <p className="text-[12px] text-[#8C92A0] tabular-nums mt-0.5">
                        {h.date} · {h.tickets} {h.tickets === 1 ? "Ticket" : "Tickets"}
                      </p>
                    </div>
                    <p className="font-bold text-[14px] text-[#F5A524] tabular-nums shrink-0">
                      ${h.amount.toLocaleString()}
                    </p>
                  </Card>
                ))
              )}
            </div>
          )}

          {profileTab === "profile" && (
            <div className="space-y-4">
              <Card className="space-y-3">
                <p className="text-[11px] font-semibold text-[#8C92A0] uppercase tracking-wider">
                  Contact & Preferences
                </p>
                <div className="space-y-2 text-[13px]">
                  <div className="flex justify-between gap-3">
                    <span className="text-[#8C92A0]">Mobile</span>
                    <span className="font-medium tabular-nums text-[#F0F1F5]">
                      {customer.phone}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-[#8C92A0]">Email</span>
                    <span className="font-medium truncate text-[#F0F1F5]">{customer.email}</span>
                  </div>
                  <div className="flex justify-between items-center pt-1.5 border-t border-white/[0.06]">
                    <span className="text-[#8C92A0]">SMS Marketing Opt-In</span>
                    <button
                      type="button"
                      aria-label="Toggle SMS opt-in"
                      onClick={() =>
                        onUpdateCustomer({ ...customer, smsOptIn: !customer.smsOptIn })
                      }
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                        customer.smsOptIn ? "bg-[#34D399]" : "bg-[#2B2F3C]"
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-[#0B0C10] transition-transform ${
                          customer.smsOptIn ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-[#8C92A0]">Email Marketing Opt-In</span>
                    <button
                      type="button"
                      aria-label="Toggle Email opt-in"
                      onClick={() =>
                        onUpdateCustomer({ ...customer, emailOptIn: !customer.emailOptIn })
                      }
                      className={`w-10 h-5 rounded-full p-0.5 transition-colors ${
                        customer.emailOptIn ? "bg-[#34D399]" : "bg-[#2B2F3C]"
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded-full bg-[#0B0C10] transition-transform ${
                          customer.emailOptIn ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </Card>

              <Card className="space-y-3">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#8C92A0] uppercase tracking-wider">
                  <Tag size={13} />
                  CRM Tags
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableTags.map((tag) => {
                    const active = customer.tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleTag(tag)}
                        className={`min-h-[34px] px-3 rounded-lg text-[12px] font-semibold border flex items-center gap-1.5 transition-colors ${
                          active
                            ? "bg-[#F5A524]/18 text-[#F5A524] border-[#F5A524]/50"
                            : "bg-[#171921] text-[#8C92A0] border-white/[0.08]"
                        }`}
                      >
                        {active && <Check size={12} />}
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </Card>

              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#8C92A0] uppercase tracking-wider">
                    VIP Seating & Staff Notes
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveDetails}
                    className="text-[12px] font-semibold text-[#F5A524]"
                  >
                    Save Record
                  </button>
                </div>
                <input
                  value={tableInput}
                  onChange={(e) => setTableInput(e.target.value)}
                  placeholder="Assigned seat / VIP table (optional)"
                  className="co-input py-2.5 text-[13px]"
                />
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="VIP preferences, merch requests, door notes..."
                  className="co-input resize-none text-[13px]"
                />
              </Card>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {composeMode && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setComposeMode(null)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            />
            <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center pointer-events-none md:p-4">
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                className="pointer-events-auto w-full max-w-[480px] bg-[#13151B] border-t md:border border-white/[0.1] rounded-t-3xl md:rounded-2xl p-6 space-y-4 shadow-2xl"
              >
                <div className="w-10 h-1 bg-[#2D3140] rounded-full mx-auto md:hidden" />
                <div>
                  <h3 className="text-lg font-bold text-[#F0F1F5]">
                    {composeMode === "sms"
                      ? `SMS to ${customer.name}`
                      : `Email to ${customer.name}`}
                  </h3>
                  <p className="text-[12px] text-[#8C92A0]">
                    To: {composeMode === "sms" ? customer.phone : customer.email}
                  </p>
                </div>
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                  {[
                    {
                      label: "VIP Door",
                      text: `Hey ${customer.name.split(" ")[0]}, use VIP Lane A when you pull up tonight. Your passes are locked in.`,
                    },
                    {
                      label: "Table Confirm",
                      text: `Confirming your ${customer.tableNumber || "VIP"} table for tonight’s show. Reply if you need bottle service prep.`,
                    },
                    {
                      label: "Presale",
                      text: `Private presale link just went live — reply if you want front row ringside seats held.`,
                    },
                  ].map((snip) => (
                    <button
                      key={snip.label}
                      type="button"
                      onClick={() => setDirectMsg(snip.text)}
                      className="px-2.5 py-1 rounded-lg bg-[#1B1E27] border border-white/[0.08] text-[11px] font-medium text-[#C4C8D4] whitespace-nowrap shrink-0"
                    >
                      {snip.label}
                    </button>
                  ))}
                </div>
                {composeMode === "email" && (
                  <input
                    value={directSubject}
                    onChange={(e) => setDirectSubject(e.target.value)}
                    placeholder="Subject line"
                    className="co-input"
                  />
                )}
                <textarea
                  autoFocus
                  value={directMsg}
                  onChange={(e) => setDirectMsg(e.target.value)}
                  rows={4}
                  placeholder={`Write your ${composeMode.toUpperCase()} message...`}
                  className="co-input resize-none"
                />
                <div className="flex gap-2.5">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => setComposeMode(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="gold"
                    disabled={isSending || !directMsg.trim()}
                    className="flex-1"
                    onClick={handleSendDirect}
                  >
                    <Send size={16} />
                    {isSending ? "Sending..." : "Send Now"}
                  </Button>
                </div>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </MobileScreen>
  );
}
