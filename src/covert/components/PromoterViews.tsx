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
  Event,
  EventCategory,
  Notification,
  Order,
  OperationalStatus,
  AudienceDefinition,
  ProviderState,
  RefundOrderInput,
  PromoCode,
  SecurityConfig,
  ScannerDevice,
  ScannerAssignment,
  TicketRecord,
  AuditEvent,
  AccessInfo,
  TeamMember,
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
import { AlertsHubView, CRMView, CustomerProfileView } from "./AlertsCRMViews";
import { EventDetailView } from "./CustomerViews";
import { OrdersView, ReportsView, SettingsView } from "./EnterpriseViews";
import { AudiencePicker } from "./AudiencePicker";
import { MessageComposer } from "./MessageComposer";
import { FinancesView } from "./FinancesView";
import { TeamAccessView } from "./TeamAccessView";
import { NewEventWizard } from "./NewEventWizard";
import { IntegrationsView } from "./IntegrationsView";
import { PlatformAdminView } from "./PlatformAdminView";
import { audienceLabel } from "../messaging";
import { getTicketingService } from "../services";
import type { DirectMessageInput } from "../domain/contracts";

const compactMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

const eventDateParts = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return { month: "TBD", day: "--", label: "Date TBC" };
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return {
    month: new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" })
      .format(date)
      .toUpperCase(),
    day: new Intl.DateTimeFormat("en-US", { day: "2-digit", timeZone: "UTC" }).format(date),
    label: new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(date),
  };
};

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
  onOpenTicketSetup,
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
  onOpenTicketSetup: (eventId: string) => void;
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
  onEnterDoorMode: () => void;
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
          name: new Date(dayStart).toLocaleDateString("en-US", { month: "numeric", day: "numeric" }),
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

  const greeting = (() => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; })();
  const totalGross = liveEvents.reduce((sum, e) => sum + (e.revenue || 0), 0);
  const totalSold = liveEvents.reduce((sum, e) => sum + (e.ticketsSold || 0), 0);
  const nextEvent =
    liveEvents.find((e) => e.status === "Live" && !e.isPast) ||
    liveEvents.find((e) => !e.isPast) ||
    liveEvents[0];
  const viewingEvent = events.find((e) => e.id === viewingEventId) || null;
  const viewingCustomer = customers.find((c) => c.id === viewingCustomerId) || null;
  const productionMode = providerState.dataMode === "supabase";
  // Managers create the canonical event here with the same wizard as Covert OS.
  const canCreateEvents = !productionMode || access.canManageTeam;
  const openNewEvent = () => {
    setEditingEvent(null);
    setSubPage("create-event");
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
    const depth = Number((window.history.state as { covertDepth?: number } | null)?.covertDepth ?? 0);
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
            hint: productionMode ? "Same wizard as Covert OS" : "Create a demo event",
            icon: Plus,
            run: openNewEvent,
          },
        ]
      : []),
    ...(productionMode
      ? [
          {
            label: "Event setup",
            hint: "Configure the next event's products",
            icon: Calendar,
            run: () => {
              if (nextEvent) onOpenTicketSetup(nextEvent.id);
              else setActiveTab("events");
            },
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
          <span className="grid size-11 place-items-center rounded-full bg-[#F5A524] text-black shadow-[0_6px_20px_rgba(245,165,36,0.38)] transition-transform group-active:scale-90">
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
            setEditingEvent(null);
            setSubPage("create-event");
          }}
          className="w-full py-2.5 rounded-full bg-[#F5A524] text-black flex flex-col items-center justify-center gap-1"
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

        {!productionMode && (
          <div className="space-y-1 pt-4 border-t border-white/[0.07]">
            <p className="px-3 pb-1 text-[11px] font-semibold text-[#676C7A] uppercase tracking-wider">
              Quick Tools
            </p>
            <button
              type="button"
              onClick={() => setSubPage("team-management")}
              className={`w-full min-h-[38px] px-3 rounded-xl flex items-center gap-2.5 text-[13px] font-medium transition-colors ${
                subPage === "team-management"
                  ? "bg-[#1B1E27] text-[#F0F1F5]"
                  : "text-[#8C92A0] hover:text-[#F0F1F5] hover:bg-white/[0.03]"
              }`}
            >
              <MessageSquare size={16} />
              Crew & Staff Chat
            </button>
          </div>
        )}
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
      // New events use the Covert OS wizard (demo mode too); the old editor only edits demo events.
      if (!editingEvent) {
        return (
          <NewEventWizard
            covertOsBaseUrl={covertOsBaseUrl}
            onCancel={() => setSubPage(null)}
            onCreated={(eventId, setUpTickets, name) => {
              setSubPage(null);
              if (setUpTickets) onOpenTicketSetup(eventId);
              else setActiveTab("events");
              showToast(`${name || "Event"} created.${productionMode ? " It's in Covert OS too." : ""}`);
            }}
          />
        );
      }
      return (
        <CreateEventFlow
          events={events}
          initialData={editingEvent || undefined}
          onCancel={() => {
            setSubPage(null);
            setEditingEvent(null);
          }}
          onPublish={async (savedEvent) => {
            if (editingEvent) {
              await onUpdateEvent(savedEvent);
              showToast("Event updated.");
            } else {
              await onCreateEvent(savedEvent);
              showToast(savedEvent.status === "Live" ? "Event published live!" : "Draft saved.");
            }
            setSubPage(null);
            setEditingEvent(null);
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
            if (productionMode) onOpenTicketSetup(viewingEvent.id);
            else {
              setEditingEvent(viewingEvent);
              setSubPage("create-event");
            }
          }}
          onBack={() => {
            setSubPage(null);
            setViewingEventId(null);
          }}
          showToast={showToast}
          productionMode={productionMode}
          cancellationRequests={cancellationRequests.filter((r) => r.eventId === viewingEvent.id)}
          onResolveCancellation={onResolveCancellation}
          onRefundOrder={access.finance ? onRefundOrder : undefined}
          {...(access.canManageTeam ? { onManageTeam: () => setActiveTab("team") } : {})}
        />
      );
    }

    if (subPage === "customer-profile" && viewingCustomer) {
      return (
        <CustomerProfileView
          customer={viewingCustomer}
          onUpdateCustomer={onUpdateCustomer}
          onSendDirectMessage={onSendDirectMessage}
          showToast={showToast}
          onBack={() => {
            setSubPage(null);
            setViewingCustomerId(null);
          }}
        />
      );
    }

    if (subPage === "team-management") {
      return (
        <TeamManagementView
          crew={crew}
          onAddCrew={onAddCrew}
          onRemoveCrew={onRemoveCrew}
          showToast={showToast}
          onBack={() => setSubPage(null)}
        />
      );
    }

    if (activeTab === "alerts") {
      return (
        <AlertsHubView
          {...(access.canManageTeam ? { onOpenIntegrations: () => setActiveTab("integrations") } : {})}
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
          <MobileScreen header={<MobileHeader title="Finances" onBack={goBack} />} bottomBar={bottomNav}>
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
      return <IntegrationsView bottomNav={bottomNav} onBack={goBack} canManageMoney={access.finance} />;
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
        <CRMView
          customers={customers}
          onSelectCustomer={(c) => {
            setViewingCustomerId(c.id);
            setSubPage("customer-profile");
          }}
          onAddCustomer={onAddCustomer}
          onLoadMore={onLoadMoreCustomers}
          onBulkAction={onBulkCustomers}
          onSendCampaign={onSendCampaign}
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
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-full bg-[#F5A524] px-4 text-[13px] font-bold text-black"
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
              <div className="posh-segment">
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
                <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35" />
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
                const date = eventDateParts(ev.date);
                const isLive = ev.status === "Live" && !ev.isPast;
                return (
                  <div
                    key={ev.id}
                    onClick={() => { setViewingEventId(ev.id); setSubPage("event-stats"); }}
                    // Phones: picture on top. Tablets and computers: one compact row, picture left.
                    className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform md:flex md:items-stretch"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-[#1A1A1A] md:aspect-auto md:min-h-[132px] md:w-[220px] md:shrink-0">
                      <EventImage src={resolveEventImage(ev.image)} alt={ev.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="p-4 space-y-2.5 md:flex md:min-w-0 md:flex-1 md:flex-col md:justify-center">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[17px] font-bold text-white tracking-[-0.02em] leading-tight">
                          {ev.name}
                        </p>
                        <span className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${isLive ? "text-[#56D99F]" : ev.isPast ? "text-white/35" : ev.pausedForReview ? "text-[#F5A524]" : "text-[#C4B5FD]"}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-[#56D99F]" : ev.isPast ? "bg-white/25" : ev.pausedForReview ? "bg-[#F5A524]" : "bg-[#C4B5FD]"}`} />
                          {ev.isPast ? "Past" : ev.status === "Live" ? "Live" : ev.pausedForReview ? "Paused · review" : "Upcoming"}
                        </span>
                      </div>
                      <p className="text-[12px] text-white/65">
                        {date.label}{ev.venue ? ` · ${ev.venue}` : ""}{ev.city ? `, ${ev.city}` : ""}
                      </p>
                      <div className="flex items-center gap-6 pt-1 border-t border-white/[0.06]">
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">RSVPs</p>
                          <p className="text-[13px] font-bold tabular-nums text-white">{ev.ticketsSold.toLocaleString()}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Tickets Sold</p>
                          <p className="text-[13px] font-bold tabular-nums text-white">{ev.ticketsSold.toLocaleString()}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Gross</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#F5A524]">{compactMoney.format(ev.revenue)}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-white/35 font-medium">Checked In</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#56D99F]">{ev.checkedIn.toLocaleString()}</p>
                        </div>
                        <div className="flex-1" />
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setViewingEventId(ev.id); setSubPage("event-stats"); }}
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
                  <p className="text-xs text-muted-foreground">A manager creates events here or in Covert OS.</p>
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
                    ? "border-[#F5A524]/40 bg-[#F5A524]/10 text-[#F5A524]"
                    : "border-white/10 bg-white/[0.05] text-white/50 hover:text-white/80"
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
            {nextEvent && (() => {
              const date = eventDateParts(nextEvent.date);
              const isLive = nextEvent.status === "Live" && !nextEvent.isPast;
              return (
                <div
                  onClick={() => { hapticFeedback("medium"); setViewingEventId(nextEvent.id); setSubPage("event-stats"); }}
                  className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform"
                >
                  <div className="aspect-video w-full overflow-hidden bg-[#1A1A1A]">
                    <EventImage src={resolveEventImage(nextEvent.image)} alt={nextEvent.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[17px] font-bold text-white tracking-[-0.02em] leading-tight">{nextEvent.name}</p>
                      <span className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${isLive ? "text-[#56D99F]" : nextEvent.isPast ? "text-white/35" : "text-[#C4B5FD]"}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-[#56D99F]" : nextEvent.isPast ? "bg-white/25" : "bg-[#C4B5FD]"}`} />
                        {nextEvent.isPast ? "Past" : isLive ? "Live" : "Upcoming"}
                      </span>
                    </div>
                    <p className="text-[12px] text-white/65">
                      {date.label}{nextEvent.venue ? ` · ${nextEvent.venue}` : ""}{nextEvent.city ? `, ${nextEvent.city}` : ""}
                    </p>
                    <div className="flex items-center gap-6 pt-1 border-t border-white/[0.06]">
                      <div>
                        <p className="text-[10px] text-white/35 font-medium">RSVPs</p>
                        <p className="text-[13px] font-bold tabular-nums text-white">{nextEvent.ticketsSold.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-white/35 font-medium">Tickets Sold</p>
                        <p className="text-[13px] font-bold tabular-nums text-white">{nextEvent.ticketsSold.toLocaleString()}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-white/35 font-medium">Gross</p>
                        <p className="text-[13px] font-bold tabular-nums text-[#F5A524]">{compactMoney.format(nextEvent.revenue)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-white/35 font-medium">Checked In</p>
                        <p className="text-[13px] font-bold tabular-nums text-[#56D99F]">{nextEvent.checkedIn.toLocaleString()}</p>
                      </div>
                      <div className="flex-1" />
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setViewingEventId(nextEvent.id); setSubPage("event-stats"); }}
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
                    : { label: "Events & tickets", icon: Calendar, action: () => setActiveTab("events") },
                  { label: "Door Scanner", icon: Scan, action: onEnterDoorMode },
                  { label: productionMode ? "Orders" : "Campaigns", icon: productionMode ? ShoppingBag : Megaphone, action: () => setActiveTab(productionMode ? "orders" : "alerts") },
                  { label: "Reports", icon: BarChart3, action: () => setActiveTab("reports") },
                ].map(({ label, icon: Icon, action }, i) => (
                  <button
                    key={label}
                    type="button"
                    onClick={action}
                    className="reveal flex min-h-[100px] flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#111111] p-4 text-left transition-colors hover:bg-white/[0.04] active:scale-[0.98]" style={{ "--reveal-i": Math.min(i, 4) } as React.CSSProperties}>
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
                  className="reveal posh-metric-tile" style={{ "--reveal-i": 1 } as React.CSSProperties}>
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    {productionMode ? "Gross" : "Demo gross"}
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-[#F5A524] tabular-nums leading-none">
                    {compactMoney.format(totalGross)}
                  </p>
                </div>
                <div
                  className="reveal posh-metric-tile" style={{ "--reveal-i": 2 } as React.CSSProperties}>
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">Tickets</p>
                  <p className="mt-2 text-[18px] font-bold text-white tabular-nums leading-none">
                    {totalSold.toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab(productionMode ? "orders" : "customers")}
                  className="reveal posh-metric-tile text-left hover:bg-white/[0.07] transition-colors rounded-2xl"
                  style={{ "--reveal-i": 3 } as React.CSSProperties}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    {productionMode ? "Orders" : "Contacts"}
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-white tabular-nums leading-none">
                    {productionMode ? orders.length : customers.length}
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
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#8C8C8C" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#8C8C8C" }} axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${v}`} />
                    <Tooltip
                      contentStyle={{ background: "#111", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                      formatter={(v: number) => [`$${v.toLocaleString()}`, "Revenue"]}
                    />
                    <Area type="monotone" dataKey="revenue" stroke="#F5A524" strokeWidth={2} fill="url(#ovRev)" />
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
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#8C8C8C" }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "#8C8C8C" }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ background: "#111", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, fontSize: 12 }}
                      formatter={(v: number) => [v.toLocaleString(), "Tickets"]}
                    />
                    <Area type="monotone" dataKey="tickets" stroke="#C4B5FD" strokeWidth={2} fill="url(#ovTix)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Desktop Live Feed */}
            <section className="hidden lg:block space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/35">Recent Activity</span>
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
                    className="reveal p-3.5 space-y-0.5" style={{ "--reveal-i": Math.min(i, 4) } as React.CSSProperties}>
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
          {isNotificationsOpen && (() => {
            const now = Date.now();
            const startOfToday = new Date(); startOfToday.setHours(0,0,0,0);
            const startOfWeek = new Date(now - 7 * 86400000);
            const groups: Array<{ label: string; items: Notification[] }> = [
              { label: "New", items: notifications.filter((n) => !n.isRead) },
              { label: "Today", items: notifications.filter((n) => n.isRead && new Date(n.timestamp) >= startOfToday) },
              { label: "This week", items: notifications.filter((n) => n.isRead && new Date(n.timestamp) >= startOfWeek && new Date(n.timestamp) < startOfToday) },
              { label: "Earlier", items: notifications.filter((n) => n.isRead && new Date(n.timestamp) < startOfWeek) },
            ].filter((g) => g.items.length > 0);
            const typeColor = (t: string) => t === "success" ? "text-[#34D399]" : t === "alert" ? "text-[#F87171]" : "text-[#F5A524]";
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
                        <p className="text-[15px] font-semibold text-white/40">You're all caught up</p>
                        <p className="text-[13px] text-white/25">New sales, refunds, and inventory alerts appear here</p>
                      </div>
                    ) : (
                      groups.map((group) => (
                        <div key={group.label}>
                          <p className="sticky top-0 bg-[#0B0C10] py-2.5 text-[11px] font-bold uppercase tracking-wider text-[#676C7A]">{group.label}</p>
                          <div className="space-y-2 pb-2">
                            {group.items.map((n) => (
                              <Card key={n.id} className={`space-y-1 ${!n.isRead ? "border-[#F5A524]/20 bg-[#F5A524]/[0.03]" : ""}`}>
                                <div className="flex justify-between items-start gap-2">
                                  <span className={`text-[13px] font-bold ${typeColor(n.type)}`}>{n.title}</span>
                                  <span className="text-[11px] text-[#676C7A] shrink-0">{relTime(n.timestamp)}</span>
                                </div>
                                <p className="text-[13px] text-[#8C92A0] leading-relaxed">{n.message}</p>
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

function CreateEventFlow({
  onCancel,
  onPublish,
  initialData,
  events,
}: {
  onCancel: () => void;
  onPublish: (e: Event) => Promise<void>;
  initialData?: Event;
  events: Event[];
}) {
  const [step, setStep] = useState(initialData ? 1 : 0);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formData, setFormData] = useState({
    name: initialData?.name || "",
    category: (initialData?.category || "4th Rope Wrestling") as EventCategory,
    venue: initialData?.venue || "",
    city: initialData?.city || "Buffalo, NY",
    date: initialData?.date || "2026-12-28",
    time: initialData?.time || "20:00",
    description: initialData?.description || "",
    image: initialData?.image || "fourthRopeArena",
    status: (initialData?.status || "Live") as "Draft" | "Live" | "Ended",
    tableDeposit: initialData?.tableDeposit || 0,
    tableNotes: initialData?.tableNotes || "",
    isRSVPOnly: initialData?.isRSVPOnly || false,
    requiredFields: initialData?.requiredFields || (["email", "phone"] as ("email" | "phone")[]),
    showOnExplore: true,
    passwordProtected: false,
    requireApproval: false,
    allowTransfers: true,
    limitCapacity: false,
    tiers: initialData?.tiers || [
      {
        id: "t1",
        name: "General Admission",
        price: 45,
        quantity: 500,
        sold: 0,
      },
      { id: "t2", name: "Floor Ringside", price: 110, quantity: 200, sold: 0 },
    ],
  });

  const templates = events.filter((e) => e.isTemplate || e.status === "Ended" || e.isPast);

  const addTier = () => {
    const newId = `t-${Date.now()}`;
    setFormData({
      ...formData,
      tiers: [
        ...formData.tiers,
        { id: newId, name: "VIP Tier", price: 150, quantity: 50, sold: 0 },
      ],
    });
  };

  const removeTier = (id: string) => {
    if (formData.tiers.length <= 1) return;
    setFormData({
      ...formData,
      tiers: formData.tiers.filter((t) => t.id !== id),
    });
  };

  const categoryDefaults: Record<EventCategory, string> = {
    "4th Rope Wrestling": "fourthRopeArena",
    "Westside Gunn": "westsideConcert",
    Afterparty: "vipLounge",
    "Pop-Up": "championshipRing",
  };

  const artworkOptions = [
    { key: "fourthRopeArena", label: "4th Rope Arena" },
    { key: "westsideConcert", label: "Westside Live" },
    { key: "vipLounge", label: "VIP Lounge" },
    { key: "championshipRing", label: "Championship Ring" },
  ];

  if (step === 0) {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={<MobileHeader title="New Event" onBack={onCancel} />}
        bottomBar={
          <Button variant="primary" className="w-full min-h-[52px] text-[16px] font-bold" onClick={() => setStep(1)}>
            <Plus size={18} />
            Start from Blank
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-[22px] font-extrabold text-white tracking-[-0.02em]">FOURTH ROPE</h2>
            <p className="text-[13px] text-white/50">
              Start from scratch or clone an existing show setup.
            </p>
          </div>

          {templates.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-bold text-[#F5A524]">Clone a Past Show</span>
                <div className="flex-1 h-px bg-[#F5A524]/20" />
              </div>
              <div className="space-y-2.5">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setFormData({
                        ...formData,
                        name: t.isTemplate ? t.name : `${t.name} (Next)`,
                        category: t.category,
                        venue: t.venue,
                        city: t.city,
                        image: t.image,
                        description: t.description || "",
                        tiers: t.tiers.map((tier) => ({
                          ...tier,
                          id: `t-${Math.random().toString(36).slice(2, 7)}`,
                          sold: 0,
                        })),
                        isRSVPOnly: !!t.isRSVPOnly,
                      });
                      setStep(1);
                    }}
                    className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl border border-white/[0.07] bg-[#111] hover:border-white/15 transition-colors text-left"
                  >
                    <EventImage
                      src={resolveEventImage(t.image)}
                      alt={t.name}
                      className="w-12 h-12 rounded-xl object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-[14px] text-white truncate">{t.name}</p>
                      <p className="text-[12px] text-white/40 truncate">
                        {t.category} · {t.tiers.length} tier{t.tiers.length !== 1 ? "s" : ""}
                      </p>
                    </div>
                    <ChevronRight size={16} className="text-white/30 shrink-0" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </MobileScreen>
    );
  }

  const submitEvent = async () => {
    if (!formData.name.trim() || !formData.venue.trim()) {
      setValidationError("Enter both an Event Name and Venue before saving.");
      return;
    }
    const invalidTier = formData.tiers.find((t) => !t.name.trim() || t.price < 0 || t.quantity < 1);
    if (invalidTier) {
      setValidationError("All tiers need a name, price >= $0, and quantity >= 1.");
      return;
    }
    setValidationError(null);
    setIsSaving(true);
    try {
      await onPublish({
        id: initialData?.id || `evt-${Date.now()}`,
        name: formData.name.trim(),
        category: formData.category,
        venue: formData.venue.trim(),
        city: formData.city.trim() || "Buffalo, NY",
        date: formData.date,
        time: formData.time,
        image: formData.image,
        status: formData.status,
        ticketsSold: initialData?.ticketsSold || 0,
        revenue: initialData?.revenue || 0,
        checkedIn: initialData?.checkedIn || 0,
        description: formData.description,
        tableDeposit: formData.tableDeposit,
        tableNotes: formData.tableNotes,
        isRSVPOnly: formData.isRSVPOnly,
        requiredFields: formData.requiredFields,
        tiers: formData.tiers,
        promoCodes: initialData?.promoCodes || [],
      });
    } finally {
      setIsSaving(false);
    }
  };

  const editStepTabs = initialData ? (
    <div className="grid grid-cols-3 gap-1 p-1 bg-[#13151B] border border-white/[0.07] rounded-xl md:max-w-[420px]">
      {[
        { id: 1, label: "Basics & Status" },
        { id: 2, label: "Tickets & VIP" },
        { id: 3, label: "Review" },
      ].map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => {
            setValidationError(null);
            setStep(item.id);
          }}
          className={`min-h-[36px] rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap ${
            step === item.id
              ? "bg-[#232734] text-[#F0F1F5] border border-white/[0.1]"
              : "text-[#8C92A0] hover:text-[#F0F1F5]"
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  ) : null;

  if (step === 1) {
    const toggleRow = (
      label: string,
      desc: string,
      key: "showOnExplore" | "passwordProtected" | "requireApproval" | "allowTransfers" | "limitCapacity" | "isRSVPOnly",
      isLast = false,
    ) => (
      <div key={key} className={`flex items-center justify-between gap-3 px-4 py-4 ${!isLast ? "border-b border-white/[0.05]" : ""}`}>
        <div>
          <p className="text-[14px] font-semibold text-white">{label}</p>
          <p className="text-[12px] text-white/40">{desc}</p>
        </div>
        <button
          type="button"
          onClick={() => setFormData({ ...formData, [key]: !formData[key] })}
          className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${formData[key] ? "bg-[#F5A524]" : "bg-[#2B3040]"}`}
        >
          <div className={`w-5 h-5 bg-white rounded-full transition-transform ${formData[key] ? "translate-x-5" : "translate-x-0"}`} />
        </button>
      </div>
    );

    return (
      <MobileScreen
        contentWidth="narrow"
        header={
          <MobileHeader
            title={initialData ? "Edit Event" : "Event Details"}
            subtitle={initialData ? initialData.name : "Step 1 of 3"}
            onBack={() => (initialData ? onCancel() : setStep(0))}
          />
        }
        bottomBar={
          <div className="flex gap-2.5 w-full">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => (initialData ? onCancel() : setStep(0))}
            >
              Back
            </Button>
            <Button
              variant={initialData ? "gold" : "primary"}
              className="flex-1"
              disabled={isSaving}
              onClick={async () => {
                if (!formData.name.trim() || !formData.venue.trim()) {
                  setValidationError("Enter both an Event Name and Venue before continuing.");
                  return;
                }
                setValidationError(null);
                if (initialData) {
                  await submitEvent();
                } else {
                  setStep(2);
                }
              }}
            >
              {isSaving ? "Saving..." : initialData ? "Save Changes" : "Continue"}
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          {editStepTabs}
          {validationError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-[12px] text-red-300">
              {validationError}
            </div>
          )}

          {/* Roster / Brand */}
          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-white/60">Roster / Brand</label>
            <div className="grid grid-cols-2 gap-2">
              {(["4th Rope Wrestling", "Westside Gunn", "Afterparty", "Pop-Up"] as EventCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFormData({ ...formData, category: cat, image: initialData?.image || categoryDefaults[cat] })}
                  className={`min-h-[42px] px-3 rounded-xl text-[12px] font-semibold border transition-colors ${
                    formData.category === cat
                      ? "bg-[#232734] text-white border-[#F5A524]/40"
                      : "bg-[#111] text-white/50 border-white/[0.08]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Event Name */}
          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-white/60">Event Name</label>
            <input
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g. 4th Rope: Heels Have Eyes IV"
              className="co-input"
            />
          </div>

          {/* Date + Time */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[13px] font-semibold text-white/60">Date</label>
              <input type="date" value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })} className="co-input" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-semibold text-white/60">Doors Time</label>
              <input type="time" value={formData.time} onChange={(e) => setFormData({ ...formData, time: e.target.value })} className="co-input" />
            </div>
          </div>

          {/* Venue + City */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-[13px] font-semibold text-white/60">Venue</label>
              <input value={formData.venue} onChange={(e) => setFormData({ ...formData, venue: e.target.value })} placeholder="Buffalo RiverWorks" className="co-input" />
            </div>
            <div className="space-y-1.5">
              <label className="text-[13px] font-semibold text-white/60">City</label>
              <input value={formData.city} onChange={(e) => setFormData({ ...formData, city: e.target.value })} placeholder="Buffalo, NY" className="co-input" />
            </div>
          </div>

          {/* Cover Artwork */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-[13px] font-semibold text-white/60">Cover Artwork</label>
              <label className="text-[13px] font-semibold text-[#F5A524] flex items-center gap-1 cursor-pointer">
                <Upload size={13} />
                Upload Flyer
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const img = new Image();
                      img.onload = () => {
                        const maxW = 900;
                        const scale = Math.min(1, maxW / img.width);
                        const canvas = document.createElement("canvas");
                        canvas.width = Math.round(img.width * scale);
                        canvas.height = Math.round(img.height * scale);
                        const ctx = canvas.getContext("2d");
                        if (ctx) {
                          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                          const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
                          setFormData((prev) => ({ ...prev, image: dataUrl }));
                        }
                      };
                      img.src = String(reader.result);
                    };
                    reader.readAsDataURL(file);
                  }}
                />
              </label>
            </div>
            {formData.image.startsWith("data:") && (
              <div className="relative rounded-2xl overflow-hidden border border-[#F5A524]">
                <EventImage src={formData.image} alt="Custom flyer" className="w-full h-36 object-cover" />
                <span className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-lg bg-black/70 text-[10px] font-bold text-[#F5A524]">Custom Flyer</span>
              </div>
            )}
            <div className="grid grid-cols-4 gap-2">
              {artworkOptions.map((art) => (
                <button
                  key={art.key}
                  type="button"
                  onClick={() => setFormData({ ...formData, image: art.key })}
                  className={`rounded-xl overflow-hidden border-2 transition-all ${formData.image === art.key ? "border-[#F5A524]" : "border-transparent opacity-60"}`}
                >
                  <EventImage src={resolveEventImage(art.key)} alt={art.label} className="w-full h-14 object-cover" />
                </button>
              ))}
            </div>
          </div>

          {/* Event Status */}
          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-white/60">Status</label>
            <div className={`grid ${initialData ? "grid-cols-3" : "grid-cols-2"} gap-2`}>
              {((initialData ? ["Live", "Draft", "Ended"] : ["Live", "Draft"]) as ("Live" | "Draft" | "Ended")[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFormData({ ...formData, status: st })}
                  className={`min-h-[42px] px-2 rounded-xl text-[12px] font-semibold border transition-colors ${
                    formData.status === st
                      ? st === "Live"
                        ? "bg-[#34D399]/15 text-[#34D399] border-[#34D399]/40"
                        : "bg-[#232734] text-white border-[#F5A524]/40"
                      : "bg-[#111] text-white/50 border-white/[0.08]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Additional Details section */}
          <div>
            <div className="flex items-center gap-3 mb-4">
              <span className="text-[13px] font-bold text-[#F5A524]">Additional Details</span>
              <div className="flex-1 h-px bg-[#F5A524]/20" />
            </div>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-[13px] font-semibold text-white/60">
                  Event Summary <span className="text-white/30 font-normal">(optional)</span>
                </label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  rows={4}
                  placeholder="Match card, lineup, VIP perks..."
                  className="co-input resize-none"
                />
              </div>
            </div>
          </div>

          {/* Visibility toggles */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
            {toggleRow("Show on Explore", "Visible in public event discovery", "showOnExplore")}
            {toggleRow("Password Protected", "Require a password to view event", "passwordProtected")}
            {toggleRow("RSVP Only", "Collect RSVPs instead of selling tickets", "isRSVPOnly", true)}
          </div>

          {/* RSVP Settings section */}
          <div>
            <div className="flex items-center gap-3 mb-4">
              <span className="text-[13px] font-bold text-[#F5A524]">RSVP Settings</span>
              <div className="flex-1 h-px bg-[#F5A524]/20" />
            </div>
            <div className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
              {toggleRow("Require Approval", "Approve each RSVP manually", "requireApproval")}
              {toggleRow("Allow Ticket Transfers", "Let attendees transfer their pass", "allowTransfers")}
              {toggleRow("Limit Event Capacity", "Set a maximum total attendee count", "limitCapacity", true)}
            </div>
          </div>
        </div>
      </MobileScreen>
    );
  }

  if (step === 2) {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={
          <MobileHeader
            title={initialData ? "Edit Event" : "Tickets & Capture"}
            subtitle={initialData ? initialData.name : "Step 2 of 3"}
            onBack={() => setStep(1)}
          />
        }
        bottomBar={
          <div className="flex flex-col sm:flex-row sm:justify-end gap-2.5 w-full">
            {initialData && (
              <Button
                variant="gold"
                disabled={isSaving}
                className="w-full sm:w-auto sm:min-w-[180px]"
                onClick={submitEvent}
              >
                {isSaving ? "Saving..." : "Save Changes"}
              </Button>
            )}
            <Button
              variant={initialData ? "secondary" : "primary"}
              className="w-full sm:w-auto sm:min-w-[200px]"
              onClick={() => {
                const invalidTier = formData.tiers.find(
                  (t) => !t.name.trim() || t.price < 0 || t.quantity < 1,
                );
                if (invalidTier) {
                  setValidationError("All tiers need a name, price >= $0, and quantity >= 1.");
                  return;
                }
                setValidationError(null);
                setStep(3);
              }}
            >
              {initialData ? "Review Changes" : "Review & Publish"}
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          {editStepTabs}
          {validationError && (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-[12px] text-red-300">
              {validationError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Card className="flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-[15px]">Free RSVP Event</p>
                <p className="text-[12px] text-[#8C92A0]">No ticket charge, captures guest info</p>
              </div>
              <button
                type="button"
                aria-label="Toggle RSVP only"
                onClick={() => setFormData({ ...formData, isRSVPOnly: !formData.isRSVPOnly })}
                className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                  formData.isRSVPOnly ? "bg-[#34D399]" : "bg-[#2B3040]"
                }`}
              >
                <div
                  className={`w-5 h-5 bg-[#F0F1F5] rounded-full transition-transform ${
                    formData.isRSVPOnly ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[15px]">VIP Table / Suite Deposits</p>
                  <p className="text-[12px] text-[#8C92A0]">Accept deposits for ringside suites</p>
                </div>
                <button
                  type="button"
                  aria-label="Toggle VIP tables"
                  onClick={() =>
                    setFormData({
                      ...formData,
                      tableDeposit: formData.tableDeposit > 0 ? 0 : 500,
                    })
                  }
                  className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
                    formData.tableDeposit > 0 ? "bg-[#34D399]" : "bg-[#2B3040]"
                  }`}
                >
                  <div
                    className={`w-5 h-5 bg-[#F0F1F5] rounded-full transition-transform ${
                      formData.tableDeposit > 0 ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
              {formData.tableDeposit > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                  <input
                    type="number"
                    value={formData.tableDeposit}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        tableDeposit: Number(e.target.value),
                      })
                    }
                    placeholder="Deposit ($)"
                    className="co-input py-2.5 tabular-nums"
                  />
                  <input
                    value={formData.tableNotes}
                    onChange={(e) => setFormData({ ...formData, tableNotes: e.target.value })}
                    placeholder="Suite details (e.g. 6 passes + meet & greet)"
                    className="co-input py-2.5"
                  />
                </div>
              )}
            </Card>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#8C92A0]">Ticket Tiers</span>
              <button
                type="button"
                onClick={addTier}
                className="text-[12px] font-semibold text-[#F5A524]"
              >
                + Add Tier
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {formData.tiers.map((tier, idx) => (
                <Card key={tier.id} className="space-y-3 relative">
                  {formData.tiers.length > 1 && (
                    <button
                      type="button"
                      aria-label="Remove tier"
                      onClick={() => removeTier(tier.id)}
                      className="absolute top-3 right-3 text-zinc-500 hover:text-red-400 p-1"
                    >
                      <XCircle size={18} />
                    </button>
                  )}
                  <div className="space-y-1">
                    <label className="text-[11px] text-[#8C92A0]">Tier Name</label>
                    <input
                      value={tier.name}
                      onChange={(e) => {
                        const next = [...formData.tiers];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setFormData({ ...formData, tiers: next });
                      }}
                      className="co-input py-2.5"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#8C92A0]">Price ($)</label>
                      <input
                        type="number"
                        min={0}
                        value={tier.price}
                        onChange={(e) => {
                          const next = [...formData.tiers];
                          next[idx] = {
                            ...next[idx],
                            price: Math.max(0, Number(e.target.value)),
                          };
                          setFormData({ ...formData, tiers: next });
                        }}
                        className="co-input py-2.5 tabular-nums"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#8C92A0]">Quantity</label>
                      <input
                        type="number"
                        min={1}
                        value={tier.quantity}
                        onChange={(e) => {
                          const next = [...formData.tiers];
                          next[idx] = {
                            ...next[idx],
                            quantity: Math.max(1, Number(e.target.value)),
                          };
                          setFormData({ ...formData, tiers: next });
                        }}
                        className="co-input py-2.5 tabular-nums"
                      />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </div>
      </MobileScreen>
    );
  }

  return (
    <MobileScreen
      contentWidth="narrow"
      header={
        <MobileHeader
          title={initialData ? "Edit Event" : "Review Event"}
          subtitle={initialData ? initialData.name : "Step 3 of 3"}
          onBack={() => setStep(2)}
        />
      }
      bottomBar={
        <Button
          variant="gold"
          disabled={isSaving}
          className="w-full md:w-auto md:min-w-[240px] md:ml-auto"
          onClick={submitEvent}
        >
          {isSaving
            ? "Saving..."
            : initialData
              ? "Save Changes"
              : formData.status === "Live"
                ? "Publish Live Show"
                : "Save Draft"}
        </Button>
      }
    >
      <div className="space-y-4">
        {editStepTabs}
        {validationError && (
          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-[12px] text-red-300">
            {validationError}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          <Card className="md:col-span-7 p-0 overflow-hidden">
            <div className="relative h-44 md:h-52">
              <EventImage
                src={resolveEventImage(formData.image)}
                alt={formData.name || "Preview"}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#13151B] via-black/30 to-transparent" />
              <div className="absolute bottom-3 left-4 right-4">
                <p className="text-[11px] font-semibold text-[#F5A524]">{formData.category}</p>
                <h3 className="font-display-title text-2xl font-extrabold text-[#F0F1F5]">
                  {formData.name}
                </h3>
              </div>
            </div>
            <div className="p-4 space-y-2 text-[13px]">
              <div className="flex justify-between">
                <span className="text-[#8C92A0]">Venue</span>
                <span className="font-semibold">
                  {formData.venue} · {formData.city}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8C92A0]">Date & Doors</span>
                <span className="font-semibold tabular-nums">
                  {formData.date} · {formData.time}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8C92A0]">Ticket Tiers</span>
                <span className="font-semibold tabular-nums">{formData.tiers.length}</span>
              </div>
            </div>
          </Card>

          <Card className="md:col-span-5 space-y-2.5">
            <span className="text-[12px] font-semibold text-[#8C92A0] block">Event Status</span>
            <div className="grid grid-cols-1 gap-2">
              {(
                (initialData ? ["Live", "Draft", "Ended"] : ["Live", "Draft"]) as (
                  "Live" | "Draft" | "Ended"
                )[]
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFormData({ ...formData, status: st })}
                  className={`min-h-[44px] rounded-xl text-[13px] font-semibold border transition-colors ${
                    formData.status === st
                      ? st === "Live"
                        ? "bg-[#34D399]/15 text-[#34D399] border-[#34D399]/40"
                        : "bg-[#232734] text-[#F0F1F5] border-[#F5A524]/40"
                      : "bg-[#0B0C10] text-[#8C92A0] border-white/[0.08]"
                  }`}
                >
                  {st === "Live"
                    ? "Live (On Sale)"
                    : st === "Draft"
                      ? "Draft (Hidden)"
                      : "Ended (Past)"}
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </MobileScreen>
  );
}

// --- Event Management — 8-tab Posh-identical layout ---

/**
 * Who can work this event. Managers and full-access staff run every event; door staff scan every
 * event or only the events a manager picked. Managers give or take the door at this event here
 * (the rest of each person's access is set in Team & access).
 */
function EventTeamPanel({
  eventId,
  onManageTeam,
  showToast,
}: {
  eventId: string;
  onManageTeam?: (() => void) | undefined;
  showToast?: (message: string) => void;
}) {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canAssign = Boolean(onManageTeam);
  useEffect(() => {
    let alive = true;
    getTicketingService()
      .listTeam()
      .then((members) => alive && setTeam(members))
      .catch(() => alive && setHidden(true));
    return () => {
      alive = false;
    };
  }, []);
  const doorHere = (m: TeamMember) => m.level === "event_door" && (m.doorEventIds || []).includes(eventId);
  const groups = [
    { label: "Full access", members: (team || []).filter((m) => m.level === "manager" || m.level === "full") },
    { label: "Door · every event", members: (team || []).filter((m) => m.level === "door") },
    { label: "Door · this event", members: (team || []).filter(doorHere) },
  ];
  // Staff without organization-wide access can be given the door at this event.
  const assignable = (team || []).filter(
    (m) => (m.level === "none" || m.level === "event_door") && !doorHere(m),
  );
  const setDoor = async (member: TeamMember, active: boolean) => {
    setBusy(member.userId);
    setError(null);
    try {
      const service = getTicketingService();
      await service.setScannerAssignment({ eventId, userId: member.userId, active });
      setTeam(await service.listTeam());
      showToast?.(active ? `${member.name} can scan this event.` : `${member.name} no longer scans this event.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That change didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 text-[12px] leading-relaxed text-white/55">
        Managers and full-access staff can run this event. Door staff scan tickets at every event, or only at the
        events a manager gives them{canAssign ? " (give the door at this event below)" : ""}.
      </div>
      {!hidden && !team && (
        <div className="flex justify-center py-6">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
        </div>
      )}
      {error && (
        <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
          {error}
        </p>
      )}
      {team &&
        groups.map((group) => (
          <div key={group.label} className="space-y-2">
            <p className="text-[13px] font-bold text-[#F5A524]">
              {group.label} · {group.members.length}
            </p>
            {group.members.length === 0 ? (
              <p className="text-[12px] text-white/35">Nobody yet.</p>
            ) : (
              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                {group.members.map((m) => (
                  <div key={m.userId} className="flex items-center gap-3 px-4 py-3">
                    <div className="grid size-8 shrink-0 place-items-center rounded-full bg-[#F5A524]/15 text-[12px] font-bold text-[#F5A524]">
                      {m.name.charAt(0).toUpperCase()}
                    </div>
                    <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white">{m.name}</p>
                    {group.label === "Door · this event" && canAssign ? (
                      <button
                        type="button"
                        disabled={busy === m.userId}
                        onClick={() => void setDoor(m, false)}
                        className="rounded-full border border-white/10 px-3 py-1 text-[11px] font-semibold text-white/60 hover:text-red-300 disabled:opacity-50"
                      >
                        Remove
                      </button>
                    ) : (
                      <span className="text-[11px] text-white/35">{m.level === "manager" ? "Manager" : group.label}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      {team && canAssign && (
        <div className="space-y-2">
          <p className="text-[13px] font-bold text-white">Give door access at this event</p>
          {assignable.length === 0 ? (
            <p className="text-[12px] text-white/35">Everyone on the team can already scan this event.</p>
          ) : (
            <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
              {assignable.map((m) => (
                <div key={m.userId} className="flex items-center gap-3 px-4 py-3">
                  <div className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[12px] font-bold text-white/70">
                    {m.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-white">{m.name}</span>
                    <span className="block text-[11px] text-white/35">
                      {m.level === "event_door"
                        ? `Door at ${(m.doorEventIds || []).length} other event${(m.doorEventIds || []).length === 1 ? "" : "s"}`
                        : "No access yet"}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy === m.userId}
                    onClick={() => void setDoor(m, true)}
                    className="flex items-center gap-1 rounded-full bg-[#F5A524] px-3 py-1.5 text-[11px] font-bold text-black disabled:opacity-50"
                  >
                    <Scan size={13} /> Door
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {onManageTeam && (
        <Button variant="outline" className="w-full" onClick={onManageTeam}>
          <Users size={16} /> Manage team access
        </Button>
      )}
    </div>
  );
}

function EventManagementView({
  event,
  tickets,
  orders,
  customers: _customers,
  campaigns,
  onSendCampaign,
  onDispatchCampaign: _onDispatchCampaign,
  onDeleteCampaign: _onDeleteCampaign,
  automations: _automations,
  onToggleAutomation: _onToggleAutomation,
  onUpdateAutomation: _onUpdateAutomation,
  onCreateAutomation: _onCreateAutomation,
  onDeleteAutomation: _onDeleteAutomation,
  crew,
  onUpdateEvent,
  onEditEvent,
  onBack,
  showToast,
  cancellationRequests,
  onResolveCancellation,
  onRefundOrder,
  onManageTeam,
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
  productionMode?: boolean;
  cancellationRequests: CancellationRequest[];
  onResolveCancellation: (requestId: string, approve: boolean, note?: string) => Promise<void>;
  onRefundOrder?: (input: RefundOrderInput) => Promise<{ status: string }>;
  onManageTeam?: () => void;
}) {
  type MgmtTab = "overview" | "analytics" | "attendees" | "tickets" | "orders" | "marketing" | "team" | "settings";
  const [tab, setTab] = useState<MgmtTab>("overview");

  const [newPromo, setNewPromo] = useState({ code: "", value: 10, type: "percent" as "percent" | "fixed", maxUsage: "" });
  const [showPromoForm, setShowPromoForm] = useState(false);

  const [attendeeFilter, setAttendeeFilter] = useState<"all" | "checked-in" | "not-checked-in">("all");
  const [attendeeQuery, setAttendeeQuery] = useState("");

  const [smsDrawerOpen, setSmsDrawerOpen] = useState(false);
  const [smsBlastTab, setSmsBlastTab] = useState<"new" | "past">("new");
  const [blastChannel, setBlastChannel] = useState<"sms" | "email" | "both">("sms");
  const [blastAudience, setBlastAudience] = useState<AudienceDefinition>({
    kind: "event_ticket_holders",
    event_id: event.id,
  });
  const [blastSubject, setBlastSubject] = useState("");
  const [smsMessage, setSmsMessage] = useState("");
  const [blastReach, setBlastReach] = useState<number | null>(null);
  const [smsSending, setSmsSending] = useState(false);

  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [guestList, setGuestList] = useState<Array<{ name: string; note: string }>>(() => {
    try { return JSON.parse(localStorage.getItem(`guestlist-${event.id}`) ?? "[]"); } catch { return []; }
  });
  const [guestDrawerOpen, setGuestDrawerOpen] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestNote, setGuestNote] = useState("");

  const [showFanPreview, setShowFanPreview] = useState(false);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const [heroCollapsed, setHeroCollapsed] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry) setHeroCollapsed(!entry.isIntersecting); },
      { threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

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
      weekMap.set(key, { sales: prev.sales + o.total, tickets: prev.tickets + (o.lineItems?.reduce((sum, item) => sum + item.quantity, 0) || 1) });
    });
    return [...weekMap.entries()].slice(-8).map(([name, v]) => ({ name, ...v }));
  })();

  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const eventCampaigns = campaigns.filter((c) => c.eventId === event.id);

  const audienceCount = blastReach ?? 0;

  const filteredAttendees = tickets.filter((t) => {
    const q = attendeeQuery.trim().toLowerCase();
    const matchesQ = !q || t.customerName.toLowerCase().includes(q) || t.tierName.toLowerCase().includes(q) || t.code.toLowerCase().includes(q);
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

  const handleSendSms = async () => {
    if (!smsMessage.trim() || audienceCount === 0) return;
    if (blastChannel !== "sms" && !blastSubject.trim()) {
      showToast("Add an email subject first.");
      return;
    }
    setSmsSending(true);
    try {
      const label = audienceLabel(blastAudience, [event]);
      const campaign: Campaign = {
        id: `cmp-${Date.now()}`,
        name: `${event.name} · ${blastChannel === "both" ? "SMS + Email" : blastChannel.toUpperCase()}`,
        channel: blastChannel,
        segment: label,
        eventId: event.id,
        audienceDefinition: { ...blastAudience, label },
        ...(blastChannel === "sms" ? {} : { subject: blastSubject.trim() }),
        message: smsMessage.trim(),
        status: "sent",
        sentAt: new Date().toISOString(),
        scheduledFor: new Date().toISOString(),
        recipientCount: audienceCount,
        deliveryRate: "Pending",
        engagementRate: "Sending",
      };
      await onSendCampaign(campaign);
      showToast(`Sending to ${audienceCount} ${audienceCount === 1 ? "person" : "people"}.`);
      setSmsMessage("");
      setBlastSubject("");
      setSmsDrawerOpen(false);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't send this message.");
    } finally {
      setSmsSending(false);
    }
  };

  const handleExportCsv = () => {
    const rows = [
      ["Name", "Tier", "Code", "Price Paid", "Checked In", "Admission #"],
      ...tickets.map((t) => [
        `"${t.customerName}"`, `"${t.tierName}"`, t.code,
        `$${t.pricePaid ?? 0}`, t.checkedIn ? "Yes" : "No", String(t.admissionNumber ?? ""),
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

  const mgmtTabs: { id: MgmtTab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "analytics", label: "Analytics" },
    { id: "attendees", label: `Attendees (${tickets.length})` },
    { id: "tickets", label: "Tickets" },
    { id: "orders", label: `Orders (${orders.length})` },
    { id: "marketing", label: "Marketing" },
    { id: "team", label: "Team" },
    { id: "settings", label: "Settings" },
  ];

  return (
    <>
      <MobileScreen
        header={
          <MobileHeader
            title={event.name}
            onBack={onBack}
            rightAction={
              <button
                type="button"
                onClick={onEditEvent}
                className="min-h-[36px] px-3 rounded-full bg-white/[0.07] border border-white/10 text-[12px] font-semibold text-white/80"
              >
                Edit
              </button>
            }
          />
        }
      >
        {/* Collapsing hero */}
        <div className={`posh-mgmt-hero -mx-4${heroCollapsed ? " is-collapsed" : ""}`}>
          <div className="relative h-[200px] overflow-hidden">
            <EventImage src={resolveEventImage(event.image)} alt={event.name} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
            <div className="absolute bottom-3 left-4 right-4">
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold mb-1 ${
                event.status === "Live" && !event.isPast ? "text-[#56D99F]" : "text-white/50"
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${event.status === "Live" && !event.isPast ? "bg-[#56D99F]" : "bg-white/30"}`} />
                {event.isPast ? "Past" : event.status}
              </span>
              <h2 className="font-display-title text-2xl font-extrabold text-white leading-tight">{event.name}</h2>
              {(event.date || event.venue) && (
                <p className="text-[12px] text-white/50 mt-0.5">
                  {event.date}{event.venue ? ` · ${event.venue}` : ""}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* IntersectionObserver sentinel */}
        <div ref={sentinelRef} style={{ height: 1 }} />

        {/* Sticky horizontal tab bar */}
        <div
          data-mobile-header-lock
          className="sticky top-0 z-10 bg-black -mx-4 px-4 border-b border-white/[0.07]"
        >
          <div className="posh-tab-bar">
            {mgmtTabs.map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={tab === t.id ? "is-active" : ""}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab content */}
        <div className="pt-4 space-y-5">

          {/* Overview */}
          {tab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="posh-metric-tile">
                  <p className="text-[11px] text-white/40 font-medium">Gross Revenue</p>
                  <p className="text-[22px] font-bold tabular-nums text-[#F5A524] mt-1">{compactMoney.format(event.revenue)}</p>
                </div>
                <div className="posh-metric-tile">
                  <p className="text-[11px] text-white/40 font-medium">Tickets Sold</p>
                  <p className="text-[22px] font-bold tabular-nums text-white mt-1">
                    {event.ticketsSold} <span className="text-[12px] text-white/35 font-normal">({capPct}%)</span>
                  </p>
                </div>
                <div className="posh-metric-tile">
                  <p className="text-[11px] text-white/40 font-medium">Checked In</p>
                  <p className="text-[22px] font-bold tabular-nums text-white mt-1">{event.checkedIn}</p>
                </div>
                <div className="posh-metric-tile">
                  <p className="text-[11px] text-white/40 font-medium">Conversion</p>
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
                        <XAxis dataKey="name" stroke="#555" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis hide />
                        <Tooltip contentStyle={{ backgroundColor: "#111", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, fontSize: 12 }} />
                        <Area type="monotone" dataKey="sales" stroke="#F5A524" strokeWidth={2.5} fillOpacity={1} fill="url(#coGoldOv)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>

              {recentOrders.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-white/50">Recent Orders</span>
                    <button type="button" onClick={() => setTab("orders")} className="text-[12px] font-semibold text-[#F5A524]">View all</button>
                  </div>
                  <div className="space-y-2">
                    {recentOrders.map((o) => (
                      <div key={o.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111] px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-white truncate">{o.customerName}</p>
                          <p className="text-[11px] text-white/35 mt-0.5">{new Date(o.createdAt).toLocaleDateString()}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[13px] font-bold tabular-nums text-[#F5A524]">${o.total}</span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            o.status === "confirmed" ? "bg-[#56D99F]/12 text-[#56D99F]" : "bg-white/[0.06] text-white/35"
                          }`}>{o.status}</span>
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
                  <p className="text-[28px] font-bold tabular-nums text-white mt-1">{orders.length}</p>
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
                  { label: "Event page visits", value: pageVisits === null ? "—" : pageVisits.toLocaleString() },
                  { label: "Conversion rate", value: convLabel },
                  { label: "Orders", value: orders.length },
                  { label: "Tickets sold (net)", value: event.ticketsSold },
                  { label: "Avg tickets per order", value: orders.length > 0 ? (event.ticketsSold / orders.length).toFixed(1) : "0" },
                ].map(({ label, value }) => (
                  <div key={label} className="flex items-center justify-between py-2.5 border-t border-white/[0.05]">
                    <span className="text-[13px] text-white/60">{label}</span>
                    <span className="text-[13px] font-semibold text-white tabular-nums">{String(value)}</span>
                  </div>
                ))}
              </div>

              {/* Gross tickets sold chart */}
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[13px] font-semibold text-white">
                    Gross tickets sold <span className="text-white/35 ml-1">{event.ticketsSold}</span>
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
                        <XAxis dataKey="name" stroke="#555" fontSize={10} tickLine={false} axisLine={false} />
                        <YAxis hide />
                        <Tooltip contentStyle={{ backgroundColor: "#111", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, fontSize: 12 }} />
                        <Area type="monotone" dataKey="tickets" stroke="#F5A524" strokeWidth={2} fillOpacity={1} fill="url(#coGoldArea)" dot={{ fill: "#F5A524", r: 3 }} />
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
                        data={event.tiers.map((t, i) => ({ name: t.name, value: t.sold * t.price, fill: ["#F5A524","#56D99F","#C4B5FD","#F87171","#60A5FA"][i % 5] }))}
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={72}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {event.tiers.map((_, i) => (
                          <Cell key={i} fill={["#F5A524","#56D99F","#C4B5FD","#F87171","#60A5FA"][i % 5]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ background: "#111", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, fontSize: 12 }}
                        formatter={(v: number) => [`$${v.toLocaleString()}`, "Revenue"]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex flex-wrap justify-center gap-x-4 gap-y-1.5 mt-2">
                    {event.tiers.map((t, i) => (
                      <div key={t.id} className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: ["#F5A524","#56D99F","#C4B5FD","#F87171","#60A5FA"][i % 5] }} />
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
                          <td className="px-3 py-3 text-right tabular-nums text-white">{tier.sold}</td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#F5A524] font-bold">{compactMoney.format(tier.sold * tier.price)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tickets scanned by type */}
              <div>
                <p className="text-[12px] font-semibold text-white/40 mb-2">Tickets scanned by type</p>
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
                            <td className="px-3 py-3 text-right tabular-nums text-white">{tier.sold}</td>
                            <td className="px-4 py-3 text-right tabular-nums text-[#56D99F] font-bold">{scanned}</td>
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
                <div className="py-6 text-center">
                  <p className="text-[13px] text-white/35">No attendee locations for this range yet</p>
                </div>
              </div>
            </div>
          )}

          {/* Attendees */}
          {tab === "attendees" && (
            <div className="space-y-3">
              <div className="posh-segment">
                {([
                  { id: "all" as const, label: "All" },
                  { id: "checked-in" as const, label: "Checked In" },
                  { id: "not-checked-in" as const, label: "Not Checked In" },
                ]).map((f) => (
                  <button key={f.id} type="button" onClick={() => setAttendeeFilter(f.id)} className={attendeeFilter === f.id ? "is-active" : ""}>{f.label}</button>
                ))}
              </div>
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35" />
                <input value={attendeeQuery} onChange={(e) => setAttendeeQuery(e.target.value)} placeholder="Search attendees..." className="co-input pl-10 text-[14px]" />
              </div>
              {filteredAttendees.length === 0 ? (
                <Card className="py-10 text-center space-y-2">
                  <Users size={28} className="mx-auto text-white/20" />
                  <p className="text-[13px] text-white/35">No attendees found.</p>
                </Card>
              ) : (
                <div className="space-y-2">
                  {filteredAttendees.map((tk, i) => (
                    <div key={tk.id} className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-[#111] px-4 py-3">
                      <div className="h-9 w-9 shrink-0 rounded-full bg-[#F5A524]/15 flex items-center justify-center">
                        <span className="text-[12px] font-bold text-[#F5A524]">{tk.customerName.charAt(0).toUpperCase()}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-white truncate">{tk.customerName}</p>
                        <p className="text-[11px] text-white/35">{tk.tierName} · #{tk.admissionNumber ?? i + 1}</p>
                      </div>
                      <span className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full ${
                        tk.checkedIn ? "bg-[#56D99F]/12 text-[#56D99F]" : "bg-white/[0.06] text-white/40"
                      }`}>{tk.checkedIn ? "Scanned" : "Valid"}</span>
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
                    Promo codes <span className="text-white/35">{(event.promoCodes || []).length}</span>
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
                    <input value={newPromo.code} onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })} placeholder="Code (e.g. COVERT15)" className="co-input py-2.5" />
                    <div className="grid grid-cols-3 gap-2">
                      <input type="number" min={1} value={newPromo.value} onChange={(e) => setNewPromo({ ...newPromo, value: Number(e.target.value) })} placeholder="Amount" className="co-input py-2.5 tabular-nums" />
                      <select value={newPromo.type} onChange={(e) => setNewPromo({ ...newPromo, type: e.target.value as "percent" | "fixed" })} className="co-input py-2.5">
                        <option value="percent">% Off</option>
                        <option value="fixed">$ Off</option>
                      </select>
                      <input type="number" min={1} value={newPromo.maxUsage} onChange={(e) => setNewPromo({ ...newPromo, maxUsage: e.target.value })} placeholder="Max uses" className="co-input py-2.5 tabular-nums" />
                    </div>
                    <Button variant="primary" className="w-full" onClick={handleAddPromo}>Save Code</Button>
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
                            {pc.usageCount}{pc.maxUsage ? `/${pc.maxUsage}` : ""}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              aria-label={`Delete ${pc.code}`}
                              onClick={() => { onUpdateEvent({ ...event, promoCodes: (event.promoCodes || []).filter((x) => x.id !== pc.id) }); showToast(`Promo ${pc.code} deleted.`); }}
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
                    onClick={() => { setGuestName(""); setGuestNote(""); setGuestDrawerOpen(true); }}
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
                                  try { localStorage.setItem(`guestlist-${event.id}`, JSON.stringify(next)); } catch { /* storage unavailable */ }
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
                <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={() => setGuestDrawerOpen(false)}>
                  <div className="w-full max-w-[480px] bg-[#111] rounded-t-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-bold text-white">Add to guestlist</span>
                      <button type="button" onClick={() => setGuestDrawerOpen(false)} className="text-white/40 hover:text-white transition-colors">
                        <svg width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M14 4L4 14M4 4l10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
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
                        <p className="text-[12px] font-semibold text-white/50 mb-1.5">Note (optional)</p>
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
                        const next = [...guestList, { name: guestName.trim(), note: guestNote.trim() }];
                        setGuestList(next);
                        try { localStorage.setItem(`guestlist-${event.id}`, JSON.stringify(next)); } catch { /* storage unavailable */ }
                        setGuestDrawerOpen(false);
                      }}
                      className="w-full py-3 rounded-xl bg-[#F5A524] text-black text-[14px] font-bold disabled:opacity-40 transition-opacity"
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
            <div className="-mx-4">
              <OrdersView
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
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] font-bold text-white">Message attendees</p>
                  <p className="text-[12px] text-white/40 mt-0.5">Text or email this event's ticket holders</p>
                </div>
                <button type="button" onClick={() => { setSmsDrawerOpen(true); setSmsBlastTab("new"); }} className="shrink-0 min-h-[38px] px-4 rounded-full bg-[#F5A524] text-black text-[13px] font-bold">
                  New message
                </button>
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 flex items-center justify-between gap-3 opacity-50">
                <div>
                  <p className="text-[14px] font-bold text-white">Tracking Links</p>
                  <p className="text-[12px] text-white/40 mt-0.5">UTM & attribution — Coming soon</p>
                </div>
                <span className="text-[12px] text-white/35 font-semibold">Soon</span>
              </div>
              {eventCampaigns.length > 0 && (
                <div className="pt-2">
                  <p className="text-[12px] font-semibold text-white/40 mb-2">Past Blasts</p>
                  <div className="space-y-2">
                    {eventCampaigns.map((c) => (
                      <div key={c.id} className="rounded-xl border border-white/[0.07] bg-[#111] px-4 py-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[13px] font-semibold text-white truncate">{c.name}</p>
                          <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${c.status === "sent" ? "bg-[#56D99F]/12 text-[#56D99F]" : "bg-[#F5A524]/12 text-[#F5A524]"}`}>{c.status}</span>
                        </div>
                        <p className="text-[11px] text-white/35 mt-1 line-clamp-1">{c.message}</p>
                        <p className="text-[11px] text-white/25 mt-0.5">{c.recipientCount} recipients · {c.channel.toUpperCase()}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Team */}
          {tab === "team" && <EventTeamPanel eventId={event.id} onManageTeam={onManageTeam} showToast={showToast} />}

          {/* Settings */}
          {tab === "settings" && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] font-bold text-white">{event.status === "Live" ? "Published" : event.pausedForReview ? "Paused" : "Draft"}</p>
                  <p className="text-[12px] text-white/40 mt-0.5">{event.status === "Live" ? "Visible to ticket buyers" : event.pausedForReview ? "The date, time or venue changed in Covert OS. Review it, then publish again." : "Hidden from public"}</p>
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
                      showToast(next === "Live" ? "Published. Tickets are on sale." : "Unpublished. The ticket page is hidden from fans.");
                    } catch (error) {
                      hapticFeedback("error");
                      showToast(error instanceof Error ? error.message : "Couldn't change the event. Try again.");
                    } finally {
                      setPublishBusy(false);
                    }
                  }}
                  className={`min-h-[38px] px-5 rounded-full text-[13px] font-bold transition-colors disabled:opacity-60 ${event.status === "Live" ? "bg-white/[0.08] border border-white/10 text-white" : "bg-[#F5A524] text-black"}`}
                >
                  {publishBusy ? "Saving…" : event.status === "Live" ? "Unpublish" : "Publish"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(fanLink);
                  hapticFeedback("success");
                  showToast("Ticket link copied!");
                }}
                className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4"
              >
                <div>
                  <p className="text-[14px] font-semibold text-white text-left">Copy Ticket Link</p>
                  <p className="text-[11px] text-white/35 mt-0.5 text-left font-mono break-all">
                    {event.publicSlug || `/?event=${event.id}`}
                  </p>
                </div>
                <Copy size={16} className="text-white/35 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setShowFanPreview(true)}
                className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4"
              >
                <div>
                  <p className="text-[14px] font-semibold text-white text-left">View Event Page</p>
                  <p className="text-[12px] text-white/35 mt-0.5 text-left">Preview the fan-facing ticket store</p>
                </div>
                <Eye size={15} className="text-white/25 shrink-0" />
              </button>

              <button type="button" onClick={onEditEvent} className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <p className="text-[14px] font-semibold text-white">Edit Event Details</p>
                <ChevronRight size={16} className="text-white/35" />
              </button>

              <button type="button" onClick={handleExportCsv} className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <p className="text-[14px] font-semibold text-white">Export Attendee List</p>
                <ChevronRight size={16} className="text-white/35" />
              </button>

              {!showCancelConfirm ? (
                <button type="button" onClick={() => setShowCancelConfirm(true)} className="w-full flex items-center justify-between gap-3 rounded-2xl border border-[#F87171]/20 bg-[#F87171]/[0.05] p-4">
                  <p className="text-[14px] font-semibold text-[#F87171]">Cancel Event</p>
                  <ChevronRight size={16} className="text-[#F87171]/50" />
                </button>
              ) : (
                <Card className="space-y-3">
                  <p className="text-[13px] font-semibold text-white">Cancel "{event.name}"?</p>
                  <p className="text-[12px] text-white/50">This marks the event as ended. Issued tickets are unaffected.</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setShowCancelConfirm(false)} className="flex-1 min-h-[40px] rounded-full bg-white/[0.07] text-[13px] font-semibold text-white">Keep</button>
                    <button type="button" onClick={() => { onUpdateEvent({ ...event, status: "Ended" }); showToast("Event cancelled."); setShowCancelConfirm(false); }} className="flex-1 min-h-[40px] rounded-full bg-[#F87171]/20 text-[13px] font-semibold text-[#F87171]">Cancel Event</button>
                  </div>
                </Card>
              )}
            </div>
          )}

        </div>
      </MobileScreen>

      {/* SMS Blast Drawer */}
      <Drawer.Root open={smsDrawerOpen} onOpenChange={setSmsDrawerOpen}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/60 z-40" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 bg-[#111111] border-t border-white/[0.1] rounded-t-[20px] pb-8 max-h-[85vh] flex flex-col focus:outline-none">
            <div className="mx-auto mt-3 mb-4 h-1 w-10 rounded-full bg-white/20 shrink-0" />
            <div className="px-4 overflow-y-auto flex-1">
              <h3 className="text-[17px] font-bold text-white mb-4">Message attendees</h3>
              <div className="posh-segment mb-4">
                <button type="button" onClick={() => setSmsBlastTab("new")} className={smsBlastTab === "new" ? "is-active" : ""}>New</button>
                <button type="button" onClick={() => setSmsBlastTab("past")} className={smsBlastTab === "past" ? "is-active" : ""}>
                  Past ({eventCampaigns.length})
                </button>
              </div>

              {smsBlastTab === "new" && (
                <div className="space-y-4">
                  {smsDrawerOpen && (
                    <AudiencePicker
                      value={blastAudience}
                      onChange={setBlastAudience}
                      events={[event]}
                      channel={blastChannel}
                      lockedEventId={event.id}
                      onPreview={(def, ch) => getTicketingService().previewAudience(def, ch)}
                      onReachable={setBlastReach}
                      onSuggestChannel={setBlastChannel}
                    />
                  )}
                  <MessageComposer
                    channel={blastChannel}
                    onChannel={setBlastChannel}
                    subject={blastSubject}
                    onSubject={setBlastSubject}
                    message={smsMessage}
                    onMessage={setSmsMessage}
                    sampleEvent={event}
                    sampleName={tickets[0]?.customerName.split(" ")[0]}
                  />
                  <div className="flex gap-2 pb-2">
                    <button type="button" onClick={() => setSmsDrawerOpen(false)} className="flex-1 min-h-[48px] rounded-full bg-white/[0.07] border border-white/10 text-[14px] font-semibold text-white">Cancel</button>
                    <button type="button" disabled={!smsMessage.trim() || audienceCount === 0 || smsSending || (blastChannel !== "sms" && !blastSubject.trim())} onClick={handleSendSms} className="flex-1 min-h-[48px] rounded-full bg-[#F5A524] text-black text-[14px] font-bold disabled:opacity-40">
                      {smsSending ? "Sending…" : blastReach == null ? "Counting…" : `Send to ${audienceCount}`}
                    </button>
                  </div>
                </div>
              )}

              {smsBlastTab === "past" && (
                <div className="space-y-2 pb-4">
                  {eventCampaigns.length === 0 ? (
                    <div className="py-10 text-center"><p className="text-[13px] text-white/35">No campaigns sent for this event yet.</p></div>
                  ) : (
                    eventCampaigns.map((c) => (
                      <div key={c.id} className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <p className="text-[13px] font-semibold text-white truncate">{c.name}</p>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${c.status === "sent" ? "bg-[#56D99F]/12 text-[#56D99F]" : "bg-[#F5A524]/12 text-[#F5A524]"}`}>{c.status}</span>
                        </div>
                        <p className="text-[12px] text-white/40 line-clamp-2">{c.message}</p>
                        <p className="text-[11px] text-white/25 mt-1">{c.recipientCount} recipients</p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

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
                <span className="text-[12px] font-semibold text-[#F5A524]">Fan Preview — purchase disabled</span>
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
                onRequestVipTable={async () => { showToast("Purchase disabled in preview."); }}
                onUnlockEvent={async () => { showToast("Purchase disabled in preview."); }}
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

// --- Payouts, Team & GoHighLevel Integration Views ---

function TeamManagementView({
  crew,
  onAddCrew,
  onRemoveCrew,
  onBack,
  showToast,
}: {
  crew: CrewMember[];
  onAddCrew: (member: { name: string; role: string; phone: string }) => Promise<void>;
  onRemoveCrew: (id: string) => Promise<void>;
  onBack: () => void;
  showToast: (m: string) => void;
}) {
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("Door Scanner");
  const [invitePhone, setInvitePhone] = useState("");
  const [showInvite, setShowInvite] = useState(false);

  return (
    <MobileScreen
      header={<MobileHeader title="Crew & Staff" onBack={onBack} />}
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#8C92A0]">
            {crew.length} Active Staff Members
          </span>
          {!showInvite && (
            <Button
              variant="outline"
              className="min-h-[38px] px-4 text-xs"
              onClick={() => setShowInvite(true)}
            >
              + Add Door / VIP Staff
            </Button>
          )}
        </div>

        {showInvite && (
          <Card className="space-y-3 md:max-w-xl">
            <input
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Staff member full name"
              className="co-input py-2.5"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                placeholder="Role"
                className="co-input py-2.5"
              />
              <input
                value={invitePhone}
                onChange={(e) => setInvitePhone(e.target.value)}
                placeholder="Phone"
                className="co-input py-2.5"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setShowInvite(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                onClick={async () => {
                  if (!inviteName.trim()) return;
                  await onAddCrew({
                    name: inviteName.trim(),
                    role: inviteRole.trim() || "Door Scanner",
                    phone: invitePhone.trim() || "(716) 555-0199",
                  });
                  setInviteName("");
                  setInvitePhone("");
                  setShowInvite(false);
                  showToast("Staff member added.");
                }}
              >
                Add Staff
              </Button>
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {crew.map((member) => (
            <Card key={member.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#1B1E27] flex items-center justify-center text-zinc-300 shrink-0">
                  <User size={18} />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[15px] truncate">{member.name}</p>
                  <p className="text-[12px] text-[#8C92A0] truncate">
                    {member.role} · {member.phone}
                  </p>
                </div>
              </div>
              {member.role !== "Owner" && (
                <button
                  type="button"
                  aria-label={`Remove ${member.name}`}
                  onClick={async () => {
                    await onRemoveCrew(member.id);
                    showToast(`${member.name} removed from crew.`);
                  }}
                  className="min-w-[40px] min-h-[40px] rounded-lg bg-[#1B1E27] flex items-center justify-center text-red-400"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </Card>
          ))}
        </div>
      </div>
    </MobileScreen>
  );
}
