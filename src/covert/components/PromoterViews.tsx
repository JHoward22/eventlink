// @ts-nocheck -- ported prototype code; strict types pending
import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Copy,
  Database,
  DollarSign,
  Eye,
  Home,
  Layout,
  Lock,
  Megaphone,
  MessageSquare,
  Plus,
  QrCode,
  Scan,
  ScanLine,
  Search,
  Settings,
  ShoppingBag,
  Ticket,
  Trash2,
  Upload,
  User,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { Drawer } from "vaul";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AutomationRule,
  Campaign,
  CancellationRequest,
  CrewMember,
  Customer,
  FanFilter,
  Event,
  EventCategory,
  Notification,
  Order,
  OperationalStatus,
  ProviderState,
  RefundOrderInput,
  PromoCode,
  SecurityConfig,
  ScannerDevice,
  ScannerAssignment,
  TicketRecord,
  AuditEvent,
  AccessInfo,
} from "../types";
import { resolveEventImage } from "../eventAssets";
import {
  Button,
  Card,
  EventImage,
  MOBILE_HEADER_FRAME_CLASS,
  MobileHeader,
  MobileScreen,
  PromoterRailContext,
  hapticFeedback,
} from "./MobileShell";
import { AlertsHubView } from "./AlertsCRMViews";
import { FanListView } from "./FanListView";
import { FanProfileView } from "./FanProfileView";
import { EventDetailView } from "./CustomerViews";
import { OrdersView, ReportsView, SettingsView } from "./EnterpriseViews";
import { FinancesView } from "./FinancesView";
import { TeamAccessView } from "./TeamAccessView";
import { EventEditor } from "./EventEditor";
import type { EventScreenSave } from "../services/TicketingService";
import { IntegrationsView } from "./IntegrationsView";
import { EventTeamPanel } from "./EventTeamPanel";
import { EventDoorPanel } from "./EventDoorPanel";
import { EVENTBRITE_RETURN_KEY } from "../doorOutcome";
import { PlatformAdminView } from "./PlatformAdminView";
import { getTicketingService } from "../services";
import type { DirectMessageInput } from "../domain/contracts";
import { formatDateTime, formatEventWhen } from "../dates";
import {
  backOrReplaceUiHistory,
  pushUiHistory,
  replaceUiHistory,
  uiHistoryEntry,
  uiHistoryScope,
} from "../uiHistory";

const compactMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

export type EventPrimaryTab = "overview" | "analytics" | "orders" | "marketing";
const EVENT_PRIMARY_TABS: EventPrimaryTab[] = ["overview", "analytics", "orders", "marketing"];

type PromoterHistoryView = {
  page: "create-event" | "event-stats" | "customer-profile";
  eventId?: string;
  customerId?: string;
};

type EventManagementHistoryView = {
  eventId: string;
  tab: EventPrimaryTab | "attendees" | "door" | "tickets" | "team";
  page: "event" | "more" | "detail";
  detailPage?: "attendees" | "door" | "tickets" | "team";
};

