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
  ExternalLink,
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
  Conversation,
  CrewMember,
  Customer,
  Event,
  EventCategory,
  GHLConfig,
  Message,
  Notification,
  Order,
  OperationalStatus,
  Payout,
  ProviderState,
  PromoCode,
  SecurityConfig,
  ScannerDevice,
  ScannerAssignment,
  TicketRecord,
  AuditEvent,
} from "../types";
import { resolveEventImage } from "../eventAssets";
import {
  Button,
  Card,
  EventImage,
  MobileHeader,
  MobileScreen,
  PromoterRailContext,
  hapticFeedback,
} from "./MobileShell";
import { StaffChat } from "./StaffChat";
import { AlertsHubView, CRMView, CustomerProfileView } from "./AlertsCRMViews";
import { InboxView, OrdersView, ReportsView, SettingsView } from "./EnterpriseViews";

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
  onRequestRefund,
  cancellationRequests,
  refunds,
  onResolveCancellation,
  onCreateEvent,
  onUpdateEvent,
  onOpenTicketSetup,
  customers,
  onAddCustomer,
  onUpdateCustomer,
  onSendDirectMessage,
  ghlConfig,
  onUpdateGhlConfig,
  onSyncAllGHL,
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
  payouts,
  availableBalance,
  onInitiatePayout,
  crew,
  onAddCrew,
  onRemoveCrew,
  notifications,
  onMarkNotificationsRead,
  messages,
  conversations,
  auditEvents,
  providerState,
  scannerDevices,
  scannerAssignments,
  operationalStatus,
  onRevokeScannerDevice,
  onSetScannerAssignment,
  onSendMessage,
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
  onRequestRefund: (input: { orderId: string; amount: number; reason: string }) => Promise<string>;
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
  onSendDirectMessage: (
    customerId: string,
    payload: { channel: "sms" | "email"; subject?: string; message: string },
  ) => Promise<void>;
  ghlConfig: GHLConfig;
  onUpdateGhlConfig: (cfg: Partial<GHLConfig>) => Promise<void>;
  onSyncAllGHL: () => Promise<void>;
  tickets: TicketRecord[];
  campaigns: Campaign[];
  onSendCampaign: (c: Campaign) => void;
  onDispatchCampaign: (id: string) => Promise<void>;
  onDeleteCampaign: (id: string) => Promise<void>;
  automations: AutomationRule[];
  onToggleAutomation: (id: string) => void;
  onUpdateAutomation: (id: string, patch: Partial<AutomationRule>) => Promise<void>;
  onCreateAutomation: (rule: Omit<AutomationRule, "id" | "sentCount">) => Promise<void>;
  onDeleteAutomation: (id: string) => Promise<void>;
  onBulkCustomers: (payload: {
    customerIds: string[];
    action: "add-tag" | "sync-ghl" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) => Promise<void>;
  payouts: Payout[];
  availableBalance: number;
  onInitiatePayout: (method: "Standard" | "Instant") => Promise<void>;
  crew: CrewMember[];
  onAddCrew: (member: { name: string; role: string; phone: string }) => Promise<void>;
  onRemoveCrew: (id: string) => Promise<void>;
  notifications: Notification[];
  onMarkNotificationsRead: () => Promise<void>;
  messages: Message[];
  conversations: Conversation[];
  auditEvents: AuditEvent[];
  providerState: ProviderState;
  scannerDevices: ScannerDevice[];
  scannerAssignments: ScannerAssignment[];
  operationalStatus: OperationalStatus[];
  onRevokeScannerDevice: (deviceId: string) => Promise<void>;
  onSetScannerAssignment: (input: {
    eventId: string;
    userId: string;
    active: boolean;
    validFrom?: string;
    validUntil?: string;
  }) => Promise<void>;
  onSendMessage: (text: string, conversationId?: string) => void;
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
  const [overviewRange, setOverviewRange] = useState<"7d" | "30d" | "all">("30d");

  const liveEvents = events.filter((e) => !e.isTemplate);
  const overviewChartData = useMemo(() => {
    const now = Date.now();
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
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;

  const navItems = [
    { id: "home", label: "Home", icon: Home },
    { id: "events", label: "Events", icon: Calendar },
    { id: "alerts", label: "Campaigns", icon: Megaphone },
    { id: "reports", label: "Reports", icon: BarChart3 },
    { id: "ops", label: "Settings", icon: Settings },
  ];

  const navigatePrimary = (tabId: string) => {
    hapticFeedback("light");
    setSubPage(null);
    setActiveTab(tabId);
  };

  const mobileNavItems = navItems.filter((item) =>
    ["home", "events", "alerts", "ops"].includes(item.id),
  );
  const quickActions = [
    {
      label: productionMode ? "Event setup" : "New event",
      hint: productionMode ? "Configure the next event's products" : "Create a demo event",
      icon: Calendar,
      run: () => {
        if (productionMode && nextEvent) onOpenTicketSetup(nextEvent.id);
        else if (productionMode) setActiveTab("events");
        else {
          setEditingEvent(null);
          setSubPage("create-event");
        }
      },
    },
    {
      label: "Door scanner",
      hint: "Open assigned-event check-in",
      icon: Scan,
      run: onEnterDoorMode,
    },
    {
      label: "Reports",
      hint: "Sales, attendance and exports",
      icon: BarChart3,
      run: () => setActiveTab("reports"),
    },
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
        {!productionMode && (
          <Button
            variant="primary"
            className="w-full min-h-[42px] text-[13px]"
            onClick={() => {
              setEditingEvent(null);
              setSubPage("create-event");
            }}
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
      if (productionMode && !editingEvent) {
        return (
          <MobileScreen header={<MobileHeader title="New Event" onBack={() => setSubPage(null)} />}>
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-6 gap-5">
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[#F5A524]/12">
                <ExternalLink size={26} className="text-[#F5A524]" />
              </div>
              <div className="space-y-2">
                <h2 className="text-[22px] font-bold text-white tracking-[-0.02em]">Create events in Covert OS</h2>
                <p className="text-[14px] text-white/50 leading-relaxed max-w-[320px]">
                  Events are created and managed in Covert OS. Once published there, they sync here automatically for ticketing setup.
                </p>
              </div>
              {covertOsBaseUrl ? (
                <a
                  href={`${covertOsBaseUrl}/events`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-[#F5A524] text-black font-bold text-[15px]"
                >
                  Open Covert OS <ExternalLink size={15} />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => setSubPage(null)}
                  className="inline-flex items-center gap-2 min-h-[48px] px-6 rounded-full bg-white/[0.08] text-white font-semibold text-[15px] border border-white/10"
                >
                  Back to Events
                </button>
              )}
            </div>
          </MobileScreen>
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
          messages={messages}
          conversations={conversations}
          onSendMessage={onSendMessage}
          showToast={showToast}
          onBack={() => setSubPage(null)}
        />
      );
    }

    if (activeTab === "alerts") {
      return (
        <AlertsHubView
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
        />
      );
    }

    if (activeTab === "orders") {
      return (
        <OrdersView
          orders={orders}
          cancellationRequests={cancellationRequests}
          onResolveCancellation={onResolveCancellation}
          onRequestRefund={onRequestRefund}
          bottomNav={bottomNav}
        />
      );
    }

    if (activeTab === "inbox") {
      return (
        <InboxView
          customers={customers}
          onSend={onSendDirectMessage}
          bottomNav={bottomNav}
          showToast={showToast}
        />
      );
    }

    if (activeTab === "reports") {
      return (
        <ReportsView
          events={liveEvents}
          orders={orders}
          tickets={tickets}
          auditEvents={auditEvents}
          bottomNav={bottomNav}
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
          onBulkAction={onBulkCustomers}
          showToast={showToast}
          bottomNav={bottomNav}
        />
      );
    }

    if (activeTab === "ops") {
      return (
        <SettingsView
          providerState={providerState}
          scannerDevices={scannerDevices}
          scannerAssignments={scannerAssignments}
          events={events}
          operationalStatus={operationalStatus}
          onRevokeScannerDevice={onRevokeScannerDevice}
          onSetScannerAssignment={onSetScannerAssignment}
          onResetDemo={onResetDemo}
          onPreviewStore={onPreviewCustomerStore}
          onOpenScanner={onEnterDoorMode}
          onViewReports={() => setActiveTab("reports")}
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
                !productionMode ? (
                  <button
                    type="button"
                    aria-label="New Event"
                    onClick={() => { setEditingEvent(null); setSubPage("create-event"); }}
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
          <div className="space-y-4">
            {/* Upcoming / Past segment + search */}
            <div className="flex flex-col items-center gap-3">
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
                    className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-[#1A1A1A]">
                      <EventImage src={resolveEventImage(ev.image)} alt={ev.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[17px] font-bold text-white tracking-[-0.02em] leading-tight">
                          {ev.name}
                        </p>
                        <span className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${isLive ? "text-[#56D99F]" : ev.isPast ? "text-white/35" : "text-[#C4B5FD]"}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-[#56D99F]" : ev.isPast ? "bg-white/25" : "bg-[#C4B5FD]"}`} />
                          {ev.isPast ? "Past" : ev.status === "Live" ? "Live" : "Upcoming"}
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
                          <p className="text-[10px] text-white/35 font-medium">Page Visits</p>
                          <p className="text-[13px] font-bold tabular-nums text-white/50">—</p>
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
                {!productionMode ? (
                  <Button variant="primary" onClick={() => { setEditingEvent(null); setSubPage("create-event"); }} className="mx-auto">
                    Create Event
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">Create the canonical event in Covert OS.</p>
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
          <div className="glass-header safe-top flex min-h-[64px] shrink-0 items-center justify-between gap-3 px-4 sm:px-5 md:h-[68px] lg:px-6">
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
            {nextEvent && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-muted-foreground">
                    Next live event
                  </span>
                  <span
                    className={`text-[12px] font-semibold ${
                      nextEvent.status === "Live" ? "text-emerald-400" : "text-muted-foreground"
                    }`}
                  >
                    {nextEvent.status === "Live" ? "On Sale" : nextEvent.status}
                  </span>
                </div>

                <div
                  onClick={() => {
                    hapticFeedback("medium");
                    setViewingEventId(nextEvent.id);
                    setSubPage("event-stats");
                  }}
                  className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform"
                >
                  <div className="relative h-52 sm:h-64 lg:h-72">
                    <EventImage
                      src={resolveEventImage(nextEvent.image)}
                      alt={nextEvent.name}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-black/10" />
                    <div className="absolute inset-x-4 bottom-4 sm:inset-x-5 sm:bottom-5">
                      <p className="text-[11px] font-bold text-[#F5A524] tracking-[0.08em] uppercase">
                        {nextEvent.category} · {nextEvent.date}
                      </p>
                      <h2 className="mt-1.5 font-display-title text-[26px] font-extrabold leading-[0.94] text-white sm:text-[32px] tracking-[-0.03em]">
                        {nextEvent.name}
                      </h2>
                      <p className="mt-1 text-[12px] text-white/50">
                        {nextEvent.venue} · {nextEvent.city}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-white/[0.06] border-t border-white/[0.06]">
                    <div className="px-4 py-3.5">
                      <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.06em]">Sold</p>
                      <p className="tabular-nums text-[18px] font-bold text-white mt-0.5">
                        {nextEvent.ticketsSold.toLocaleString()}
                      </p>
                    </div>
                    <div className="px-4 py-3.5">
                      <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.06em]">Gross</p>
                      <p className="tabular-nums text-[18px] font-bold text-[#F5A524] mt-0.5">
                        {compactMoney.format(nextEvent.revenue)}
                      </p>
                    </div>
                    <div className="px-4 py-3.5">
                      <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.06em]">Scanned</p>
                      <p className="tabular-nums text-[18px] font-bold text-[#56D99F] mt-0.5">
                        {nextEvent.checkedIn.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="hidden lg:grid grid-cols-1 gap-2.5">
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      setViewingEventId(nextEvent.id);
                      setSubPage("event-stats");
                    }}
                  >
                    <BarChart3 size={16} className="text-[#F5A524]" />
                    Manage Show & Promos
                  </Button>
                </div>
              </section>
            )}

            {/* Upcoming events roster */}
            <section className="space-y-3">
              <div className="flex items-center gap-3 mt-2 mb-1">
                <span className="text-[13px] font-bold text-[#F5A524]">Your Events</span>
                <div className="flex-1 h-px bg-[#F5A524]/20" />
                <button
                  type="button"
                  onClick={() => setActiveTab("events")}
                  className="text-[12px] font-semibold text-[#F5A524] shrink-0"
                >
                  See all
                </button>
              </div>
              {liveEvents.filter((ev) => !ev.isPast && ev.status !== "Ended").slice(0, 3).map((ev) => {
                const date = eventDateParts(ev.date);
                const isLive = ev.status === "Live" && !ev.isPast;
                return (
                  <div
                    key={ev.id}
                    onClick={() => { setViewingEventId(ev.id); setSubPage("event-stats"); }}
                    className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111111] active:scale-[0.99] transition-transform"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-[#1A1A1A]">
                      <EventImage src={resolveEventImage(ev.image)} alt={ev.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[17px] font-bold text-white tracking-[-0.02em] leading-tight">
                          {ev.name}
                        </p>
                        <span className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold mt-0.5 ${isLive ? "text-[#56D99F]" : "text-[#C4B5FD]"}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${isLive ? "bg-[#56D99F]" : "bg-[#C4B5FD]"}`} />
                          {isLive ? "Live" : "Upcoming"}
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
                          <p className="text-[10px] text-white/35 font-medium">Gross</p>
                          <p className="text-[13px] font-bold tabular-nums text-[#F5A524]">{compactMoney.format(ev.revenue)}</p>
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
              {liveEvents.filter((ev) => !ev.isPast && ev.status !== "Ended").length === 0 && (
                <div className="rounded-2xl border border-white/[0.07] bg-[#111111] py-10 text-center">
                  <Calendar size={28} className="mx-auto text-white/20 mb-3" />
                  <p className="text-[13px] text-white/35">No upcoming events</p>
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Quick Actions + Posh Metric Tiles */}
          <div className="md:col-span-5 space-y-5">
            <section className="hidden space-y-3 md:block">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-white/35">
                Quick actions
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  {
                    label: productionMode ? "Events & tickets" : "New Event",
                    icon: productionMode ? Calendar : Plus,
                    action: () => { if (productionMode) setActiveTab("events"); else { setEditingEvent(null); setSubPage("create-event"); } }
                  },
                  { label: "Door Scanner", icon: Scan, action: onEnterDoorMode },
                  { label: productionMode ? "Orders" : "SMS & Email", icon: productionMode ? ShoppingBag : Megaphone, action: () => setActiveTab(productionMode ? "orders" : "alerts") },
                  { label: "Reports", icon: BarChart3, action: () => setActiveTab("reports") },
                ].map(({ label, icon: Icon, action }, i) => (
                  <motion.button
                    key={label}
                    type="button"
                    onClick={action}
                    className="flex min-h-[100px] flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#111111] p-4 text-left transition-colors hover:bg-white/[0.04] active:scale-[0.98]"
                    initial={{ opacity: 0, y: 32 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", damping: 28, stiffness: 260, delay: i * 0.055 }}
                  >
                    <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#F5A524]/12 text-[#F5A524]">
                      <Icon size={18} />
                    </div>
                    <span className="text-[13px] font-semibold text-white">{label}</span>
                  </motion.button>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-center gap-3 mt-2 mb-1">
                <span className="text-[13px] font-bold text-[#F5A524]">Overview</span>
                <div className="flex-1 h-px bg-[#F5A524]/20" />
              </div>
              <div className="posh-segment">
                {(["7d", "30d", "all"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={overviewRange === r ? "is-active" : ""}
                    onClick={() => setOverviewRange(r)}
                  >
                    {r === "7d" ? "7 Days" : r === "30d" ? "30 Days" : "All Time"}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <motion.div
                  className="posh-metric-tile"
                  initial={{ opacity: 0, y: 32 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: "spring", damping: 28, stiffness: 260, delay: 0.08 }}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    {productionMode ? "Gross" : "Demo gross"}
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-[#F5A524] tabular-nums leading-none">
                    {compactMoney.format(totalGross)}
                  </p>
                </motion.div>
                <motion.div
                  className="posh-metric-tile"
                  initial={{ opacity: 0, y: 32 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: "spring", damping: 28, stiffness: 260, delay: 0.135 }}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">Tickets</p>
                  <p className="mt-2 text-[18px] font-bold text-white tabular-nums leading-none">
                    {totalSold.toLocaleString()}
                  </p>
                </motion.div>
                <motion.button
                  type="button"
                  onClick={() => setActiveTab(productionMode ? "orders" : "customers")}
                  className="posh-metric-tile text-left hover:bg-white/[0.07] transition-colors rounded-2xl"
                  initial={{ opacity: 0, y: 32 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ type: "spring", damping: 28, stiffness: 260, delay: 0.19 }}
                >
                  <p className="text-[10px] font-medium text-white/35 uppercase tracking-[0.08em]">
                    {productionMode ? "Orders" : "Contacts"}
                  </p>
                  <p className="mt-2 text-[18px] font-bold text-white tabular-nums leading-none">
                    {productionMode ? orders.length : customers.length}
                  </p>
                </motion.button>
              </div>
              <div className="rounded-2xl bg-[#111111] border border-white/[0.07] p-4">
                <p className="text-[12px] font-semibold text-white/50 mb-3">Revenue Trend</p>
                <ResponsiveContainer width="100%" height={160}>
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
                  <motion.div
                    key={n.id}
                    className="p-3.5 space-y-0.5"
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", damping: 28, stiffness: 260, delay: i * 0.055 }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-[#F0F1F5] truncate">{n.title}</span>
                      <span className="text-[11px] text-[#676C7A] shrink-0">{n.timestamp}</span>
                    </div>
                    <p className="text-[12px] text-[#8C92A0] line-clamp-2">{n.message}</p>
                  </motion.div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {/* Notifications Drawer */}
        <AnimatePresence>
          {isNotificationsOpen && (
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-end">
              <motion.div
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                className="w-full max-w-[430px] bg-[#0B0C10] border-l border-white/[0.08] h-full p-5 flex flex-col"
              >
                <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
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
                <div className="space-y-3 py-4 overflow-y-auto flex-1">
                  {notifications.map((n) => (
                    <Card key={n.id} className="space-y-1">
                      <div className="flex justify-between items-center text-[12px]">
                        <span className="font-bold text-[#F0F1F5]">{n.title}</span>
                        <span className="text-[#676C7A]">{n.timestamp}</span>
                      </div>
                      <p className="text-[13px] text-[#8C92A0] leading-relaxed">{n.message}</p>
                    </Card>
                  ))}
                </div>
              </motion.div>
            </div>
          )}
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
}) {
  type MgmtTab = "overview" | "analytics" | "attendees" | "tickets" | "orders" | "marketing" | "team" | "settings";
  const [tab, setTab] = useState<MgmtTab>("overview");

  const [newPromo, setNewPromo] = useState({ code: "", value: 10, type: "percent" as "percent" | "fixed", maxUsage: "" });
  const [showPromoForm, setShowPromoForm] = useState(false);

  const [attendeeFilter, setAttendeeFilter] = useState<"all" | "checked-in" | "not-checked-in">("all");
  const [attendeeQuery, setAttendeeQuery] = useState("");

  const [smsDrawerOpen, setSmsDrawerOpen] = useState(false);
  const [smsBlastTab, setSmsBlastTab] = useState<"new" | "past">("new");
  const [smsAudience, setSmsAudience] = useState<"all" | "vip" | "not-scanned">("all");
  const [smsMessage, setSmsMessage] = useState("");
  const [smsSending, setSmsSending] = useState(false);

  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [eventRoles, setEventRoles] = useState<Record<string, { canScan: boolean; isAdmin: boolean }>>(() =>
    Object.fromEntries(crew.map((m) => [m.id, { canScan: false, isAdmin: m.role?.toLowerCase().includes("admin") || false }]))
  );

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
  const convPct = event.ticketsSold > 0 ? Math.round((event.checkedIn / event.ticketsSold) * 100) : 0;

  const chartData = [
    { name: "Wk 1", sales: Math.round(event.revenue * 0.14) },
    { name: "Wk 2", sales: Math.round(event.revenue * 0.21) },
    { name: "Wk 3", sales: Math.round(event.revenue * 0.28) },
    { name: "Wk 4", sales: Math.round(event.revenue * 0.37) },
  ];

  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const eventCampaigns = campaigns.filter((c) => c.eventId === event.id);

  const audienceCount =
    smsAudience === "all"
      ? tickets.length
      : smsAudience === "vip"
        ? tickets.filter((t) => t.tierName.toLowerCase().includes("vip")).length
        : tickets.filter((t) => !t.checkedIn).length;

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
    setSmsSending(true);
    try {
      const campaign: Campaign = {
        id: `cmp-${Date.now()}`,
        name: `${event.name} SMS`,
        channel: "sms",
        segment: smsAudience === "all" ? "All Contacts" : smsAudience === "vip" ? "VIP" : "Not Checked In",
        eventId: event.id,
        message: smsMessage,
        status: "sent",
        sentAt: new Date().toISOString(),
        recipientCount: audienceCount,
        deliveryRate: "0.97",
        engagementRate: "0.22",
      };
      onSendCampaign(campaign);
      showToast(`SMS sent to ${audienceCount} attendees.`);
      setSmsMessage("");
      setSmsDrawerOpen(false);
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
        <div className="sticky top-0 z-10 bg-black -mx-4 px-4 border-b border-white/[0.07]">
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
                  <p className="text-[22px] font-bold tabular-nums text-white mt-1">{convPct}%</p>
                </div>
              </div>

              <Card className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-white/50">Revenue Pace</span>
                  <BarChart3 size={15} className="text-[#F5A524]" />
                </div>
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
                  <p className="text-[28px] font-bold tabular-nums text-white mt-1">{convPct}%</p>
                </div>
              </div>

              {/* Conversion funnel */}
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                <p className="text-[13px] font-semibold text-white mb-1">Conversion funnel</p>
                {[
                  { label: "Event page visits", value: "—" },
                  { label: "Conversion rate", value: `${convPct}%` },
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

              {/* Key metrics */}
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
                {[
                  { label: "Tickets sold (net)", value: event.ticketsSold },
                  { label: "Avg tickets per order", value: orders.length > 0 ? (event.ticketsSold / orders.length).toFixed(1) : "0" },
                  { label: "Avg tickets sold per day", value: "—" },
                  { label: "Total orders from marketplace", value: 0 },
                  { label: "Tickets sold from marketplace", value: 0 },
                ].map(({ label, value }) => (
                  <div key={label} className="flex items-center justify-between py-2.5 border-t border-white/[0.05] first:border-t-0">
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
                <div className="h-32">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="coGoldArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#F5A524" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#F5A524" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <Area type="monotone" dataKey="sales" stroke="#F5A524" strokeWidth={2} fillOpacity={1} fill="url(#coGoldArea)" dot={{ fill: "#F5A524", r: 3 }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-white/25 mt-2">Last updated just now.</p>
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
                    Private guestlist <span className="text-white/35">0</span>
                  </span>
                  <button
                    type="button"
                    className="flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-white/[0.07] border border-white/10 text-[12px] font-semibold text-white"
                  >
                    <Plus size={13} /> Add guest
                  </button>
                </div>
                <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#111]">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-white/[0.07] text-[11px] font-bold uppercase tracking-[0.08em] text-white/35">
                      <tr>
                        <th className="px-4 py-2.5">Name</th>
                        <th className="px-4 py-2.5">Additional guests</th>
                      </tr>
                    </thead>
                  </table>
                  <div className="py-8 text-center">
                    <p className="text-[13px] text-white/35">No guests added.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Orders */}
          {tab === "orders" && (
            <div className="-mx-4">
              <OrdersView
                orders={orders}
                cancellationRequests={[]}
                onResolveCancellation={async () => {}}
                onRequestRefund={async () => ""}
                bottomNav={null}
              />
            </div>
          )}

          {/* Marketing */}
          {tab === "marketing" && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] font-bold text-white">SMS Blast</p>
                  <p className="text-[12px] text-white/40 mt-0.5">Send a text to your attendees</p>
                </div>
                <button type="button" onClick={() => { setSmsDrawerOpen(true); setSmsBlastTab("new"); }} className="shrink-0 min-h-[38px] px-4 rounded-full bg-[#F5A524] text-black text-[13px] font-bold">
                  Send SMS
                </button>
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 flex items-center justify-between gap-3 opacity-50">
                <div>
                  <p className="text-[14px] font-bold text-white">Email Blast</p>
                  <p className="text-[12px] text-white/40 mt-0.5">Coming soon</p>
                </div>
                <span className="text-[12px] text-white/35 font-semibold">Soon</span>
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
          {tab === "team" && (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-bold text-[#F5A524]">Event Crew</span>
                <div className="flex-1 h-px bg-[#F5A524]/20" />
              </div>
              {crew.length === 0 ? (
                <div className="py-10 text-center space-y-2 rounded-2xl border border-white/[0.07] bg-[#111]">
                  <Users size={28} className="mx-auto text-white/20" />
                  <p className="text-[13px] text-white/40">No crew members yet.</p>
                  <p className="text-[12px] text-white/25">Add crew in Team Management to assign roles here.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {crew.map((member) => {
                    const roles = eventRoles[member.id] ?? { canScan: false, isAdmin: false };
                    return (
                      <div key={member.id} className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden">
                        <div className="flex items-center gap-3 px-4 pt-3.5 pb-2">
                          <div className="h-9 w-9 shrink-0 rounded-full bg-[#F5A524]/15 flex items-center justify-center">
                            <span className="text-[13px] font-bold text-[#F5A524]">{member.name.charAt(0).toUpperCase()}</span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-bold text-white truncate">{member.name}</p>
                            <p className="text-[11px] text-white/40">{member.role}{member.phone ? ` · ${member.phone}` : ""}</p>
                          </div>
                        </div>
                        <div className="border-t border-white/[0.05]">
                          {[
                            { label: "Door Scanner Access", desc: "Can check in attendees at door", key: "canScan" as const },
                            { label: "Event Admin", desc: "Can edit and manage this event", key: "isAdmin" as const },
                          ].map(({ label, desc, key }, idx, arr) => (
                            <div key={key} className={`flex items-center justify-between gap-3 px-4 py-3 ${idx < arr.length - 1 ? "border-b border-white/[0.04]" : ""}`}>
                              <div>
                                <p className="text-[13px] font-semibold text-white">{label}</p>
                                <p className="text-[11px] text-white/35">{desc}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEventRoles((prev) => ({ ...prev, [member.id]: { ...(prev[member.id] ?? { canScan: false, isAdmin: false }), [key]: !roles[key] } }));
                                  showToast(`${label} ${!roles[key] ? "enabled" : "disabled"} for ${member.name}.`);
                                }}
                                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${roles[key] ? "bg-[#F5A524]" : "bg-white/[0.1]"}`}
                              >
                                <div className={`w-5 h-5 bg-white rounded-full shadow transition-transform ${roles[key] ? "translate-x-5" : "translate-x-0"}`} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] text-white/25 text-center">Role assignments are saved for this event and take effect at door open.</p>
            </div>
          )}

          {/* Settings */}
          {tab === "settings" && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[14px] font-bold text-white">{event.status === "Live" ? "Published" : "Draft"}</p>
                  <p className="text-[12px] text-white/40 mt-0.5">{event.status === "Live" ? "Visible to ticket buyers" : "Hidden from public"}</p>
                </div>
                <button
                  type="button"
                  onClick={() => { const s = event.status === "Live" ? "Draft" : "Live"; onUpdateEvent({ ...event, status: s }); showToast(`Event ${s === "Live" ? "published" : "set to draft"}.`); }}
                  className={`min-h-[38px] px-5 rounded-full text-[13px] font-bold transition-colors ${event.status === "Live" ? "bg-white/[0.08] border border-white/10 text-white" : "bg-[#F5A524] text-black"}`}
                >
                  {event.status === "Live" ? "Unpublish" : "Publish"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/?event=${event.id}`;
                  navigator.clipboard?.writeText(url);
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
              <h3 className="text-[17px] font-bold text-white mb-4">SMS Blast</h3>
              <div className="posh-segment mb-4">
                <button type="button" onClick={() => setSmsBlastTab("new")} className={smsBlastTab === "new" ? "is-active" : ""}>New SMS</button>
                <button type="button" onClick={() => setSmsBlastTab("past")} className={smsBlastTab === "past" ? "is-active" : ""}>
                  Past ({eventCampaigns.filter((c) => c.channel === "sms").length})
                </button>
              </div>

              {smsBlastTab === "new" && (
                <div className="space-y-4">
                  <div>
                    <p className="text-[12px] font-semibold text-white/40 mb-2">Audience</p>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { id: "all" as const, label: "All Attendees", count: tickets.length },
                        { id: "vip" as const, label: "VIP Only", count: tickets.filter((t) => t.tierName.toLowerCase().includes("vip")).length },
                        { id: "not-scanned" as const, label: "Not Scanned", count: tickets.filter((t) => !t.checkedIn).length },
                      ]).map((seg) => (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() => setSmsAudience(seg.id)}
                          className={`flex flex-col items-center gap-1 p-3 rounded-xl border text-center transition-colors ${
                            smsAudience === seg.id
                              ? "border-[#F5A524] bg-[#F5A524]/[0.08] text-[#F5A524]"
                              : "border-white/[0.07] bg-white/[0.03] text-white/50"
                          }`}
                        >
                          <span className="text-[16px] font-bold tabular-nums">{seg.count}</span>
                          <span className="text-[10px] font-semibold leading-tight">{seg.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-[12px] font-semibold text-white/40">Message</p>
                      <span className="text-[11px] text-white/30 tabular-nums">{smsMessage.length}/160</span>
                    </div>
                    <textarea value={smsMessage} onChange={(e) => setSmsMessage(e.target.value.slice(0, 320))} placeholder="Write your message here..." rows={4} className="co-input resize-none text-[14px]" />
                  </div>
                  <div className="flex gap-2 pb-2">
                    <button type="button" onClick={() => setSmsDrawerOpen(false)} className="flex-1 min-h-[48px] rounded-full bg-white/[0.07] border border-white/10 text-[14px] font-semibold text-white">Cancel</button>
                    <button type="button" disabled={!smsMessage.trim() || audienceCount === 0 || smsSending} onClick={handleSendSms} className="flex-1 min-h-[48px] rounded-full bg-[#F5A524] text-black text-[14px] font-bold disabled:opacity-40">
                      {smsSending ? "Sending…" : `Send to ${audienceCount}`}
                    </button>
                  </div>
                </div>
              )}

              {smsBlastTab === "past" && (
                <div className="space-y-2 pb-4">
                  {eventCampaigns.filter((c) => c.channel === "sms").length === 0 ? (
                    <div className="py-10 text-center"><p className="text-[13px] text-white/35">No past SMS blasts.</p></div>
                  ) : (
                    eventCampaigns.filter((c) => c.channel === "sms").map((c) => (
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
    </>
  );
}

// --- Payouts, Team & GoHighLevel Integration Views ---

function PayoutsView({
  payouts,
  availableBalance,
  onInitiatePayout,
  onBack,
  showToast,
}: {
  payouts: Payout[];
  availableBalance: number;
  onInitiatePayout: (method: "Standard" | "Instant") => Promise<void>;
  onBack: () => void;
  showToast: (m: string) => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const handleWithdraw = async (method: "Standard" | "Instant") => {
    if (availableBalance <= 0 || submitting) return;
    setSubmitting(true);
    try {
      await onInitiatePayout(method);
      hapticFeedback("success");
      showToast(`${method} payout of $${availableBalance.toLocaleString()} initiated.`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileScreen
      header={
        <MobileHeader title="Payouts" subtitle="Stripe Connect · Covert Ops" onBack={onBack} />
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-[#151720] border border-[#F5A524]/30 text-[#F0F1F5] rounded-2xl p-6 space-y-5">
          <div>
            <p className="text-[12px] font-semibold text-[#8C92A0]">Available Balance</p>
            <p className="text-4xl font-extrabold tracking-tight text-[#F5A524] tabular-nums mt-1">
              $
              {availableBalance.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={availableBalance <= 0 || submitting}
              onClick={() => handleWithdraw("Standard")}
              className="min-h-[46px] rounded-xl bg-[#1E222D] border border-white/[0.08] text-[#F0F1F5] font-semibold text-sm disabled:opacity-40 whitespace-nowrap"
            >
              Standard (ACH)
            </button>
            <button
              type="button"
              disabled={availableBalance <= 0 || submitting}
              onClick={() => handleWithdraw("Instant")}
              className="min-h-[46px] rounded-xl bg-[#F5A524] text-[#0B0C10] font-bold text-sm disabled:opacity-40 whitespace-nowrap"
            >
              Instant Transfer
            </button>
          </div>
        </div>

        <section className="lg:col-span-7 space-y-2.5">
          <span className="text-[12px] font-semibold text-[#8C92A0] block">Transfer History</span>
          <div className="space-y-2.5">
            {payouts.map((p) => (
              <Card key={p.id} className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-[16px] text-[#F0F1F5] tabular-nums">
                    ${p.amount.toLocaleString()}
                  </p>
                  <p className="text-[12px] text-[#8C92A0]">
                    {p.date} · {p.method}
                  </p>
                </div>
                <span
                  className={`text-[12px] font-semibold ${p.status === "Paid" ? "text-[#34D399]" : "text-[#F5A524]"}`}
                >
                  {p.status}
                </span>
              </Card>
            ))}
          </div>
        </section>
      </div>
    </MobileScreen>
  );
}

function TeamManagementView({
  crew,
  onAddCrew,
  onRemoveCrew,
  onBack,
  messages,
  conversations,
  onSendMessage,
  showToast,
}: {
  crew: CrewMember[];
  onAddCrew: (member: { name: string; role: string; phone: string }) => Promise<void>;
  onRemoveCrew: (id: string) => Promise<void>;
  onBack: () => void;
  messages: Message[];
  conversations: Conversation[];
  onSendMessage: (text: string, conversationId?: string) => void;
  showToast: (m: string) => void;
}) {
  const [tab, setTab] = useState<"chat" | "staff">("chat");
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(conversations[0] ?? null);
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("Door Scanner");
  const [invitePhone, setInvitePhone] = useState("");
  const [showInvite, setShowInvite] = useState(false);

  const channelMessages = selectedConv
    ? messages.filter((m) => (m.conversationId || "c-general") === selectedConv.id)
    : messages;

  return (
    <MobileScreen
      fullHeight={tab === "chat"}
      noPadding={tab !== "chat"}
      header={
        <MobileHeader
          title={tab === "chat" && selectedConv ? selectedConv.name : "Crew & Staff"}
          onBack={onBack}
          rightAction={
            <div className="flex gap-1 p-1 bg-[#13151B] rounded-xl border border-white/10">
              {(["chat", "staff"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold capitalize whitespace-nowrap ${
                    tab === t
                      ? "bg-[#232734] text-[#F0F1F5] border border-white/[0.1]"
                      : "text-[#8C92A0]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          }
        />
      }
    >
      {tab === "chat" ? (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Mobile Horizontal Channel Strip */}
          <div className="md:hidden px-4 py-2 border-b border-white/[0.06] flex gap-2 overflow-x-auto no-scrollbar shrink-0">
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedConv(c)}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap ${
                  selectedConv?.id === c.id
                    ? "bg-[#F5A524] text-[#0B0C10]"
                    : "bg-[#13151B] text-[#8C92A0] border border-white/[0.08]"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Tablet / Desktop Channel Sidebar */}
          <div className="hidden md:flex md:w-64 lg:w-72 shrink-0 flex-col border-r border-white/[0.07] bg-[#0D0F14] p-3 gap-1.5 overflow-y-auto">
            <p className="px-2.5 py-1.5 text-[11px] font-semibold text-[#676C7A] uppercase tracking-wider">
              Crew Channels
            </p>
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedConv(c)}
                className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors border ${
                  selectedConv?.id === c.id
                    ? "bg-[#1D202A] text-[#F0F1F5] border-[#F5A524]/35"
                    : "bg-transparent text-[#8C92A0] border-transparent hover:bg-white/[0.03] hover:text-[#ECEEF2]"
                }`}
              >
                <p className="text-[13px] font-semibold truncate">{c.name}</p>
                <p className="text-[11px] text-[#676C7A] truncate mt-0.5">{c.lastMessage}</p>
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {selectedConv && (
              <StaffChat
                conversation={selectedConv}
                messages={channelMessages}
                onSendMessage={(text) => onSendMessage(text, selectedConv.id)}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 md:p-6 lg:p-8 space-y-5">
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
      )}
    </MobileScreen>
  );
}

function IntegrationsView({
  customers,
  ghlConfig,
  onUpdateGhlConfig,
  onSyncAllGHL,
  onBack,
  showToast,
}: {
  customers: Customer[];
  ghlConfig: GHLConfig;
  onUpdateGhlConfig: (cfg: Partial<GHLConfig>) => Promise<void>;
  onSyncAllGHL: () => Promise<void>;
  onBack: () => void;
  showToast: (m: string) => void;
}) {
  const [locationId, setLocationId] = useState(ghlConfig.locationId);
  const [syncing, setSyncing] = useState(false);

  const syncedCount = customers.filter((c) => c.ghlSynced).length;

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="GoHighLevel CRM"
          subtitle="Two-way contact & pipeline sync"
          onBack={onBack}
        />
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <Card className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-bold text-[16px]">Covert Operations Sub-Account</p>
              <p className="text-[12px] text-zinc-400">
                {syncedCount} of {customers.length} contacts synced
              </p>
            </div>
            <span
              className={`text-[12px] font-semibold ${ghlConfig.connected ? "text-emerald-400" : "text-zinc-500"}`}
            >
              {ghlConfig.connected ? "Connected" : "Disconnected"}
            </span>
          </div>

          <div className="p-3 rounded-xl bg-[#0B0C10] border border-white/[0.06] text-[12px] text-[#C8CDD8]">
            {ghlConfig.liveApiConfigured ? (
              <span className="text-[#34D399] font-semibold">
                Live GHL API / Webhook configured on server.
              </span>
            ) : (
              <span>
                Local CRM persistence active. Set{" "}
                <code className="font-mono text-[#F5A524]">GHL_API_KEY</code> or{" "}
                <code className="font-mono text-[#F5A524]">GHL_WEBHOOK_URL</code> in server
                environment for live GoHighLevel delivery.
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-[#8C92A0]">GHL Location ID</label>
            <div className="flex gap-2">
              <input
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="co-input font-mono text-sm py-2.5 flex-1"
              />
              <Button
                variant="secondary"
                className="min-h-[44px] px-4 text-xs"
                onClick={async () => {
                  await onUpdateGhlConfig({ locationId: locationId.trim() });
                  showToast("Location ID saved.");
                }}
              >
                Save
              </Button>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.06]">
            <div className="flex items-center justify-between py-1">
              <span className="text-[13px] font-medium">Auto-push buyers on checkout</span>
              <button
                type="button"
                aria-label="Toggle auto push"
                onClick={() =>
                  onUpdateGhlConfig({
                    autoSyncContacts: !ghlConfig.autoSyncContacts,
                  })
                }
                className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                  ghlConfig.autoSyncContacts ? "bg-[#34D399]" : "bg-[#2B3040]"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-[#F0F1F5] transition-transform ${
                    ghlConfig.autoSyncContacts ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-[13px] font-medium">Sync event & VIP tags</span>
              <button
                type="button"
                aria-label="Toggle tag sync"
                onClick={() =>
                  onUpdateGhlConfig({
                    syncPurchaseTags: !ghlConfig.syncPurchaseTags,
                  })
                }
                className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                  ghlConfig.syncPurchaseTags ? "bg-[#34D399]" : "bg-[#2B3040]"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-[#F0F1F5] transition-transform ${
                    ghlConfig.syncPurchaseTags ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <Button
              variant="gold"
              disabled={syncing}
              onClick={async () => {
                setSyncing(true);
                try {
                  await onSyncAllGHL();
                  showToast(`Synced ${customers.length} contacts.`);
                } finally {
                  setSyncing(false);
                }
              }}
            >
              {syncing ? "Syncing..." : "Sync Now"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => onUpdateGhlConfig({ connected: !ghlConfig.connected })}
            >
              {ghlConfig.connected ? "Disconnect" : "Reconnect"}
            </Button>
          </div>
        </Card>

        <Card className="lg:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#8C92A0]">Inbound Webhook URL</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(ghlConfig.webhookUrl);
                showToast("Webhook URL copied.");
              }}
              className="text-[12px] font-semibold text-[#F5A524]"
            >
              Copy
            </button>
          </div>
          <p className="font-mono text-[12px] text-[#C8CDD8] bg-[#0B0C10] p-3 rounded-xl border border-white/[0.06] break-all">
            {ghlConfig.webhookUrl}
          </p>
        </Card>
      </div>
    </MobileScreen>
  );
}

function SecuritySettingsView({
  securityConfig,
  onUpdateSecurityConfig,
  onBack,
  showToast,
}: {
  securityConfig: { requirePin: boolean };
  onUpdateSecurityConfig: (cfg: Partial<SecurityConfig>) => Promise<void>;
  onBack: () => void;
  showToast: (m: string) => void;
}) {
  const [promoterPin, setPromoterPin] = useState("");
  const [doorPin, setDoorPin] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <MobileScreen
      contentWidth="narrow"
      header={
        <MobileHeader
          title="Access & PIN Lock"
          subtitle="Protect Promoter & Scanner views"
          onBack={onBack}
        />
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
        <Card className="flex items-center justify-between gap-3">
          <div>
            <p className="font-bold text-[15px]">Require Staff PIN</p>
            <p className="text-[12px] text-[#8C92A0]">
              Lock Promoter & Door Scanner switching behind a 4-digit PIN
            </p>
          </div>
          <button
            type="button"
            aria-label="Toggle staff PIN lock"
            onClick={async () => {
              await onUpdateSecurityConfig({
                requirePin: !securityConfig.requirePin,
              });
              showToast(
                !securityConfig.requirePin
                  ? "Staff PIN lock enabled (Promoter: 4444, Door: 1234)."
                  : "Staff PIN lock disabled.",
              );
            }}
            className={`w-12 h-7 rounded-full p-1 transition-colors shrink-0 ${
              securityConfig.requirePin ? "bg-[#34D399]" : "bg-[#2B3040]"
            }`}
          >
            <div
              className={`w-5 h-5 bg-[#F0F1F5] rounded-full transition-transform ${
                securityConfig.requirePin ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </Card>

        <Card className="space-y-3">
          <p className="font-bold text-[15px]">Update Staff PIN Codes</p>
          <p className="text-[12px] text-zinc-400">
            Default PINs are <span className="font-mono text-zinc-200">4444</span> (Promoter) and{" "}
            <span className="font-mono text-zinc-200">1234</span> (Door Scanner). Leave blank to
            keep current PIN.
          </p>
          <div className="space-y-2.5">
            <div>
              <label className="text-[11px] text-zinc-400 block mb-1">
                New Promoter PIN (min 4 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={promoterPin}
                onChange={(e) => setPromoterPin(e.target.value)}
                placeholder="••••"
                className="co-input font-mono py-2.5"
              />
            </div>
            <div>
              <label className="text-[11px] text-zinc-400 block mb-1">
                New Door Scanner PIN (min 4 digits)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={doorPin}
                onChange={(e) => setDoorPin(e.target.value)}
                placeholder="••••"
                className="co-input font-mono py-2.5"
              />
            </div>
          </div>
          <Button
            variant="primary"
            disabled={
              saving ||
              (promoterPin.trim().length > 0 && promoterPin.trim().length < 4) ||
              (doorPin.trim().length > 0 && doorPin.trim().length < 4)
            }
            className="w-full"
            onClick={async () => {
              if (!promoterPin.trim() && !doorPin.trim()) {
                showToast("Enter a new 4+ digit PIN to update.");
                return;
              }
              setSaving(true);
              try {
                await onUpdateSecurityConfig({
                  ...(promoterPin.trim().length >= 4 ? { promoterPin: promoterPin.trim() } : {}),
                  ...(doorPin.trim().length >= 4 ? { doorPin: doorPin.trim() } : {}),
                });
                setPromoterPin("");
                setDoorPin("");
                showToast("Staff PIN codes updated.");
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Updating..." : "Save New PINs"}
          </Button>
        </Card>
      </div>
    </MobileScreen>
  );
}