export function eventTabFromSwipe(
  tab: EventPrimaryTab,
  deltaX: number,
  deltaY: number,
): EventPrimaryTab | null {
  if (Math.abs(deltaX) < 52 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return null;
  const currentIndex = EVENT_PRIMARY_TABS.indexOf(tab);
  const nextIndex = deltaX < 0 ? currentIndex + 1 : currentIndex - 1;
  return EVENT_PRIMARY_TABS[nextIndex] ?? null;
}

export function PromoterLayout({
  activeTab,
  setActiveTab,
  events,
  orders,
  onRefundOrder,
  cancellationRequests,
  refunds,
  onResolveCancellation,
  onCreateEvent,
  onUpdateEvent,
  onSaveEventScreen,
  onUploadFlyer,
  customers,
  onAddCustomer,
  onUpdateCustomer,
  onLoadMoreCustomers,
  tickets,
  campaigns,
  onSendCampaign,
  onDispatchCampaign,
  onDeleteCampaign,
  automations,
  onToggleAutomation,
  onUpdateAutomation,
  onCreateAutomation,
  onDeleteAutomation,
  onBulkCustomers,
  onSendDirectMessage,
  access,
  crew,
  onAddCrew,
  onRemoveCrew,
  notifications,
  onMarkNotificationsRead,
  auditEvents,
  providerState,
  operationalStatus,
  securityConfig,
  onUpdateSecurityConfig,
  onEnterDoorMode,
  onPreviewCustomerStore,
  onResetDemo,
  showToast,
  covertOsBaseUrl,
}: {
  activeTab: string;
  setActiveTab: (t: string) => void;
  events: Event[];
  orders: Order[];
  onRefundOrder: (input: RefundOrderInput) => Promise<{ status: string }>;
  cancellationRequests: CancellationRequest[];
  refunds: import("../types").RefundRecord[];
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  onCreateEvent: (e: Event) => Promise<void>;
  onUpdateEvent: (e: Event) => Promise<void>;
  onDeleteEvent: (id: string) => Promise<void>;
  /** The event screen's save (new and edited events); resolves to the event id. */
  onSaveEventScreen: (input: EventScreenSave) => Promise<string>;
  onUploadFlyer: (image: Blob, eventId: string | null) => Promise<string>;
  customers: Customer[];
  onAddCustomer: (c: Customer) => void;
  onUpdateCustomer: (c: Customer) => void;
  onLoadMoreCustomers: () => Promise<void>;
  tickets: TicketRecord[];
  campaigns: Campaign[];
  onSendCampaign: (c: Campaign) => void;
  onDispatchCampaign: (id: string) => Promise<void>;
  onDeleteCampaign: (id: string) => Promise<void>;
  automations: AutomationRule[];
  onToggleAutomation: (id: string) => Promise<void> | void;
  onUpdateAutomation: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation: (id: string) => Promise<void>;
  onBulkCustomers: (payload: {
    customerIds: string[];
    action: "add-tag" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) => Promise<void>;
  onSendDirectMessage: (customerId: string, message: DirectMessageInput) => Promise<void>;
  access: AccessInfo;
  crew: CrewMember[];
  onAddCrew: (member: { name: string; role: string; phone: string }) => Promise<void>;
  onRemoveCrew: (id: string) => Promise<void>;
  notifications: Notification[];
  onMarkNotificationsRead: () => Promise<void>;
  auditEvents: AuditEvent[];
  providerState: ProviderState;
  operationalStatus: OperationalStatus[];
  securityConfig: { requirePin: boolean };
  onUpdateSecurityConfig: (cfg: Partial<SecurityConfig>) => Promise<void>;
  /** Opens the door scanner (on one event when given its id), inside the app. */
  onEnterDoorMode: (eventId?: string) => void;
  onPreviewCustomerStore: () => void;
  onResetDemo: () => Promise<void>;
  showToast: (m: string) => void;
  covertOsBaseUrl?: string;
}) {
  const [subPage, setSubPage] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [viewingEventId, setViewingEventId] = useState<string | null>(null);
  const [viewingCustomerId, setViewingCustomerId] = useState<string | null>(null);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [eventFilter, setEventFilter] = useState<"Upcoming" | "Past">("Upcoming");
  const [eventQuery, setEventQuery] = useState("");

  const applyPromoterHistory = (view: PromoterHistoryView | null) => {
    setSubPage(view?.page ?? null);
    setViewingEventId(view?.eventId ?? null);
    setViewingCustomerId(view?.customerId ?? null);
    if (view?.page === "create-event") {
      setEditingEvent(
        view.eventId ? events.find((event) => event.id === view.eventId) || null : null,
      );
    } else {
      setEditingEvent(null);
    }
  };

  const openPromoterPage = (view: PromoterHistoryView) => {
    pushUiHistory("promoter", view);
    applyPromoterHistory(view);
  };

  const closePromoterPage = () =>
    backOrReplaceUiHistory("promoter", null, () => applyPromoterHistory(null));

  useEffect(() => {
    const restore = () => {
      const promoterView = uiHistoryEntry<PromoterHistoryView>("promoter");
      if (promoterView) {
        applyPromoterHistory(promoterView);
        return;
      }
      const eventView = uiHistoryEntry<EventManagementHistoryView>("event-management");
      if (eventView) {
        setSubPage("event-stats");
        setViewingEventId(eventView.eventId);
        setViewingCustomerId(null);
        setEditingEvent(null);
        return;
      }
      if (!uiHistoryScope()) applyPromoterHistory(null);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events]);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [overviewRange, setOverviewRange] = useState<"1d" | "7d" | "30d" | "all">("30d");

  const liveEvents = events.filter((e) => !e.isTemplate);
  const overviewChartData = useMemo(() => {
    const now = Date.now();
    if (overviewRange === "1d") {
      return Array.from({ length: 30 }, (_, i) => {
        const dayStart = now - (29 - i) * 86400000;
        const dayEnd = dayStart + 86400000;
        const dayOrders = orders.filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return t >= dayStart && t < dayEnd;
        });
        return {
          name: new Date(dayStart).toLocaleDateString("en-US", {
            month: "numeric",
            day: "numeric",
          }),
          revenue: dayOrders.reduce((s, o) => s + o.total, 0),
          tickets: dayOrders.length,
        };
      });
    }
    if (overviewRange === "7d") {
      return Array.from({ length: 7 }, (_, i) => {
        const dayStart = now - (6 - i) * 86400000;
        const dayEnd = dayStart + 86400000;
        const dayOrders = orders.filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return t >= dayStart && t < dayEnd;
        });
        return {
          name: new Date(dayStart).toLocaleDateString("en-US", { weekday: "short" }),
          revenue: dayOrders.reduce((s, o) => s + o.total, 0),
          tickets: dayOrders.length,
        };
      });
    }
    if (overviewRange === "30d") {
      return Array.from({ length: 4 }, (_, i) => {
        const wkStart = now - (3 - i) * 7 * 86400000;
        const wkEnd = wkStart + 7 * 86400000;
        const wkOrders = orders.filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return t >= wkStart && t < wkEnd;
        });
        return {
          name: `Wk ${i + 1}`,
          revenue: wkOrders.reduce((s, o) => s + o.total, 0),
          tickets: wkOrders.length,
        };
      });
    }
    return liveEvents.slice(0, 6).map((ev) => ({
      name: ev.name.length > 10 ? ev.name.slice(0, 10) + "…" : ev.name,
      revenue: ev.revenue || 0,
      tickets: ev.ticketsSold || 0,
    }));
  }, [orders, liveEvents, overviewRange]);

  const greeting = (() => {
    const h = new Date().getHours();
    return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  })();
  const totalGross = liveEvents.reduce((sum, e) => sum + (e.revenue || 0), 0);
  const totalSold = liveEvents.reduce((sum, e) => sum + (e.ticketsSold || 0), 0);
  const nextEvent =
    liveEvents.find((e) => e.status === "Live" && !e.isPast) ||
    liveEvents.find((e) => !e.isPast) ||
    liveEvents[0];
  const viewingEvent = events.find((e) => e.id === viewingEventId) || null;
  // Back from Eventbrite's sign-in (?eventbrite=connected|error): reopen that event on its Door tab.
  const [eventInitialTab, setEventInitialTab] = useState<"door" | undefined>(undefined);
  const eventbriteReturnHandled = useRef(false);
  useEffect(() => {
    if (eventbriteReturnHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("eventbrite");
    if (!outcome) {
      eventbriteReturnHandled.current = true;
      return;
    }
    const eventId = sessionStorage.getItem(EVENTBRITE_RETURN_KEY);
    if (eventId && !events.some((e) => e.id === eventId)) return; // wait for the events to load
    eventbriteReturnHandled.current = true;
    sessionStorage.removeItem(EVENTBRITE_RETURN_KEY);
    const reason = (params.get("reason") || "").slice(0, 120);
    const code = params.get("code") || "";
    const state = params.get("state") || "";
    // The one-time code leaves the address bar straight away.
    for (const key of ["eventbrite", "reason", "code", "state"]) params.delete(key);
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
    const openDoor = () => {
      if (!eventId) return;
      setEventInitialTab("door");
      openPromoterPage({ page: "event-stats", eventId });
    };
    if (outcome === "callback" && code && state) {
      getTicketingService()
        .completeEventbrite(code, state)
        .then(() => showToast("Eventbrite connected. Choose an Eventbrite event to import."))
        .catch((cause) =>
          showToast(
            `Eventbrite didn't connect: ${cause instanceof Error ? cause.message : "try again"}`,
          ),
        )
        .finally(openDoor);
      return;
    }
    showToast(`Eventbrite didn't connect${reason ? `: ${reason}` : "."}`);
    openDoor();
  }, [events, showToast, openPromoterPage]);
  // Orders › Message buyers and Fans › Message open Campaigns › New with those people (or segment).
  const [campaignPreset, setCampaignPreset] = useState<{
    fanIds?: string[];
    filter?: FanFilter;
    label: string;
    key: number;
  } | null>(null);
  const messageFans = (fanIds: string[], label: string) => {
    setSubPage(null);
    setViewingCustomerId(null);
    setCampaignPreset({ fanIds, label, key: Date.now() });
    setActiveTab("alerts");
  };
  // Managers create the canonical event here with the same wizard as Covert OS.
  const canCreateEvents = access.canManageTeam;
  const openNewEvent = () => {
    openPromoterPage({ page: "create-event" });
  };
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;

  const navItems = [
    { id: "home", label: "Home", icon: Home },
    { id: "events", label: "Events", icon: Calendar },
    { id: "alerts", label: "Campaigns", icon: Megaphone },
    { id: "reports", label: "Reports", icon: BarChart3 },
    ...(access.finance ? [{ id: "finances", label: "Finances", icon: Wallet }] : []),
    { id: "ops", label: "Settings", icon: Settings },
  ];

  // Pages opened from Settings (or Home) get a Back button that returns to where you were.
  const lastTabRef = useRef(activeTab);
  const [previousTab, setPreviousTab] = useState<string | null>(null);
  useEffect(() => {
    if (lastTabRef.current !== activeTab) {
      setPreviousTab(lastTabRef.current);
      lastTabRef.current = activeTab;
    }
  }, [activeTab]);
  const goBack = () => {
    const depth = Number(
      (window.history.state as { covertDepth?: number } | null)?.covertDepth ?? 0,
    );
    if (depth > 0) window.history.back();
    else setActiveTab("ops");
  };

  const navigatePrimary = (tabId: string) => {
    hapticFeedback("light");
    setSubPage(null);
    setActiveTab(tabId);
  };

  const mobileNavItems = navItems.filter((item) =>
    ["home", "events", "alerts", "ops"].includes(item.id),
  );
  const quickActions = [
    ...(canCreateEvents
      ? [
          {
            label: "New event",
            hint: "Details, tickets and settings on one screen",
            icon: Plus,
            run: openNewEvent,
          },
        ]
      : []),
    {
      label: "Door scanner",
      hint: "Open assigned-event check-in",
      icon: Scan,
      run: onEnterDoorMode,
    },
    {
      label: "Reports",
      hint: "Sales, refunds, attendance and exports",
      icon: BarChart3,
      run: () => setActiveTab("reports"),
    },
    ...(access.finance
      ? [
          {
            label: "Finances",
            hint: "Balance, withdraw and refunds",
            icon: Wallet,
            run: () => setActiveTab("finances"),
          },
        ]
      : []),
    {
      label: "Fan preview",
      hint: "Review the public ticket experience",
      icon: Ticket,
      run: onPreviewCustomerStore,
    },
  ];

  const bottomNav = (
    <>
      <nav className="grid grid-cols-5 items-end" aria-label="Ticket operations">
        {mobileNavItems.slice(0, 2).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id && !subPage;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigatePrimary(item.id)}
              className={`min-h-[52px] flex flex-col items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                active ? "text-white" : "text-white/35 hover:text-white/70"
              }`}
            >
              <Icon size={21} className={active ? "text-[#F5A524]" : ""} />
              <span className="text-[10px] font-semibold leading-none">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="Open quick actions"
          aria-expanded={quickActionsOpen}
          onClick={() => {
            hapticFeedback("medium");
            setQuickActionsOpen(true);
          }}
          className="group flex min-h-[52px] flex-col items-center justify-center gap-1"
        >
          <span className="grid size-11 place-items-center rounded-full co-action-gold transition-transform group-active:scale-90">
            <Plus size={22} strokeWidth={2.5} />
          </span>
        </button>
        {mobileNavItems.slice(2).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id && !subPage;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigatePrimary(item.id)}
              className={`min-h-[52px] flex flex-col items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                active ? "text-white" : "text-white/35 hover:text-white/70"
              }`}
            >
              <Icon size={21} className={active ? "text-[#F5A524]" : ""} />
              <span className="text-[10px] font-semibold leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
      <Drawer.Root open={quickActionsOpen} onOpenChange={setQuickActionsOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-black/60 md:hidden" />
          <Drawer.Content
            aria-label="Quick actions"
            className="fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-[1.75rem] border-t border-white/[0.08] bg-[#111111] px-4 pt-5 safe-bottom md:hidden focus:outline-none"
          >
            <div className="mx-auto mb-4 h-[3px] w-10 rounded-full bg-white/20" />
            <div className="mb-5 flex items-center justify-between gap-3">
              <h2 className="text-[20px] font-bold text-white tracking-[-0.02em]">Quick actions</h2>
              <button
                type="button"
                aria-label="Close quick actions"
                onClick={() => setQuickActionsOpen(false)}
                className="grid size-9 place-items-center rounded-full bg-white/[0.08] text-white/70"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 pb-6">
              {quickActions.map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => {
                      setQuickActionsOpen(false);
                      action.run();
                    }}
                    className="flex min-h-[112px] flex-col justify-between rounded-2xl border border-white/[0.07] bg-white/[0.04] p-4 text-left active:bg-white/[0.08] transition-colors"
                  >
                    <span className="grid size-9 place-items-center rounded-xl bg-[#F5A524]/15 text-[#F5A524]">
                      <Icon size={18} />
                    </span>
                    <span>
                      <span className="block text-[14px] font-bold text-white tracking-[-0.01em]">
                        {action.label}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-white/40">
                        {action.hint}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </>
  );

  const tabletRail = (
    <div className="flex flex-col h-full py-4 px-2 justify-between">
      <div className="space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id && !subPage;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigatePrimary(item.id)}
              className={`w-full py-3 px-1 rounded-xl flex flex-col items-center justify-center gap-1.5 transition-all ${
                active
                  ? "bg-white/[0.07] text-white"
                  : "text-white/35 hover:text-white/70 hover:bg-white/[0.04]"
              }`}
            >
              <Icon size={20} className={active ? "text-[#F5A524]" : ""} />
              <span className="text-[10px] font-semibold leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="space-y-2 pt-3 border-t border-white/[0.07]">
        <button
          type="button"
          onClick={() => {
            openPromoterPage({ page: "create-event" });
          }}
          className="w-full py-2.5 rounded-xl co-press co-action-neutral flex flex-col items-center justify-center gap-1"
        >
          <Plus size={18} />
          <span className="text-[10px] font-bold leading-none">New</span>
        </button>
        <button
          type="button"
          onClick={onEnterDoorMode}
          className="w-full py-2.5 rounded-full bg-white/[0.06] border border-white/[0.08] text-[#F5A524] flex flex-col items-center justify-center gap-1"
        >
          <Scan size={18} />
          <span className="text-[10px] font-semibold leading-none">Door</span>
        </button>
      </div>
    </div>
  );

  const desktopSidebar = (
    <div className="flex flex-col h-full p-4 justify-between">
      <div className="space-y-8">
        <div className="flex items-center gap-3 px-1 pt-1">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-[17px] font-black text-primary">
            C
          </div>
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold tracking-[0.08em] text-[#F6F1E7] uppercase">
              Covert
            </p>
            <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[#6F6D68] truncate">
              Ticket Operations
            </p>
          </div>
        </div>

        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !subPage;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigatePrimary(item.id)}
                className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-3 text-[13px] font-semibold transition-all ${
                  active
                    ? "bg-white/[0.07] text-white"
                    : "text-white/40 hover:text-white/80 hover:bg-white/[0.04]"
                }`}
              >
                <Icon size={17} className={active ? "text-[#F5A524]" : ""} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2.5 pt-5 border-t border-white/[0.08]">
        {canCreateEvents && (
          <Button
            variant="primary"
            className="w-full min-h-[42px] text-[13px]"
            onClick={openNewEvent}
          >
            <Plus size={16} />
            New Event
          </Button>
        )}
        <Button
          variant="secondary"
          className="w-full min-h-[40px] text-[12px]"
          onClick={onEnterDoorMode}
        >
          <Scan size={15} className="text-[#F5A524]" />
          Door Scanner
        </Button>
        <Button
          variant="secondary"
          className="w-full min-h-[40px] text-[12px]"
          onClick={onPreviewCustomerStore}
        >
          <Ticket size={15} className="text-primary" />
          Preview Fan Store
        </Button>
      </div>
    </div>
  );

  const renderContent = () => {
    if (subPage === "create-event") {
      // One screen for new and edited events, in demo and production alike.
      return (
        <EventEditor
          key={editingEvent?.id ?? "new"}
          event={
            editingEvent
              ? (events.find((e) => e.id === editingEvent.id) ?? editingEvent)
              : undefined
          }
          canEditBasics={access.canManageTeam}
          onSave={onSaveEventScreen}
          onUploadFlyer={onUploadFlyer}
          onCreated={(eventId) => {
            const created = events.find((e) => e.id === eventId);
            if (created) setEditingEvent(created);
          }}
          onClose={() => {
            closePromoterPage();
          }}
          onDone={(_eventId, saved, created) => {
            setSubPage(null);
            setEditingEvent(null);
            if (created) setActiveTab("events");
            showToast(
              created
                ? `${saved.name} created${saved.status === "Live" ? " and on sale" : " as a draft"}.`
                : saved.status === "Live"
                  ? "Changes saved and live."
                  : "Changes saved.",
            );
          }}
        />
      );
    }

    if (subPage === "event-stats" && viewingEvent) {
      return (
        <EventManagementView
          event={viewingEvent}
          tickets={tickets.filter((t) => t.eventId === viewingEvent.id)}
          orders={orders.filter((o) => o.eventId === viewingEvent.id)}
          customers={customers}
          campaigns={campaigns}
          onSendCampaign={onSendCampaign}
          onDispatchCampaign={onDispatchCampaign}
          onDeleteCampaign={onDeleteCampaign}
          automations={automations}
          onToggleAutomation={onToggleAutomation}
          onUpdateAutomation={onUpdateAutomation}
          onCreateAutomation={onCreateAutomation}
          onDeleteAutomation={onDeleteAutomation}
          crew={crew}
          onUpdateEvent={onUpdateEvent}
          onEditEvent={() => {
            openPromoterPage({ page: "create-event", eventId: viewingEvent.id });
          }}
          onBack={() => {
            setEventInitialTab(undefined);
            closePromoterPage();
          }}
          initialTab={eventInitialTab}
          showToast={showToast}
          cancellationRequests={cancellationRequests.filter((r) => r.eventId === viewingEvent.id)}
          onResolveCancellation={onResolveCancellation}
          onRefundOrder={access.finance ? onRefundOrder : undefined}
          {...(access.canManageTeam
            ? {
                onManageTeam: () => setActiveTab("team"),
                onOpenIntegrations: () => setActiveTab("integrations"),
              }
            : {})}
          covertOsBaseUrl={covertOsBaseUrl}
          onOpenScanner={() => onEnterDoorMode(viewingEvent.id)}
        />
      );
    }

    if (subPage === "customer-profile" && viewingCustomerId) {
      return (
        <FanProfileView
          fanId={viewingCustomerId}
          showToast={showToast}
          onMessage={(fanId, name) => messageFans([fanId], name)}
          onBack={() => {
            closePromoterPage();
          }}
        />
      );
    }

    if (activeTab === "alerts") {
      return (
        <AlertsHubView
          presetAudience={campaignPreset}
          {...(access.canManageTeam
            ? { onOpenIntegrations: () => setActiveTab("integrations") }
            : {})}
          customers={customers}
          events={liveEvents}
          tickets={tickets}
          campaigns={campaigns}
          onSendCampaign={onSendCampaign}
          onDispatchCampaign={onDispatchCampaign}
          onDeleteCampaign={onDeleteCampaign}
          automations={automations}
          onToggleAutomation={onToggleAutomation}
          onUpdateAutomation={onUpdateAutomation}
          onCreateAutomation={onCreateAutomation}
          onDeleteAutomation={onDeleteAutomation}
          showToast={showToast}
          bottomNav={bottomNav}
          {...(previousTab === "ops" ? { onBack: goBack } : {})}
        />
      );
    }

    if (activeTab === "orders") {
      return (
        <OrdersView
          onMessageBuyers={(fanIds, label) => {
            setCampaignPreset({ fanIds, label, key: Date.now() });
            setActiveTab("alerts");
          }}
          orders={orders}
          tickets={tickets}
          cancellationRequests={cancellationRequests}
          refunds={refunds}
          onResolveCancellation={onResolveCancellation}
          onRefundOrder={onRefundOrder}
          canRefund={access.finance}
          bottomNav={bottomNav}
        />
      );
    }

    if (activeTab === "finances") {
      if (!access.finance) {
        return (
          <MobileScreen
            header={<MobileHeader title="Finances" onBack={goBack} />}
            bottomBar={bottomNav}
          >
            <p className="mx-auto max-w-[480px] py-16 text-center text-[14px] text-white/50">
              Ask a manager for full access to see balances, withdraw or refund.
            </p>
          </MobileScreen>
        );
      }
      return (
        <FinancesView
          events={liveEvents}
          orders={orders}
          tickets={tickets}
          cancellationRequests={cancellationRequests}
          onRefundOrder={onRefundOrder}
          onResolveCancellation={onResolveCancellation}
          showToast={showToast}
          bottomNav={bottomNav}
          onBack={goBack}
        />
      );
    }

    if (activeTab === "team" && access.canManageTeam) {
      return (
        <TeamAccessView
          bottomNav={bottomNav}
          onBack={goBack}
          covertOsBaseUrl={covertOsBaseUrl}
          events={liveEvents}
        />
      );
    }

    if (activeTab === "integrations" && access.canManageTeam) {
      return (
        <IntegrationsView bottomNav={bottomNav} onBack={goBack} canManageMoney={access.finance} />
      );
    }

    if (activeTab === "platform" && access.platformAdmin) {
      return <PlatformAdminView showToast={showToast} bottomNav={bottomNav} onBack={goBack} />;
    }

    if (activeTab === "reports") {
      return (
        <ReportsView
          events={liveEvents}
          orders={orders}
          tickets={tickets}
          refunds={refunds}
          auditEvents={auditEvents}
          bottomNav={bottomNav}
          onBack={goBack}
        />
      );
    }

    if (activeTab === "customers") {
      return (
        <FanListView
          onSelectFan={(fanId) => {
            openPromoterPage({ page: "customer-profile", customerId: fanId });
          }}
          onMessageFans={messageFans}
          onMessageSegment={(filter, label) => {
            setCampaignPreset({ filter, label, key: Date.now() });
            setActiveTab("alerts");
          }}
          showToast={showToast}
          bottomNav={bottomNav}
          onBack={goBack}
        />
      );
    }

    if (activeTab === "ops") {
      return (
        <SettingsView
          providerState={providerState}
          automations={automations}
          access={access}
          onViewMessages={() => setActiveTab("alerts")}
          onViewFinances={() => setActiveTab("finances")}
          onViewPlatform={() => setActiveTab("platform")}
          onViewTeam={() => setActiveTab("team")}
          onViewIntegrations={() => setActiveTab("integrations")}
          onResetDemo={onResetDemo}
          onPreviewStore={onPreviewCustomerStore}
          onOpenScanner={onEnterDoorMode}
          onViewReports={() => setActiveTab("reports")}
          onViewCRM={() => setActiveTab("customers")}
          bottomNav={bottomNav}
        />
      );
    }

    if (activeTab === "events") {
      const shownEvents = liveEvents.filter((ev) => {
        const query = eventQuery.trim().toLowerCase();
        const matchesQuery =
          !query ||
          `${ev.name} ${ev.venue} ${ev.city} ${ev.category}`.toLowerCase().includes(query);
        if (!matchesQuery) return false;
        if (eventFilter === "Upcoming") return !ev.isPast && ev.status !== "Ended";
        return ev.isPast || ev.status === "Ended";
      });

      return (
        <MobileScreen
          header={
            <MobileHeader
              title="Events"
              rightAction={
                canCreateEvents ? (
                  <button
                    type="button"
                    aria-label="New Event"
                    onClick={openNewEvent}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl co-press co-action-neutral px-4 text-[13px] font-bold"
                  >
                    <Plus size={16} />
                    <span className="hidden md:inline">New</span>
                  </button>
                ) : undefined
              }
            />
          }
          bottomBar={bottomNav}
        >
          {/* Tablets and computers: a readable column instead of the full page width. */}
          <div className="space-y-4 md:max-w-[960px]">
            {/* Sticky filter bar */}
            <div
              data-mobile-header-lock
              className="sticky top-0 z-10 -mx-4 px-4 pb-3 pt-2 flex flex-col gap-3 bg-black border-b border-white/[0.07]"
            >
              <div className="posh-tab-bar">
                {(["Upcoming", "Past"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setEventFilter(f)}
                    className={eventFilter === f ? "is-active" : ""}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="relative w-full">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
                />
                <input
                  value={eventQuery}
                  onChange={(e) => setEventQuery(e.target.value)}
                  placeholder="Search by name, description, or venue"
                  className="co-input pl-10 text-[14px] rounded-full"
                />
              </div>
            </div>

            {/* Hero event cards */}
            <div className="space-y-3">
              {shownEvents.map((ev) => {
                const isLive = ev.status === "Live" && !ev.isPast;
                return (
                  <div
                    key={ev.id}
                    onClick={() => {
                      openPromoterPage({ page: "event-stats", eventId: ev.id });
                    }}
                    // Phones: picture on top. Tablets and computers: one compact row, picture left.
                    className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform md:flex md:items-stretch"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-[#1A1A1A] md:aspect-auto md:min-h-[132px] md:w-[220px] md:shrink-0">
                      <EventImage
                        src={resolveEventImage(ev.image)}
                        alt={ev.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 space-y-2.5 md:flex md:min-w-0 md:flex-1 md:flex-col md:justify-center">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[17px] font-bold text-white tracking-[-0.02em] leading-tight">
                          {ev.name}
                        </p>
                        <span
                          className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${isLive ? "text-[#56D99F]" : ev.isPast ? "text-white/35" : ev.pausedForReview ? "text-[#F5A524]" : "text-[#C4B5FD]"}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-[#56D99F]" : ev.isPast ? "bg-white/25" : ev.pausedForReview ? "bg-[#F5A524]" : "bg-[#C4B5FD]"}`}
                          />
                          {ev.isPast
                            ? "Past"
                            : ev.status === "Live"
                              ? "Live"
                              : ev.pausedForReview
                                ? "Paused · review"
                                : "Upcoming"}
                        </span>
                      </div>
                      <p className="text-[12px] text-white/65">
                        {formatEventWhen(ev)}
                        {ev.venue ? ` · ${ev.venue}` : ""}
                        {ev.city ? `, ${ev.city}` : ""}
                      </p>
                      <div className="flex items-center gap-6 pt-1 border-t border-white/[0.06]">
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">RSVPs</p>
                          <p className="text-[13px] font-bold tabular-nums text-white">
                            {ev.ticketsSold.toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Tickets Sold</p>
                          <p className="text-[13px] font-bold tabular-nums text-white">
                            {ev.ticketsSold.toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Gross</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#F5A524]">
                            {compactMoney.format(ev.revenue)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Checked In</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#56D99F]">
                            {ev.checkedIn.toLocaleString()}
                          </p>
                        </div>
                        <div className="flex-1" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPromoterPage({ page: "event-stats", eventId: ev.id });
                          }}
                          className="text-[13px] font-semibold text-[#F5A524]"
                        >
                          Manage ›
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {shownEvents.length === 0 && (
              <Card className="py-12 text-center space-y-3">
                <Calendar size={36} className="mx-auto text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  No {eventFilter === "Past" ? "past" : "upcoming"} events.
                </p>
                {canCreateEvents ? (
                  <Button variant="primary" onClick={openNewEvent} className="mx-auto">
                    Create Event
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    A manager creates events here or in Covert OS.
                  </p>
                )}
              </Card>
            )}
          </div>
        </MobileScreen>
      );
    }

    // Default: HOME TAB
    return (
      <MobileScreen
        header={
          <div className={`glass-header ${MOBILE_HEADER_FRAME_CLASS}`}>
            <div className="min-w-0">
              <p className="text-[18px] font-extrabold tracking-[-0.03em] text-white leading-tight">
                Covert Operations
              </p>
              <p className="text-[12px] font-medium text-white/40 mt-0.5">
                {greeting}. {liveEvents.length} event{liveEvents.length !== 1 ? "s" : ""} active.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setIsNotificationsOpen(true);
                  if (unreadNotifs > 0) onMarkNotificationsRead();
                }}
                className={`relative flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full border transition-colors ${
                  unreadNotifs > 0
                    ? "border-white/80 bg-black text-white"
                    : "border-white/70 bg-black text-white/90 hover:border-white hover:text-white"
                }`}
              >
                <Bell size={17} />
                {unreadNotifs > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-[16px] place-items-center rounded-full bg-[#F5A524] px-0.5 text-[9px] font-black text-black">
                    {unreadNotifs}
                  </span>
                )}
              </button>
            </div>
          </div>
        }
        bottomBar={bottomNav}
      >
        <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-12 lg:gap-5">
          {/* Left Column: Next Event Hero + Copy Ticket Link + Desktop Roster */}
          <div className="md:col-span-7 space-y-5">
            {nextEvent &&
              (() => {
                const isLive = nextEvent.status === "Live" && !nextEvent.isPast;
                return (
                  <div
                    onClick={() => {
                      hapticFeedback("medium");
                      openPromoterPage({ page: "event-stats", eventId: nextEvent.id });
                    }}
                    className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-[#1A1A1A]">
                      <EventImage
                        src={resolveEventImage(nextEvent.image)}
                        alt={nextEvent.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[17px] font-bold text-white tracking-[-0.02em] leading-tight">
                          {nextEvent.name}
                        </p>
                        <span
                          className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${isLive ? "text-[#56D99F]" : nextEvent.isPast ? "text-white/35" : "text-[#C4B5FD]"}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-[#56D99F]" : nextEvent.isPast ? "bg-white/25" : "bg-[#C4B5FD]"}`}
                          />
                          {nextEvent.isPast ? "Past" : isLive ? "Live" : "Upcoming"}
                        </span>
                      </div>
                      <p className="text-[12px] text-white/65">
                        {formatEventWhen(nextEvent)}
                        {nextEvent.venue ? ` · ${nextEvent.venue}` : ""}
                        {nextEvent.city ? `, ${nextEvent.city}` : ""}
                      </p>
                      <div className="flex items-center gap-6 pt-1 border-t border-white/[0.06]">
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">RSVPs</p>
                          <p className="text-[13px] font-bold tabular-nums text-white">
                            {nextEvent.ticketsSold.toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Tickets Sold</p>
                          <p className="text-[13px] font-bold tabular-nums text-white">
                            {nextEvent.ticketsSold.toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Gross</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#F5A524]">
                            {compactMoney.format(nextEvent.revenue)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Checked In</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#56D99F]">
                            {nextEvent.checkedIn.toLocaleString()}
                          </p>
                        </div>
                        <div className="flex-1" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPromoterPage({ page: "event-stats", eventId: nextEvent.id });
                          }}
                          className="text-[13px] font-semibold text-[#F5A524]"
                        >
                          Manage ›
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}
          </div>

          {/* Right Column: Quick Actions + Posh Metric Tiles */}
          <div className="md:col-span-5 space-y-5">
            <section className="hidden space-y-3 md:block">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-white/35">
                Quick actions
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  canCreateEvents
                    ? { label: "New Event", icon: Plus, action: openNewEvent }
                    : {
                        label: "Events & tickets",
                        icon: Calendar,
                        action: () => setActiveTab("events"),
                      },
                  { label: "Door Scanner", icon: Scan, action: onEnterDoorMode },
                  { label: "Campaigns", icon: Megaphone, action: () => setActiveTab("alerts") },
                  { label: "Reports", icon: BarChart3, action: () => setActiveTab("reports") },
                ].map(({ label, icon: Icon, action }, i) => (
                  <button
                    key={label}
                    type="button"
                    onClick={action}
                    className="reveal flex min-h-[100px] flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#111111] p-4 text-left transition-colors hover:bg-white/[0.04] active:scale-[0.98]"
                    style={{ "--reveal-i": Math.min(i, 4) } as React.CSSProperties}
                  >
                    <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#F5A524]/12 text-[#F5A524]">
                      <Icon size={18} />
                    </div>
                    <span className="text-[13px] font-semibold text-white">{label}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <div
                data-mobile-header-lock
                className="sticky top-0 z-20 -mx-3 flex min-h-12 items-center gap-3 border-b border-white/[0.07] bg-background px-3 py-2 shadow-[0_8px_18px_rgba(0,0,0,0.28)] sm:-mx-5 sm:px-5 md:static md:mx-0 md:min-h-10 md:border-b-0 md:bg-transparent md:px-0 md:py-0 md:shadow-none"
              >
                <span className="text-[13px] font-bold text-[#F5A524]">Overview</span>
                <div className="flex-1 h-px bg-[#F5A524]/20" />
                <select
                  value={overviewRange}
                  onChange={(e) => setOverviewRange(e.target.value as typeof overviewRange)}
                  className="bg-[#111] border border-white/10 text-[12px] text-white/70 rounded-lg px-2.5 py-1 outline-none cursor-pointer"
                >
                  <option value="1d">Day by day (30d)</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="all">All time</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div
                  className="reveal posh-metric-tile"
                  style={{ "--reveal-i": 1 } as React.CSSProperties}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    Gross
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-[#F5A524] tabular-nums leading-none">
                    {compactMoney.format(totalGross)}
                  </p>
                </div>
                <div
                  className="reveal posh-metric-tile"
                  style={{ "--reveal-i": 2 } as React.CSSProperties}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    Tickets
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-white tabular-nums leading-none">
                    {totalSold.toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("customers")}
                  className="reveal posh-metric-tile text-left hover:bg-white/[0.07] transition-colors rounded-2xl"
                  style={{ "--reveal-i": 3 } as React.CSSProperties}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    Contacts
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-white tabular-nums leading-none">
                    {customers.length}
                  </p>
                </button>
              </div>
              <div className="rounded-2xl bg-[#111111] border border-white/[0.07] p-4">
                <p className="text-[12px] font-semibold text-white/50 mb-3">Revenue Trend</p>
                <ResponsiveContainer width="100%" height={200}>
                  <AreaChart data={overviewChartData}>
                    <defs>
                      <linearGradient id="ovRev" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#F5A524" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#F5A524" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10, fill: "#8C8C8C" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "#8C8C8C" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) => `$${v}`}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#111",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                      formatter={(v: number) => [`$${v.toLocaleString()}`, "Revenue"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#F5A524"
                      strokeWidth={2}
                      fill="url(#ovRev)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="rounded-2xl bg-[#111111] border border-white/[0.07] p-4">
                <p className="text-[12px] font-semibold text-white/50 mb-3">Tickets Sold</p>
                <ResponsiveContainer width="100%" height={200}>
                  <AreaChart data={overviewChartData}>
                    <defs>
                      <linearGradient id="ovTix" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#C4B5FD" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#C4B5FD" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10, fill: "#8C8C8C" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "#8C8C8C" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#111",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                      formatter={(v: number) => [v.toLocaleString(), "Tickets"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="tickets"
                      stroke="#C4B5FD"
                      strokeWidth={2}
                      fill="url(#ovTix)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Desktop Live Feed */}
            <section className="hidden lg:block space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/35">
                  Recent Activity
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsNotificationsOpen(true);
                    if (unreadNotifs > 0) onMarkNotificationsRead();
                  }}
                  className="text-[12px] font-semibold text-[#F5A524]"
                >
                  All
                </button>
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-[#111111] divide-y divide-white/[0.05]">
                {notifications.slice(0, 3).map((n, i) => (
                  <div
                    key={n.id}
                    className="reveal p-3.5 space-y-0.5"
                    style={{ "--reveal-i": Math.min(i, 4) } as React.CSSProperties}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-[#F0F1F5] truncate">{n.title}</span>
                      <span className="text-[11px] text-[#676C7A] shrink-0">{n.timestamp}</span>
                    </div>
                    <p className="text-[12px] text-[#8C92A0] line-clamp-2">{n.message}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* Notifications Drawer */}
        <AnimatePresence>
          {isNotificationsOpen &&
            (() => {
              const now = Date.now();
              const startOfToday = new Date();
              startOfToday.setHours(0, 0, 0, 0);
              const startOfWeek = new Date(now - 7 * 86400000);
              const groups: Array<{ label: string; items: Notification[] }> = [
                { label: "New", items: notifications.filter((n) => !n.isRead) },
                {
                  label: "Today",
                  items: notifications.filter(
                    (n) => n.isRead && new Date(n.timestamp) >= startOfToday,
                  ),
                },
                {
                  label: "This week",
                  items: notifications.filter(
                    (n) =>
                      n.isRead &&
                      new Date(n.timestamp) >= startOfWeek &&
                      new Date(n.timestamp) < startOfToday,
                  ),
                },
                {
                  label: "Earlier",
                  items: notifications.filter(
                    (n) => n.isRead && new Date(n.timestamp) < startOfWeek,
                  ),
                },
              ].filter((g) => g.items.length > 0);
              const typeColor = (t: string) =>
                t === "success"
                  ? "text-[#34D399]"
                  : t === "alert"
                    ? "text-[#F87171]"
                    : "text-[#F5A524]";
              const relTime = (ts: string) => {
                const diff = now - new Date(ts).getTime();
                if (diff < 60000) return "just now";
                if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
                if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
                return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
              };
              return (
                <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
                  <motion.div
                    initial={{ x: "100%" }}
                    animate={{ x: 0 }}
                    exit={{ x: "100%" }}
                    className="w-full max-w-[430px] bg-[#0B0C10] border-l border-white/[0.08] h-full flex flex-col"
                  >
                    <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
                      <h2 className="text-lg font-bold text-[#F0F1F5]">Activity</h2>
                      <button
                        type="button"
                        aria-label="Close notifications"
                        onClick={() => setIsNotificationsOpen(false)}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8C92A0]"
                      >
                        <X size={20} />
                      </button>
                    </div>
                    <div className="overflow-y-auto flex-1 px-5 pb-5">
                      {notifications.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full gap-3 text-center">
                          <Bell size={32} className="text-white/20" />
                          <p className="text-[15px] font-semibold text-white/40">
                            You're all caught up
                          </p>
                          <p className="text-[13px] text-white/25">
                            New sales, refunds, and inventory alerts appear here
                          </p>
                        </div>
                      ) : (
                        groups.map((group) => (
                          <div key={group.label}>
                            <p className="sticky top-0 bg-[#0B0C10] py-2.5 text-[11px] font-bold uppercase tracking-wider text-[#676C7A]">
                              {group.label}
                            </p>
                            <div className="space-y-2 pb-2">
                              {group.items.map((n) => (
                                <Card
                                  key={n.id}
                                  className={`space-y-1 ${!n.isRead ? "border-[#F5A524]/20 bg-[#F5A524]/[0.03]" : ""}`}
                                >
                                  <div className="flex justify-between items-start gap-2">
                                    <span className={`text-[13px] font-bold ${typeColor(n.type)}`}>
                                      {n.title}
                                    </span>
                                    <span className="text-[11px] text-[#676C7A] shrink-0">
                                      {relTime(n.timestamp)}
                                    </span>
                                  </div>
                                  <p className="text-[13px] text-[#8C92A0] leading-relaxed">
                                    {n.message}
                                  </p>
                                </Card>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                </div>
              );
            })()}
        </AnimatePresence>
      </MobileScreen>
    );
  };

  return (
    <PromoterRailContext.Provider
      value={{
        tabletRail,
        desktopSidebar,
        mobileBottomNav: bottomNav,
      }}
    >
      {renderContent()}
    </PromoterRailContext.Provider>
  );
}

// --- Create Event Flow (No AI, Clean Template & Manual Flow) ---

// --- Event Management — 8-tab Posh-identical layout ---

function EventManagementView({
  event,
  tickets,
  orders,
  customers,
  campaigns,
  onSendCampaign,
  onDispatchCampaign,
  onDeleteCampaign,
  automations,
  onToggleAutomation,
  onUpdateAutomation,
  onCreateAutomation,
  onDeleteAutomation,
  onOpenIntegrations,
  covertOsBaseUrl,
  crew,
  onUpdateEvent,
  onEditEvent,
  onBack,
  showToast,
  cancellationRequests,
  onResolveCancellation,
  onRefundOrder,
  onManageTeam,
  onOpenScanner,
  initialTab,
}: {
  event: Event;
  tickets: TicketRecord[];
  orders: Order[];
  customers: Customer[];
  campaigns: Campaign[];
  onSendCampaign: (c: Campaign) => void;
  onDispatchCampaign?: (id: string) => Promise<void>;
  onDeleteCampaign?: (id: string) => Promise<void>;
  automations: AutomationRule[];
  onToggleAutomation: (id: string) => void;
  onUpdateAutomation?: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation?: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation?: (id: string) => Promise<void>;
  crew: CrewMember[];
  onUpdateEvent: (e: Event) => void;
  onEditEvent: () => void;
  onBack: () => void;
  showToast: (m: string) => void;
  cancellationRequests: CancellationRequest[];
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  onRefundOrder?: (input: RefundOrderInput) => Promise<{ status: string }>;
  onManageTeam?: () => void;
  /** Door scanner for this event (managers and admins can always scan). */
  onOpenScanner?: () => void;
  /** Open on this tab (Door, when Eventbrite's sign-in sends the manager back). */
  initialTab?: "door";
  /** Managers: open Settings › Integrations when nothing can send. */
  onOpenIntegrations?: () => void;
  covertOsBaseUrl?: string | undefined;
}) {
  type MgmtTab =
    "overview" | "analytics" | "attendees" | "door" | "tickets" | "orders" | "marketing" | "team";
  type MgmtNavTab = MgmtTab | "more";
  type DetailPage = "attendees" | "door" | "tickets" | "team";
  const savedHistory = uiHistoryEntry<EventManagementHistoryView>("event-management");
  const savedEventHistory = savedHistory?.eventId === event.id ? savedHistory : null;
  const [tab, setTab] = useState<MgmtTab>(savedEventHistory?.tab ?? initialTab ?? "overview");
  const [detailPage, setDetailPage] = useState<DetailPage | null>(
    savedEventHistory?.detailPage ?? initialTab ?? null,
  );
  const [moreOpen, setMoreOpen] = useState(savedEventHistory?.page === "more");

  const applyEventHistory = (view: EventManagementHistoryView) => {
    if (view.eventId !== event.id) return;
    setTab(view.tab);
    setDetailPage(view.page === "detail" ? view.detailPage || null : null);
    setMoreOpen(view.page === "more");
  };

  const eventBaseView = (): EventManagementHistoryView => ({
    eventId: event.id,
    tab: initialTab ?? "overview",
    page: initialTab ? "detail" : "event",
    ...(initialTab ? { detailPage: initialTab } : {}),
  });

  const openEventHistory = (view: EventManagementHistoryView) => {
    pushUiHistory("event-management", view);
    applyEventHistory(view);
  };

  const backEventHistory = (fallback: EventManagementHistoryView, onFallback?: () => void) =>
    backOrReplaceUiHistory("event-management", fallback, (view) => {
      applyEventHistory(view);
      onFallback?.();
    });

  useEffect(() => {
    const existing = uiHistoryEntry<EventManagementHistoryView>("event-management");
    if (!existing || existing.eventId !== event.id)
      replaceUiHistory("event-management", eventBaseView());
    const restore = () => {
      const view = uiHistoryEntry<EventManagementHistoryView>("event-management");
      if (view?.eventId === event.id) applyEventHistory(view);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id]);

  const [newPromo, setNewPromo] = useState({
    code: "",
    value: 10,
    type: "percent" as "percent" | "fixed",
    maxUsage: "",
  });
  const [showPromoForm, setShowPromoForm] = useState(false);

  const [attendeeFilter, setAttendeeFilter] = useState<"all" | "checked-in" | "not-checked-in">(
    "all",
  );
  // Orders › Message buyers: opens Marketing › New with those buyers.
  const [marketingPreset, setMarketingPreset] = useState<{
    fanIds: string[];
    label: string;
    key: number;
  } | null>(null);
  const [attendeeQuery, setAttendeeQuery] = useState("");

  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [guestList, setGuestList] = useState<Array<{ name: string; note: string }>>(() => {
    try {
      return JSON.parse(localStorage.getItem(`guestlist-${event.id}`) ?? "[]");
    } catch {
      return [];
    }
  });
  const [guestDrawerOpen, setGuestDrawerOpen] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestNote, setGuestNote] = useState("");

  const [showFanPreview, setShowFanPreview] = useState(false);

  const totalCapacity = event.tiers.reduce((acc, t) => acc + t.quantity, 0);
  const capPct = totalCapacity > 0 ? Math.round((event.ticketsSold / totalCapacity) * 100) : 0;
  // Conversion: orders out of people who opened the public ticket page (page visits). Unknown until
  // the event's visits are counted (database migration 0085).
  const pageVisits = typeof event.pageVisits === "number" ? event.pageVisits : null;
  const convPct = pageVisits ? Math.min(100, Math.round((orders.length / pageVisits) * 100)) : 0;
  const convLabel = pageVisits ? `${convPct}%` : "—";
  const [publishBusy, setPublishBusy] = useState(false);
  const fanLink = `${window.location.origin}/events/${encodeURIComponent(event.publicSlug || event.id)}`;

  const eventOrders = orders.filter((o) => o.eventId === event.id);
  const chartData = (() => {
    if (eventOrders.length === 0) return [];
    const weekMap = new Map<string, { sales: number; tickets: number }>();
    eventOrders.forEach((o) => {
      const d = new Date(o.createdAt);
      const ws = new Date(d);
      ws.setDate(d.getDate() - d.getDay());
      const key = ws.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const prev = weekMap.get(key) ?? { sales: 0, tickets: 0 };
      weekMap.set(key, {
        sales: prev.sales + o.total,
        tickets: prev.tickets + (o.lineItems?.reduce((sum, item) => sum + item.quantity, 0) || 1),
      });
    });
    return [...weekMap.entries()].slice(-8).map(([name, v]) => ({ name, ...v }));
  })();

  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  // Only this event's buyers (Marketing uses them for sample names in previews).
  const eventCustomers = customers.filter((c) =>
    eventOrders.some(
      (o) =>
        (o.customerId && o.customerId === c.id) || (o.customerEmail && o.customerEmail === c.email),
    ),
  );
  const attendeeCities = (() => {
    const counts = new Map<string, number>();
    eventOrders.forEach((order) => {
      const customer = customers.find(
        (candidate) =>
          (order.customerId && candidate.id === order.customerId) ||
          (order.customerEmail &&
            candidate.email.toLowerCase() === order.customerEmail.toLowerCase()),
      );
      const city = customer?.city?.trim();
      if (!city) return;
      const quantity = order.lineItems.reduce((sum, item) => sum + item.quantity, 0);
      counts.set(city, (counts.get(city) || 0) + quantity);
    });
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([city, count]) => ({ city, count }));
  })();

  const filteredAttendees = tickets.filter((t) => {
    const q = attendeeQuery.trim().toLowerCase();
    const matchesQ =
      !q ||
      t.customerName.toLowerCase().includes(q) ||
      t.tierName.toLowerCase().includes(q) ||
      t.code.toLowerCase().includes(q);
    if (!matchesQ) return false;
    if (attendeeFilter === "checked-in") return t.checkedIn;
    if (attendeeFilter === "not-checked-in") return !t.checkedIn;
    return true;
  });

  const handleAddPromo = () => {
    if (!newPromo.code.trim()) return;
    const maxNum = Number(newPromo.maxUsage);
    const created: PromoCode = {
      id: `pc-${Date.now()}`,
      code: newPromo.code.trim().toUpperCase(),
      discountType: newPromo.type,
      value: Math.max(1, newPromo.value),
      usageCount: 0,
      maxUsage: Number.isFinite(maxNum) && maxNum > 0 ? maxNum : undefined,
    };
    onUpdateEvent({ ...event, promoCodes: [created, ...(event.promoCodes || [])] });
    setNewPromo({ code: "", value: 10, type: "percent", maxUsage: "" });
    setShowPromoForm(false);
    showToast(`Promo code ${created.code} created.`);
  };

  const handleExportCsv = () => {
    const rows = [
      ["Name", "Tier", "Code", "Price Paid", "Checked In", "Admission #"],
      ...tickets.map((t) => [
        `"${t.customerName}"`,
        `"${t.tierName}"`,
        t.code,
        `$${t.pricePaid ?? 0}`,
        t.checkedIn ? "Yes" : "No",
        String(t.admissionNumber ?? ""),
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${event.name.replace(/[^a-z0-9]/gi, "-")}-attendees.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Attendee list exported.");
  };

  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const handleTabTouchStart = (touchEvent: React.TouchEvent<HTMLDivElement>) => {
    const target = touchEvent.target as HTMLElement;
    if (
      target.closest("button, a, input, textarea, select, [role='dialog'], [data-no-tab-swipe]")
    ) {
      swipeStartRef.current = null;
      return;
    }
    const touch = touchEvent.touches[0];
    if (touch) swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };
  const handleTabTouchEnd = (touchEvent: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    const touch = touchEvent.changedTouches[0];
    if (!start || !touch || detailPage) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const nextTab = eventTabFromSwipe(tab as EventPrimaryTab, deltaX, deltaY);
    if (!nextTab) return;
    hapticFeedback("light");
    setTab(nextTab);
  };

  const mgmtTabs: { id: MgmtNavTab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "analytics", label: "Analytics" },
    { id: "orders", label: `Orders (${orders.length})` },
    { id: "marketing", label: "Marketing" },
    { id: "more", label: "More" },
  ];

  return (
    <>
      <MobileScreen
        header={
          detailPage ? (
            <MobileHeader
              title={
                {
                  attendees: "Attendees",
                  door: "Door",
                  tickets: "Tickets",
                  team: "Team",
                }[detailPage]
              }
              subtitle={event.name}
              onBack={() => backEventHistory({ eventId: event.id, tab: "overview", page: "more" })}
            />
          ) : (
            <MobileHeader
              title={event.name}
              onBack={() => backEventHistory(eventBaseView(), onBack)}
              rightAction={
                <div className="flex items-center gap-1.5">
                  {onOpenScanner && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onOpenScanner}
                      aria-label={`Scan tickets for ${event.name}`}
                    >
                      <ScanLine size={15} />
                      Scan
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={onEditEvent}>
                    Edit
                  </Button>
                </div>
              }
            />
          )
        }
      >
        {!detailPage && (
          <>
            {/* Event hero scrolls away naturally so pinning the tabs never changes layout height. */}
            <div className="-mx-4">
              <div className="relative h-[200px] overflow-hidden">
                <EventImage
                  src={resolveEventImage(event.image)}
                  alt={event.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                <div className="absolute bottom-3 left-4 right-4">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-bold mb-1 ${
                      event.status === "Live" && !event.isPast ? "text-[#56D99F]" : "text-white/50"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${event.status === "Live" && !event.isPast ? "bg-[#56D99F]" : "bg-white/30"}`}
                    />
                    {event.isPast ? "Past" : event.status}
                  </span>
                  <h2 className="font-display-title text-2xl font-extrabold text-white leading-tight">
                    {event.name}
                  </h2>
                  {(event.date || event.venue) && (
                    <p className="text-[12px] text-white/50 mt-0.5">
                      {formatEventWhen(event)}
                      {event.venue ? ` · ${event.venue}` : ""}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Sticky horizontal tab bar */}
            <div
              data-mobile-header-lock
              className="sticky top-0 z-10 bg-black -mx-4 px-4 border-b border-white/[0.07]"
            >
              <div className="posh-tab-bar">
                {mgmtTabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (t.id === "more") {
                        openEventHistory({ eventId: event.id, tab, page: "more" });
                        return;
                      }
                      setTab(t.id);
                    }}
                    className={tab === t.id ? "is-active" : ""}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Tab content */}
        <motion.div
          key={detailPage ?? tab}
          initial={{ opacity: 0.68 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className={detailPage ? "space-y-5 pb-8 pt-2" : "touch-pan-y space-y-5 pt-4"}
          onTouchStart={handleTabTouchStart}
          onTouchEnd={handleTabTouchEnd}
        >
          {/* Overview */}
          {tab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="posh-metric-tile">
                  <p className="whitespace-nowrap text-[11px] text-white/40 font-medium">
                    Gross Revenue
                  </p>
                  <p className="text-[22px] font-bold tabular-nums text-[#F5A524] mt-1">
                    {compactMoney.format(event.revenue)}
                  </p>
                </div>
                <div className="posh-metric-tile">
                  <p className="whitespace-nowrap text-[11px] text-white/40 font-medium">
                    Tickets Sold
                  </p>
                  <p className="whitespace-nowrap text-[22px] font-bold tabular-nums text-white mt-1">
                    {event.ticketsSold}{" "}
                    <span className="text-[12px] text-white/35 font-normal">({capPct}%)</span>
                  </p>
                </div>
                <div className="posh-metric-tile">
                  <p className="whitespace-nowrap text-[11px] text-white/40 font-medium">
                    Checked In
                  </p>
                  <p className="text-[22px] font-bold tabular-nums text-white mt-1">
                    {event.checkedIn}
                  </p>
                </div>
                <div className="posh-metric-tile">
                  <p className="whitespace-nowrap text-[11px] text-white/40 font-medium">
                    Conversion
                  </p>
                  <p className="text-[22px] font-bold tabular-nums text-white mt-1">{convLabel}</p>
                </div>
              </div>

              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-white/50">Revenue Pace</span>
                  <BarChart3 size={15} className="text-[#F5A524]" />
                </div>
                {chartData.length === 0 ? (
                  <div className="h-44 flex items-center justify-center">
                    <p className="text-[13px] text-white/30">No sales data yet</p>
                  </div>
                ) : (
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient id="coGoldOv" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#F5A524" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#F5A524" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E1E1E" vertical={false} />
                        <XAxis
                          dataKey="name"
                          stroke="#555"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis hide />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#111",
                            border: "1px solid rgba(255,255,255,0.1)",
                            borderRadius: 10,
                            fontSize: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="sales"
                          stroke="#F5A524"
                          strokeWidth={2.5}
                          fillOpacity={1}
                          fill="url(#coGoldOv)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>

              {recentOrders.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-white/50">Recent Orders</span>
                    <button
                      type="button"
                      onClick={() => setTab("orders")}
                      className="text-[12px] font-semibold text-[#F5A524]"
                    >
                      View all
                    </button>
                  </div>
                  <div className="space-y-2">
                    {recentOrders.map((o) => (
                      <div
                        key={o.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111] px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-white truncate">
                            {o.customerName}
                          </p>
                          <p className="text-[11px] text-white/35 mt-0.5">
                            {formatDateTime(o.createdAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] font-bold tabular-nums text-[#F5A524]">
                            ${o.total}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              o.status === "confirmed"
                                ? "bg-[#56D99F]/12 text-[#56D99F]"
                                : "bg-white/[0.06] text-white/35"
                            }`}
                          >
                            {o.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Analytics */}
          {tab === "analytics" && (
            <div className="space-y-5">
              {/* Top stat cards */}
              <div className="grid grid-cols-2 gap-3">
                <div className="posh-metric-tile">
                  <p className="text-[11px] text-white/40 font-medium">Total orders</p>
                  <p className="text-[28px] font-bold tabular-nums text-white mt-1">
                    {orders.length}
                  </p>
                </div>
                <div className="posh-metric-tile">
                  <p className="text-[11px] text-white/40 font-medium">Conversion rate</p>
                  <p className="text-[28px] font-bold tabular-nums text-white mt-1">{convLabel}</p>
                </div>
              </div>

              {/* Conversion funnel */}
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <p className="text-[13px] font-semibold text-white mb-1">Conversion funnel</p>
                {[
                  {
                    label: "Event page visits",
                    value: pageVisits === null ? "—" : pageVisits.toLocaleString(),
                  },
                  { label: "Conversion rate", value: convLabel },
                  { label: "Orders", value: orders.length },
                  { label: "Tickets sold (net)", value: event.ticketsSold },
                  {
                    label: "Avg tickets per order",
                    value: orders.length > 0 ? (event.ticketsSold / orders.length).toFixed(1) : "0",
                  },
                ].map(({ label, value }) => (
                  <div
                    key={label}
                    className="flex items-center justify-between py-2.5 border-t border-white/[0.05]"
                  >
                    <span className="text-[13px] text-white/60">{label}</span>
                    <span className="text-[13px] font-semibold text-white tabular-nums">
                      {String(value)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Gross tickets sold chart */}
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[13px] font-semibold text-white">
                    Gross tickets sold{" "}
                    <span className="text-white/35 ml-1">{event.ticketsSold}</span>
                  </p>
                </div>
                {chartData.length === 0 ? (
                  <div className="h-32 flex items-center justify-center">
                    <p className="text-[13px] text-white/30">No sales data yet</p>
                  </div>
                ) : (
                  <div className="h-32">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="coGoldArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#F5A524" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#F5A524" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis
                          dataKey="name"
                          stroke="#555"
                          fontSize={10}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis hide />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#111",
                            border: "1px solid rgba(255,255,255,0.1)",
                            borderRadius: 10,
                            fontSize: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="tickets"
                          stroke="#F5A524"
                          strokeWidth={2}
                          fillOpacity={1}
                          fill="url(#coGoldArea)"
                          dot={{ fill: "#F5A524", r: 3 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Tier revenue breakdown pie chart */}
              {event.tiers.length > 0 && (
                <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                  <p className="text-[13px] font-semibold text-white mb-3">Revenue by tier</p>
                  <ResponsiveContainer width="100%" height={180}>
                    <PieChart>
                      <Pie
                        data={event.tiers.map((t, i) => ({
                          name: t.name,
                          value: t.sold * t.price,
                          fill: ["#F5A524", "#56D99F", "#C4B5FD", "#F87171", "#60A5FA"][i % 5],
                        }))}
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={72}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {event.tiers.map((_, i) => (
                          <Cell
                            key={i}
                            fill={["#F5A524", "#56D99F", "#C4B5FD", "#F87171", "#60A5FA"][i % 5]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "#111",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: 10,
                          fontSize: 12,
                        }}
                        formatter={(v: number) => [`$${v.toLocaleString()}`, "Revenue"]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 mt-2">
                    {event.tiers.map((t, i) => (
                      <div key={t.id} className="flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            background: ["#F5A524", "#56D99F", "#C4B5FD", "#F87171", "#60A5FA"][
                              i % 5
                            ],
                          }}
                        />
                        <span className="text-[11px] text-white/50">{t.name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tickets sold by type */}
              <div>
                <p className="text-[12px] font-semibold text-white/40 mb-2">Tickets sold by type</p>
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-white/[0.07] text-[11px] font-bold uppercase tracking-[0.08em] text-white/35">
                      <tr>
                        <th className="px-4 py-2.5">Ticket type</th>
                        <th className="px-3 py-2.5 text-right">Tickets sold</th>
                        <th className="px-4 py-2.5 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {event.tiers.map((tier) => (
                        <tr key={tier.id}>
                          <td className="px-4 py-3 font-semibold text-white">{tier.name}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-white">
                            {tier.sold}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#F5A524] font-bold">
                            {compactMoney.format(tier.sold * tier.price)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tickets scanned by type */}
              <div>
                <p className="text-[12px] font-semibold text-white/40 mb-2">
                  Tickets scanned by type
                </p>
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-white/[0.07] text-[11px] font-bold uppercase tracking-[0.08em] text-white/35">
                      <tr>
                        <th className="px-4 py-2.5">Ticket type</th>
                        <th className="px-3 py-2.5 text-right">Tickets sold</th>
                        <th className="px-4 py-2.5 text-right">Scanned</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {event.tiers.map((tier) => {
                        const tierTix = tickets.filter((t) => t.tierName === tier.name);
                        const scanned = tierTix.filter((t) => t.checkedIn).length;
                        return (
                          <tr key={tier.id}>
                            <td className="px-4 py-3 font-semibold text-white">{tier.name}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-white">
                              {tier.sold}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-[#56D99F] font-bold">
                              {scanned}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Attendee location */}
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <p className="text-[13px] font-semibold text-white mb-3">Attendee location</p>
                {attendeeCities.length ? (
                  <div className="space-y-3">
                    {attendeeCities.map((entry) => {
                      const max = attendeeCities[0]?.count || 1;
                      return (
                        <div key={entry.city} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-3 text-[12px]">
                            <span className="font-medium text-white/70">{entry.city}</span>
                            <span className="tabular-nums text-white/40">{entry.count}</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full bg-[#F5A524]"
                              style={{
                                width: `${Math.max(8, Math.round((entry.count / max) * 100))}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-6 text-center">
                    <p className="text-[13px] text-white/35">
                      No attendee locations for this range yet
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Attendees */}
          {tab === "attendees" && (
            <div className="space-y-3">
              <div className="posh-tab-bar">
                {[
                  { id: "all" as const, label: "All" },
                  { id: "checked-in" as const, label: "Checked In" },
                  { id: "not-checked-in" as const, label: "Not Checked In" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAttendeeFilter(f.id)}
                    className={attendeeFilter === f.id ? "is-active" : ""}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search
                  size={15}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
                />
                <input
                  value={attendeeQuery}
                  onChange={(e) => setAttendeeQuery(e.target.value)}
                  placeholder="Search attendees..."
                  className="co-input pl-10 text-[14px]"
                />
              </div>
              {filteredAttendees.length === 0 ? (
                <Card className="py-10 text-center space-y-2">
                  <Users size={28} className="mx-auto text-white/20" />
                  <p className="text-[13px] text-white/35">No attendees found.</p>
                </Card>
              ) : (
                <div className="space-y-2">
                  {filteredAttendees.map((tk, i) => (
                    <div
                      key={tk.id}
                      className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-[#111] px-4 py-3"
                    >
                      <div className="h-9 w-9 shrink-0 rounded-full bg-[#F5A524]/15 flex items-center justify-center">
                        <span className="text-[12px] font-bold text-[#F5A524]">
                          {tk.customerName.charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-white truncate">
                          {tk.customerName}
                        </p>
                        <p className="text-[11px] text-white/35">
                          {tk.tierName} · #{tk.admissionNumber ?? i + 1}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${
                          tk.checkedIn
                            ? "bg-[#56D99F]/12 text-[#56D99F]"
                            : "bg-white/[0.06] text-white/40"
                        }`}
                      >
                        {tk.checkedIn ? "Scanned" : "Valid"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tickets */}
          {tab === "tickets" && (
            <div className="space-y-6">
              {/* Promo codes */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[15px] font-bold text-white">
                    Promo codes{" "}
                    <span className="text-white/35">{(event.promoCodes || []).length}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowPromoForm(!showPromoForm)}
                    className="flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-white/[0.07] border border-white/10 text-[12px] font-semibold text-white"
                  >
                    <Plus size={13} /> New promo code
                  </button>
                </div>
                {showPromoForm && (
                  <Card className="space-y-3 mb-3">
                    <input
                      value={newPromo.code}
                      onChange={(e) =>
                        setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })
                      }
                      placeholder="Code (e.g. COVERT15)"
                      className="co-input py-2.5"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        min={1}
                        value={newPromo.value}
                        onChange={(e) =>
                          setNewPromo({ ...newPromo, value: Number(e.target.value) })
                        }
                        placeholder="Amount"
                        className="co-input py-2.5 tabular-nums"
                      />
                      <select
                        value={newPromo.type}
                        onChange={(e) =>
                          setNewPromo({ ...newPromo, type: e.target.value as "percent" | "fixed" })
                        }
                        className="co-input py-2.5"
                      >
                        <option value="percent">% Off</option>
                        <option value="fixed">$ Off</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={newPromo.maxUsage}
                        onChange={(e) => setNewPromo({ ...newPromo, maxUsage: e.target.value })}
                        placeholder="Max uses"
                        className="co-input py-2.5 tabular-nums"
                      />
                    </div>
                    <Button variant="primary" className="w-full" onClick={handleAddPromo}>
                      Save Code
                    </Button>
                  </Card>
                )}
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-white/[0.07] text-[11px] font-bold uppercase tracking-[0.08em] text-white/35">
                      <tr>
                        <th className="px-4 py-2.5">Code name</th>
                        <th className="px-3 py-2.5 text-right">Discount</th>
                        <th className="px-3 py-2.5 text-right">Usage</th>
                        <th className="px-4 py-2.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {(event.promoCodes || []).map((pc) => (
                        <tr key={pc.id}>
                          <td className="px-4 py-3 font-mono font-bold text-white">{pc.code}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-white/60">
                            {pc.discountType === "percent" ? `${pc.value}%` : `$${pc.value}`}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-white">
                            {pc.usageCount}
                            {pc.maxUsage ? `/${pc.maxUsage}` : ""}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              aria-label={`Delete ${pc.code}`}
                              onClick={() => {
                                onUpdateEvent({
                                  ...event,
                                  promoCodes: (event.promoCodes || []).filter(
                                    (x) => x.id !== pc.id,
                                  ),
                                });
                                showToast(`Promo ${pc.code} deleted.`);
                              }}
                              className="text-[#F87171] opacity-60 hover:opacity-100"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {(event.promoCodes || []).length === 0 && !showPromoForm && (
                    <div className="py-8 text-center">
                      <p className="text-[13px] text-white/35">No promo codes yet.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Complimentary tickets */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[15px] font-bold text-white">
                    Complimentary tickets <span className="text-white/35">0</span>
                  </span>
                  <button
                    type="button"
                    className="flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-white/[0.07] border border-white/10 text-[12px] font-semibold text-white"
                  >
                    <Plus size={13} /> New recipient
                  </button>
                </div>
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-white/[0.07] text-[11px] font-bold uppercase tracking-[0.08em] text-white/35">
                      <tr>
                        <th className="px-4 py-2.5">Recipient</th>
                        <th className="px-4 py-2.5">Ticket type</th>
                      </tr>
                    </thead>
                  </table>
                  <div className="py-8 text-center">
                    <p className="text-[13px] text-white/35">No complimentary tickets issued.</p>
                  </div>
                </div>
              </div>

              {/* Private guestlist */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[15px] font-bold text-white">
                    Private guestlist <span className="text-white/35">{guestList.length}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setGuestName("");
                      setGuestNote("");
                      setGuestDrawerOpen(true);
                    }}
                    className="flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-white/[0.07] border border-white/10 text-[12px] font-semibold text-white"
                  >
                    <Plus size={13} /> Add guest
                  </button>
                </div>
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111]">
                  {guestList.length === 0 ? (
                    <div className="py-8 text-center">
                      <p className="text-[13px] text-white/35">No guests added.</p>
                    </div>
                  ) : (
                    <table className="w-full text-left text-[13px]">
                      <thead className="border-b border-white/[0.07] text-[11px] font-bold uppercase tracking-[0.08em] text-white/35">
                        <tr>
                          <th className="px-4 py-2.5">Name</th>
                          <th className="px-4 py-2.5">Note</th>
                          <th className="px-4 py-2.5" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {guestList.map((g, i) => (
                          <tr key={i}>
                            <td className="px-4 py-3 font-semibold text-white">{g.name}</td>
                            <td className="px-4 py-3 text-white/40">{g.note || "—"}</td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  const next = guestList.filter((_, j) => j !== i);
                                  setGuestList(next);
                                  try {
                                    localStorage.setItem(
                                      `guestlist-${event.id}`,
                                      JSON.stringify(next),
                                    );
                                  } catch {
                                    /* storage unavailable */
                                  }
                                }}
                                className="text-[11px] text-white/30 hover:text-[#F87171] transition-colors"
                              >
                                Remove
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Add guest drawer */}
              {guestDrawerOpen && (
                <div
                  className="fixed inset-0 z-50 flex items-end justify-center bg-black/60"
                  onClick={() => setGuestDrawerOpen(false)}
                >
                  <div
                    className="w-full max-w-[480px] bg-[#111] rounded-t-2xl p-5 space-y-4"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-bold text-white">Add to guestlist</span>
                      <button
                        type="button"
                        onClick={() => setGuestDrawerOpen(false)}
                        className="text-white/40 hover:text-white transition-colors"
                      >
                        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                          <path
                            d="M14 4L4 14M4 4l10 10"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>
                    </div>
                    <div className="space-y-3">
                      <div>
                        <p className="text-[12px] font-semibold text-white/50 mb-1.5">Name *</p>
                        <input
                          className="co-input text-[14px]"
                          placeholder="Guest name"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          autoFocus
                        />
                      </div>
                      <div>
                        <p className="text-[12px] font-semibold text-white/50 mb-1.5">
                          Note (optional)
                        </p>
                        <input
                          className="co-input text-[14px]"
                          placeholder="e.g. +1, VIP table 4"
                          value={guestNote}
                          onChange={(e) => setGuestNote(e.target.value)}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!guestName.trim()}
                      onClick={() => {
                        if (!guestName.trim()) return;
                        const next = [
                          ...guestList,
                          { name: guestName.trim(), note: guestNote.trim() },
                        ];
                        setGuestList(next);
                        try {
                          localStorage.setItem(`guestlist-${event.id}`, JSON.stringify(next));
                        } catch {
                          /* storage unavailable */
                        }
                        setGuestDrawerOpen(false);
                      }}
                      className="w-full py-3 rounded-xl co-action-neutral text-[14px] font-bold disabled:opacity-40 transition-opacity"
                    >
                      Add to list
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Orders */}
          {tab === "orders" && (
            <div>
              <OrdersView
                embedded
                onMessageBuyers={(fanIds, label) => {
                  setMarketingPreset({ fanIds, label, key: Date.now() });
                  setTab("marketing");
                }}
                orders={orders}
                tickets={tickets}
                cancellationRequests={cancellationRequests}
                onResolveCancellation={onResolveCancellation}
                onRefundOrder={onRefundOrder}
                canRefund={Boolean(onRefundOrder)}
                bottomNav={null}
              />
            </div>
          )}

          {/* Marketing */}
          {tab === "marketing" && (
            <AlertsHubView
              embedded
              lockedEventId={event.id}
              presetAudience={marketingPreset}
              customers={eventCustomers}
              events={[event]}
              campaigns={campaigns}
              onSendCampaign={onSendCampaign}
              onDispatchCampaign={onDispatchCampaign}
              onDeleteCampaign={onDeleteCampaign}
              automations={automations}
              onToggleAutomation={onToggleAutomation}
              onUpdateAutomation={onUpdateAutomation}
              onCreateAutomation={onCreateAutomation}
              onDeleteAutomation={onDeleteAutomation}
              showToast={showToast}
              {...(onOpenIntegrations ? { onOpenIntegrations } : {})}
            />
          )}

          {/* Door: other platforms' guests, scan log, evidence */}
          {tab === "door" && <EventDoorPanel event={event} showToast={showToast} />}

          {/* Team */}
          {tab === "team" && (
            <EventTeamPanel
              event={event}
              tickets={tickets}
              onManageTeam={onManageTeam}
              showToast={showToast}
              covertOsBaseUrl={covertOsBaseUrl}
            />
          )}

          {/* More is a full-screen destination, not tab content. */}
          <AnimatePresence>
            {moreOpen && (
              <motion.div
                initial={{ opacity: 0, x: 28 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 28 }}
                transition={{ duration: 0.22, ease: "easeOut" }}
                className="fixed inset-0 z-[150] flex bg-black"
              >
                <MobileScreen
                  header={
                    <MobileHeader
                      title="More"
                      subtitle={event.name}
                      onBack={() => backEventHistory({ eventId: event.id, tab, page: "event" })}
                    />
                  }
                >
                  <div className="space-y-6 pt-2">
                    <nav className="co-nav-list" aria-label="Event management">
                      <button
                        type="button"
                        onClick={() => {
                          openEventHistory({
                            eventId: event.id,
                            tab: "attendees",
                            page: "detail",
                            detailPage: "attendees",
                          });
                        }}
                        className="co-nav-row"
                      >
                        <span className="min-w-0 flex-1 text-left">
                          <span className="block text-[16px] font-medium text-white">
                            Attendees
                          </span>
                          <span className="block text-[12px] text-white/35">
                            {tickets.length} {tickets.length === 1 ? "guest" : "guests"}
                          </span>
                        </span>
                        <ChevronRight size={17} className="shrink-0 text-white/30" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          openEventHistory({
                            eventId: event.id,
                            tab: "door",
                            page: "detail",
                            detailPage: "door",
                          });
                        }}
                        className="co-nav-row"
                      >
                        <span className="min-w-0 flex-1 text-left">
                          <span className="block text-[16px] font-medium text-white">Door</span>
                          <span className="block text-[12px] text-white/35">
                            Scanner, guest list and entry log
                          </span>
                        </span>
                        <ChevronRight size={17} className="shrink-0 text-white/30" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          openEventHistory({
                            eventId: event.id,
                            tab: "tickets",
                            page: "detail",
                            detailPage: "tickets",
                          });
                        }}
                        className="co-nav-row"
                      >
                        <span className="min-w-0 flex-1 text-left">
                          <span className="block text-[16px] font-medium text-white">Tickets</span>
                          <span className="block text-[12px] text-white/35">
                            Ticket types and promo codes
                          </span>
                        </span>
                        <ChevronRight size={17} className="shrink-0 text-white/30" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          openEventHistory({
                            eventId: event.id,
                            tab: "team",
                            page: "detail",
                            detailPage: "team",
                          });
                        }}
                        className="co-nav-row"
                      >
                        <span className="min-w-0 flex-1 text-left">
                          <span className="block text-[16px] font-medium text-white">Team</span>
                          <span className="block text-[12px] text-white/35">
                            Event access and door crew
                          </span>
                        </span>
                        <ChevronRight size={17} className="shrink-0 text-white/30" />
                      </button>
                    </nav>

                    <section className="space-y-4" aria-label="Event settings">
                      <div className="rounded-2xl bg-[#111] p-4 flex items-center justify-between gap-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)]">
                        <div>
                          <p className="text-[14px] font-bold text-white">
                            {event.status === "Live"
                              ? "Published"
                              : event.pausedForReview
                                ? "Paused"
                                : "Draft"}
                          </p>
                          <p className="text-[12px] text-white/40 mt-0.5">
                            {event.status === "Live"
                              ? "Visible to ticket buyers"
                              : event.pausedForReview
                                ? "The date, time or venue changed in Covert OS. Review it, then publish again."
                                : "Hidden from public"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={publishBusy}
                          onClick={async () => {
                            // Wait for the save: the label flips only once the change is really saved.
                            const next = event.status === "Live" ? "Draft" : "Live";
                            setPublishBusy(true);
                            try {
                              await onUpdateEvent({ ...event, status: next });
                              hapticFeedback("success");
                              showToast(
                                next === "Live"
                                  ? "Published. Tickets are on sale."
                                  : "Unpublished. The ticket page is hidden from fans.",
                              );
                            } catch (error) {
                              hapticFeedback("error");
                              showToast(
                                error instanceof Error
                                  ? error.message
                                  : "Couldn't change the event. Try again.",
                              );
                            } finally {
                              setPublishBusy(false);
                            }
                          }}
                          className={`min-h-[38px] rounded-xl px-5 text-[13px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors hover:bg-white/[0.12] disabled:opacity-60 co-press ${
                            event.status === "Live"
                              ? "border border-white/15 bg-transparent"
                              : "border-0 bg-white/[0.08]"
                          }`}
                        >
                          {publishBusy
                            ? "Saving…"
                            : event.status === "Live"
                              ? "Unpublish"
                              : "Publish"}
                        </button>
                      </div>

                      <nav className="co-nav-list" aria-label="Event actions">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(fanLink);
                            hapticFeedback("success");
                            showToast("Ticket link copied!");
                          }}
                          className="co-nav-row"
                        >
                          <div>
                            <p className="text-[14px] font-semibold text-white text-left">
                              Copy Ticket Link
                            </p>
                            <p className="text-[11px] text-white/35 mt-0.5 text-left font-mono break-all">
                              {event.publicSlug || `/?event=${event.id}`}
                            </p>
                          </div>
                          <ChevronRight size={17} className="shrink-0 text-white/30" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowFanPreview(true)}
                          className="co-nav-row"
                        >
                          <div>
                            <p className="text-[14px] font-semibold text-white text-left">
                              View Event Page
                            </p>
                            <p className="text-[12px] text-white/35 mt-0.5 text-left">
                              Preview the fan-facing ticket store
                            </p>
                          </div>
                          <ChevronRight size={17} className="shrink-0 text-white/30" />
                        </button>

                        <button type="button" onClick={onEditEvent} className="co-nav-row">
                          <p className="text-[14px] font-semibold text-white">Edit Event Details</p>
                          <ChevronRight size={16} className="text-white/35" />
                        </button>

                        <button type="button" onClick={handleExportCsv} className="co-nav-row">
                          <p className="text-[14px] font-semibold text-white">
                            Export Attendee List
                          </p>
                          <ChevronRight size={16} className="text-white/35" />
                        </button>
                      </nav>

                      {!showCancelConfirm ? (
                        <button
                          type="button"
                          onClick={() => setShowCancelConfirm(true)}
                          className="w-full flex items-center justify-between gap-3 rounded-2xl border border-[#F87171]/20 bg-[#F87171]/[0.05] p-4"
                        >
                          <p className="text-[14px] font-semibold text-[#F87171]">Cancel Event</p>
                          <ChevronRight size={16} className="text-[#F87171]/50" />
                        </button>
                      ) : (
                        <Card className="space-y-3">
                          <p className="text-[13px] font-semibold text-white">
                            Cancel "{event.name}"?
                          </p>
                          <p className="text-[12px] text-white/50">
                            This marks the event as ended. Issued tickets are unaffected.
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setShowCancelConfirm(false)}
                              className="flex-1 min-h-[40px] rounded-xl co-press bg-white/[0.07] text-[13px] font-semibold text-white"
                            >
                              Keep
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateEvent({ ...event, status: "Ended" });
                                showToast("Event cancelled.");
                                setShowCancelConfirm(false);
                              }}
                              className="flex-1 min-h-[40px] rounded-xl co-press bg-[#F87171]/20 text-[13px] font-semibold text-[#F87171]"
                            >
                              Cancel Event
                            </button>
                          </div>
                        </Card>
                      )}
                    </section>
                  </div>
                </MobileScreen>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </MobileScreen>

      {/* Fan-facing event page preview overlay */}
      <AnimatePresence>
        {showFanPreview && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="fixed inset-0 z-[200] bg-black flex flex-col"
          >
            {/* Preview banner */}
            <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-2.5 bg-[#F5A524]/10 border-b border-[#F5A524]/20">
              <div className="flex items-center gap-2">
                <Eye size={14} className="text-[#F5A524]" />
                <span className="text-[12px] font-semibold text-[#F5A524]">
                  Fan Preview — purchase disabled
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowFanPreview(false)}
                className="flex items-center justify-center min-h-[30px] min-w-[30px] rounded-full bg-white/[0.08] text-white/60 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <EventDetailView
                event={event}
                showToast={(m) => showToast(m)}
                onBack={() => setShowFanPreview(false)}
                onSelectTier={() => showToast("Purchase disabled in preview.")}
                onRequestVipTable={async () => {
                  showToast("Purchase disabled in preview.");
                }}
                onUnlockEvent={async () => {
                  showToast("Purchase disabled in preview.");
                }}
                userProfile={null}
                onQuickRSVP={() => showToast("Purchase disabled in preview.")}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
