import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Database, LogOut, ScanLine, Store, Tickets, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  AutomationRule,
  Campaign,
  CrewMember,
  Customer,
  Event,
  GHLConfig,
  Message,
  Notification,
  Order,
  OperationalStatus,
  Payout,
  ProviderState,
  SecurityConfig,
  ScannerDevice,
  ScannerAssignment,
  TicketRecord,
  TicketTier,
  UserRole,
  Conversation,
  AuditEvent,
  CancellationRequest,
} from "./types";
import { PromoterLayout } from "./components/PromoterViews";
import { CustomerLayout } from "./components/CustomerViews";
import { DoorStaffLayout, ScanOutcome } from "./components/DoorViews";
import { hapticFeedback } from "./components/MobileShell";
import { getTicketingService, type TicketingSnapshot } from "./services";
import { requireSupabase } from "./integrations/supabase/client";
import { StaffSignIn } from "./components/StaffAuthGate";
import { TicketSetupPage } from "./components/TicketSetupPage";
import type { User } from "@supabase/supabase-js";

const EMPTY_PROVIDER_STATE: ProviderState = {
  dataMode: "mock",
  payment: "demo",
  email: "mock",
  sms: "mock",
  offline: false,
};

export default function App() {
  const covertOsBaseUrl = (import.meta.env.VITE_COVERT_OS_URL || "").trim().replace(/\/$/, "");
  const service = useRef(getTicketingService()).current;
  const routeForLocation = () => {
    const path = window.location.pathname;
    if (path.startsWith("/scan"))
      return {
        role: "door" as UserRole,
        tab: "home",
        eventId: null,
        setupEventId: null,
      };
    if (path.startsWith("/events/"))
      return {
        role: "customer" as UserRole,
        tab: "home",
        eventId: decodeURIComponent(path.slice("/events/".length)),
        setupEventId: null,
      };
    if (path === "/tickets" || path.startsWith("/passes"))
      return {
        role: "customer" as UserRole,
        tab: "home",
        eventId: null,
        setupEventId: null,
      };
    const setupMatch = path.match(/^\/app\/events\/([^/]+)\/setup\/?$/);
    if (setupMatch)
      return {
        role: "promoter" as UserRole,
        tab: "events",
        eventId: null,
        setupEventId: decodeURIComponent(setupMatch[1]),
      };
    const tab = path.startsWith("/app/") ? path.slice("/app/".length).split("/")[0] : "home";
    return {
      role: "promoter" as UserRole,
      tab: tab || "home",
      eventId: null,
      setupEventId: null,
    };
  };
  const initialRoute = routeForLocation();
  const [role, setRole] = useState<UserRole>(initialRoute.role);
  const [activeTab, setActiveTabState] = useState<string>(initialRoute.tab);
  const [initialEventId, setInitialEventId] = useState<string | null>(initialRoute.eventId);
  const [setupEventId, setSetupEventId] = useState<string | null>(initialRoute.setupEventId);
  const isDirectPublicEvent = Boolean(initialEventId);
  const isFanPreview =
    role === "customer" && new URLSearchParams(window.location.search).get("preview") === "staff";
  const showStaffSurfaceBar = !isDirectPublicEvent && (role !== "customer" || isFanPreview);
  const [isHydrated, setIsHydrated] = useState(false);
  const [authReady, setAuthReady] = useState(service.mode === "mock");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requiresStaffAuth = service.mode === "supabase" && role !== "customer";

  const [events, setEvents] = useState<Event[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [automations, setAutomations] = useState<AutomationRule[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [crew, setCrew] = useState<CrewMember[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [scannerDevices, setScannerDevices] = useState<ScannerDevice[]>([]);
  const [scannerAssignments, setScannerAssignments] = useState<ScannerAssignment[]>([]);
  const [operationalStatus, setOperationalStatus] = useState<OperationalStatus[]>([]);
  const [cancellationRequests, setCancellationRequests] = useState<CancellationRequest[]>([]);
  const [ghlConfig, setGhlConfig] = useState<GHLConfig>({
    connected: false,
    locationId: "",
    autoSyncContacts: false,
    syncPurchaseTags: false,
    webhookUrl: "",
  });
  const [securityConfig, setSecurityConfig] = useState<{ requirePin: boolean }>({
    requirePin: false,
  });
  const [providerState, setProviderState] = useState<ProviderState>(EMPTY_PROVIDER_STATE);
  const [availableBalance, setAvailableBalance] = useState<number>(0);

  const [userProfile, setUserProfile] = useState<{
    name: string;
    email: string;
    phone: string;
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  };

  const applyBootstrap = (data: Partial<TicketingSnapshot>) => {
    if (data.events) setEvents(data.events);
    if (data.customers) setCustomers(data.customers);
    if (data.tickets) setTickets(data.tickets);
    if (data.orders) setOrders(data.orders);
    if (data.campaigns) setCampaigns(data.campaigns);
    if (data.automations) setAutomations(data.automations);
    if (data.payouts) setPayouts(data.payouts);
    if (data.crew) setCrew(data.crew);
    if (data.messages) setMessages(data.messages);
    if (data.conversations) setConversations(data.conversations);
    if (data.notifications) setNotifications(data.notifications);
    if (data.auditEvents) setAuditEvents(data.auditEvents);
    if (data.scannerDevices) setScannerDevices(data.scannerDevices);
    if (data.scannerAssignments) setScannerAssignments(data.scannerAssignments);
    if (data.operationalStatus) setOperationalStatus(data.operationalStatus);
    if (data.cancellationRequests) setCancellationRequests(data.cancellationRequests);
    if (data.ghlConfig) setGhlConfig(data.ghlConfig);
    if (data.securityConfig) setSecurityConfig(data.securityConfig);
    if (data.providerState) setProviderState(data.providerState);
    if (typeof data.availableBalance === "number") setAvailableBalance(data.availableBalance);
  };

  useEffect(() => {
    if (service.mode === "mock") return;
    const client = requireSupabase();
    void client.auth.getSession().then(({ data }) => {
      setAuthUser(data.session?.user ?? null);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      setAuthUser(session?.user ?? null);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, [service]);

  useEffect(() => {
    if (requiresStaffAuth && (!authReady || !authUser)) {
      if (authReady) setIsHydrated(true);
      return;
    }
    setLoadError(null);
    service
      .bootstrap()
      .then((data) => {
        applyBootstrap(data);
        setIsHydrated(true);
      })
      .catch((error) => {
        setLoadError(error instanceof Error ? error.message : "Unable to load ticketing data.");
        setIsHydrated(true);
      });
  }, [service, requiresStaffAuth, authReady, authUser]);

  useEffect(() => {
    if (service.mode !== "supabase" || !authUser || role === "customer" || events.length === 0)
      return;
    let refreshTimer: number | null = null;
    const unsubscribe = service.subscribeEventSignals(
      events.map((event) => event.id),
      () => {
        if (refreshTimer) window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
          void service
            .refreshEventData()
            .then(applyBootstrap)
            .catch((error) => {
              setLoadError(
                error instanceof Error ? error.message : "Unable to refresh live ticketing status.",
              );
            });
        }, 250);
      },
    );
    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, [service, authUser, role, events.map((event) => event.id).join("|")]);

  useEffect(() => {
    const handlePopState = () => {
      const next = routeForLocation();
      setRole(next.role);
      setActiveTabState(next.tab);
      setInitialEventId(next.eventId);
      setSetupEventId(next.setupEventId);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const reconcile = () => {
      void service.reconcileOfflineScans().then((result) => {
        applyBootstrap(result.snapshot);
        if (result.confirmed || result.conflicts) {
          showToast(
            `${result.confirmed} offline scan${result.confirmed === 1 ? "" : "s"} reconciled${result.conflicts ? ` · ${result.conflicts} conflict${result.conflicts === 1 ? "" : "s"}` : ""}.`,
          );
        }
      });
    };
    window.addEventListener("online", reconcile);
    return () => window.removeEventListener("online", reconcile);
  }, [service]);

  const navigate = (path: string) => {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };

  const setActiveTab = (tab: string) => {
    setActiveTabState(tab);
    if (role === "promoter") navigate(tab === "home" ? "/app" : `/app/${tab}`);
  };

  const requestRoleChange = (targetRole: UserRole) => {
    hapticFeedback("light");
    navigate(
      targetRole === "customer"
        ? "/tickets?preview=staff"
        : targetRole === "door"
          ? "/scan?preview=staff"
          : "/app",
    );
  };

  const handleCreateEvent = async (event: Event) => {
    applyBootstrap(await service.createEvent(event));
  };

  const handleUpdateEvent = async (event: Event) => {
    applyBootstrap(await service.updateEvent(event));
  };

  const handleDeleteEvent = async (id: string) => {
    applyBootstrap(await service.deleteEvent(id));
  };

  const handlePurchaseComplete = async ({
    event,
    tier,
    quantity,
    accessCode,
    promoCode,
    customerInfo,
    marketingConsent,
    demoPaymentResult,
  }: {
    event: Event;
    tier: TicketTier;
    quantity: number;
    accessCode?: string;
    promoCode?: string;
    customerInfo: { name: string; email: string; phone: string };
    marketingConsent?: { email: boolean; sms: boolean };
    demoPaymentResult?: "success" | "cancelled" | "failed";
  }): Promise<TicketRecord> => {
    const data = await service.checkout({
      eventId: event.id,
      tierId: tier.id,
      quantity,
      accessCode,
      promoCode,
      customerInfo,
      demoPaymentResult: demoPaymentResult ?? "success",
      marketingConsent: marketingConsent ?? { email: false, sms: false },
    });
    applyBootstrap(data.snapshot);
    return data.tickets[0];
  };

  const handleUnlockEvent = async (eventId: string, accessCode: string) => {
    applyBootstrap(await service.unlockEvent(eventId, accessCode));
  };

  const handleRequestVipTable = async (payload: {
    eventId: string;
    name: string;
    phone: string;
    email?: string;
    guests: number;
    notes?: string;
  }) => {
    applyBootstrap(await service.submitVipInquiry(payload));
  };

  const handleClaimOrder = async (token: string) => {
    applyBootstrap(await service.claimOrder(token));
  };

  const handleRequestCancellation = async (orderId: string, reason: string) => {
    const result = await service.requestCancellation({ orderId, reason });
    applyBootstrap(result.snapshot);
    return result.requestId;
  };

  const handleResolveCancellation = async (requestId: string, approve: boolean, note?: string) => {
    applyBootstrap(await service.resolveCancellation({ requestId, approve, note }));
  };

  const handleRequestRefund = async (input: {
    orderId: string;
    amount: number;
    reason: string;
  }) => {
    const result = await service.requestRefund(input);
    applyBootstrap(result.snapshot);
    return result.refundId;
  };

  const handleRevokeScannerDevice = async (deviceId: string) => {
    applyBootstrap(await service.revokeScannerDevice(deviceId));
  };

  const handleSetScannerAssignment = async (input: {
    eventId: string;
    userId: string;
    active: boolean;
    validFrom?: string;
    validUntil?: string;
  }) => {
    applyBootstrap(await service.setScannerAssignment(input));
  };

  const handleScanTicket = async (codeOrPayload: string, eventId: string): Promise<ScanOutcome> => {
    const data = await service.scan({
      codeOrPayload,
      eventId,
      deviceId: "mock-door-01",
      offline: !navigator.onLine,
    });
    applyBootstrap(data.snapshot);
    return data.outcome;
  };

  const handleCheckInTicket = async (ticketId: string, eventId: string): Promise<ScanOutcome> => {
    const data = await service.scan({
      ticketId,
      eventId,
      deviceId: "mock-door-01",
      offline: !navigator.onLine,
    });
    applyBootstrap(data.snapshot);
    return data.outcome;
  };

  const handleUndoTicketCheckIn = async (ticketId: string) => {
    applyBootstrap(await service.reverseCheckIn(ticketId));
    showToast("Check-in reversed.");
  };

  const handleIssueWalkUp = async (payload: {
    eventId: string;
    productId: string;
    customerName: string;
    customerPhone: string;
    tierName: string;
    quantity: number;
    pricePaid: number;
    isComp: boolean;
  }): Promise<TicketRecord> => {
    const data = await service.issueWalkUp(payload);
    applyBootstrap(data.snapshot);
    showToast(`${payload.isComp ? "Comp" : "Walk-up"} pass checked in!`);
    return data.ticket;
  };

  const handleAddCustomer = async (customer: Customer) => {
    applyBootstrap(await service.addCustomer(customer));
  };

  const handleUpdateCustomer = async (updated: Customer) => {
    applyBootstrap(await service.updateCustomer(updated));
  };

  const handleSendDirectMessage = async (
    customerId: string,
    payload: { channel: "sms" | "email"; subject?: string; message: string },
  ) => {
    applyBootstrap(await service.messageCustomer(customerId, payload));
  };

  const handleUpdateGhlConfig = async (cfg: Partial<GHLConfig>) => {
    applyBootstrap(await service.updateGhlConfig(cfg));
  };

  const handleSyncAllGHL = async () => {
    applyBootstrap(await service.syncContacts());
  };

  const handleUpdateSecurityConfig = async (cfg: Partial<SecurityConfig>) => {
    applyBootstrap(await service.updateSecurityConfig(cfg));
  };

  const handleSendCampaign = async (campaign: Campaign) => {
    applyBootstrap(await service.createCampaign(campaign));
  };

  const handleDispatchCampaign = async (id: string) => {
    applyBootstrap(await service.dispatchCampaign(id));
  };

  const handleDeleteCampaign = async (id: string) => {
    applyBootstrap(await service.deleteCampaign(id));
  };

  const handleToggleAutomation = async (id: string) => {
    applyBootstrap(await service.toggleAutomation(id));
  };

  const handleUpdateAutomation = async (id: string, patch: Partial<AutomationRule>) => {
    applyBootstrap(await service.updateAutomation(id, patch));
  };

  const handleCreateAutomation = async (rule: Omit<AutomationRule, "id" | "sentCount">) => {
    applyBootstrap(await service.createAutomation(rule));
  };

  const handleDeleteAutomation = async (id: string) => {
    applyBootstrap(await service.deleteAutomation(id));
  };

  const handleBulkCustomers = async (payload: {
    customerIds: string[];
    action: "add-tag" | "sync-ghl" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) => {
    applyBootstrap(await service.bulkCustomers(payload));
  };

  const handleInitiatePayout = async (method: "Standard" | "Instant") => {
    applyBootstrap(await service.initiatePayout(method));
  };

  const handleAddCrew = async (member: { name: string; role: string; phone: string }) => {
    applyBootstrap(await service.addCrew(member));
  };

  const handleRemoveCrew = async (id: string) => {
    applyBootstrap(await service.removeCrew(id));
  };

  const handleMarkNotificationsRead = async () => {
    applyBootstrap(await service.markNotificationsRead());
  };

  const handleSendMessage = async (text: string, conversationId?: string) => {
    const nowTime = new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
    const newMessage: Message = {
      id: `m-${Date.now()}`,
      conversationId: conversationId || "c-general",
      senderId: role === "door" ? "d-active" : "p1",
      senderName: role === "door" ? "Door Crew" : "Covert Ops HQ",
      senderRole: role,
      text,
      timestamp: nowTime,
    };
    applyBootstrap(await service.sendStaffMessage(newMessage));
  };

  const handleResetDemo = async () => {
    applyBootstrap(await service.resetDemo());
    showToast("Demo data reset to the Covert Tickets baseline.");
  };

  if (requiresStaffAuth && authReady && !authUser) {
    return <StaffSignIn errorMessage={loadError} />;
  }

  if (!isHydrated || (requiresStaffAuth && !authReady)) {
    return (
      <div className="min-h-dvh bg-background text-foreground flex items-center justify-center">
        <div className="text-center">
          <div className="w-9 h-9 rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524] animate-spin mx-auto mb-4" />
          <p className="text-[13px] font-bold uppercase tracking-[0.18em]">
            Loading Covert Tickets
          </p>
          <p className="text-[12px] text-[#7D8390] mt-1">Checking the shared ticketing workspace</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh w-full bg-background text-foreground flex flex-col">
      <div className="w-full h-dvh bg-background flex flex-col overflow-hidden relative">
        {/* Staff surface preview bar. Public storefront and event links stay consumer-only. */}
        {showStaffSurfaceBar && (
          <div className="co-surface-bar min-h-[58px] shrink-0 px-3 md:px-5 lg:px-6 py-2 flex items-center justify-between gap-3 z-40">
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-[15px] font-black text-primary">
                C
              </div>
              <div className="min-w-0">
                <p className="text-[13px] md:text-[14px] font-bold text-foreground whitespace-nowrap">
                  Covert Tickets
                </p>
                <span className="hidden sm:flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground whitespace-nowrap">
                  <Database size={12} aria-hidden="true" />
                  {providerState.dataMode === "mock" ? "Preview workspace" : "Shared Supabase"}
                </span>
              </div>
            </div>
            <nav
              className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-x-auto no-scrollbar"
              aria-label="Preview product surfaces"
            >
              {(
                [
                  {
                    id: "promoter",
                    label: "Operations",
                    shortLabel: "Ops",
                    href: "/app",
                    icon: Tickets,
                  },
                  {
                    id: "customer",
                    label: "Fan Store",
                    shortLabel: "Fans",
                    href: "/tickets?preview=staff",
                    icon: Store,
                  },
                  {
                    id: "door",
                    label: "Door Scanner",
                    shortLabel: "Scanner",
                    href: "/scan?preview=staff",
                    icon: ScanLine,
                  },
                ] as const
              ).map((surface) => {
                const Icon = surface.icon;
                return (
                  <a
                    key={surface.id}
                    href={surface.href}
                    className={`co-surface-link ${role === surface.id ? "is-active" : ""}`}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span className="sm:hidden">{surface.shortLabel}</span>
                    <span className="hidden sm:inline">{surface.label}</span>
                  </a>
                );
              })}
            </nav>
            <div className="flex shrink-0 items-center gap-1.5">
              {service.mode === "mock" && (
                <button
                  type="button"
                  aria-label="Reset preview data"
                  onClick={handleResetDemo}
                  className="hidden lg:flex min-h-9 items-center gap-1.5 px-3 rounded-lg border border-border text-[12px] font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  <RotateCcw size={13} aria-hidden="true" /> Reset
                </button>
              )}
              {service.mode === "supabase" && authUser && (
                <button
                  type="button"
                  aria-label="Sign out"
                  onClick={() => void requireSupabase().auth.signOut()}
                  className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
                >
                  <LogOut size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Active Role Experience */}
        {role === "promoter" &&
        setupEventId &&
        events.find((event) => event.id === setupEventId) ? (
          <TicketSetupPage
            event={events.find((event) => event.id === setupEventId)!}
            onSave={handleUpdateEvent}
            onBack={() => navigate("/app/events")}
            canonicalEventUrl={
              covertOsBaseUrl
                ? `${covertOsBaseUrl}/events/${encodeURIComponent(setupEventId)}`
                : undefined
            }
          />
        ) : (
          role === "promoter" && (
            <PromoterLayout
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              events={events}
              orders={orders}
              onRequestRefund={handleRequestRefund}
              cancellationRequests={cancellationRequests}
              onResolveCancellation={handleResolveCancellation}
              onCreateEvent={handleCreateEvent}
              onUpdateEvent={handleUpdateEvent}
              onDeleteEvent={handleDeleteEvent}
              onOpenTicketSetup={(eventId) =>
                navigate(`/app/events/${encodeURIComponent(eventId)}/setup`)
              }
              customers={customers}
              onAddCustomer={handleAddCustomer}
              onUpdateCustomer={handleUpdateCustomer}
              onBulkCustomers={handleBulkCustomers}
              onSendDirectMessage={handleSendDirectMessage}
              ghlConfig={ghlConfig}
              onUpdateGhlConfig={handleUpdateGhlConfig}
              onSyncAllGHL={handleSyncAllGHL}
              tickets={tickets}
              campaigns={campaigns}
              onSendCampaign={handleSendCampaign}
              onDispatchCampaign={handleDispatchCampaign}
              onDeleteCampaign={handleDeleteCampaign}
              automations={automations}
              onToggleAutomation={handleToggleAutomation}
              onUpdateAutomation={handleUpdateAutomation}
              onCreateAutomation={handleCreateAutomation}
              onDeleteAutomation={handleDeleteAutomation}
              payouts={payouts}
              availableBalance={availableBalance}
              onInitiatePayout={handleInitiatePayout}
              crew={crew}
              onAddCrew={handleAddCrew}
              onRemoveCrew={handleRemoveCrew}
              notifications={notifications}
              onMarkNotificationsRead={handleMarkNotificationsRead}
              messages={messages}
              conversations={conversations}
              auditEvents={auditEvents}
              providerState={providerState}
              scannerDevices={scannerDevices}
              scannerAssignments={scannerAssignments}
              operationalStatus={operationalStatus}
              onRevokeScannerDevice={handleRevokeScannerDevice}
              onSetScannerAssignment={handleSetScannerAssignment}
              onSendMessage={handleSendMessage}
              securityConfig={securityConfig}
              onUpdateSecurityConfig={handleUpdateSecurityConfig}
              onEnterDoorMode={() => requestRoleChange("door")}
              onPreviewCustomerStore={() => requestRoleChange("customer")}
              onResetDemo={handleResetDemo}
              showToast={showToast}
            />
          )
        )}

        {role === "customer" && (
          <CustomerLayout
            events={events}
            tickets={tickets}
            initialEventId={initialEventId}
            onPurchaseComplete={handlePurchaseComplete}
            onUnlockEvent={handleUnlockEvent}
            onClaimOrder={handleClaimOrder}
            onRequestCancellation={handleRequestCancellation}
            onRequestVipTable={handleRequestVipTable}
            userProfile={userProfile}
            setUserProfile={setUserProfile}
            showToast={showToast}
            onSwitchToPromoter={isFanPreview ? () => requestRoleChange("promoter") : undefined}
          />
        )}

        {role === "door" && (
          <DoorStaffLayout
            events={events}
            tickets={tickets}
            onScanTicket={handleScanTicket}
            onCheckInTicket={handleCheckInTicket}
            onUndoTicketCheckIn={handleUndoTicketCheckIn}
            onIssueWalkUp={handleIssueWalkUp}
            messages={messages}
            conversations={conversations}
            onSendMessage={handleSendMessage}
            localChatEnabled={service.mode === "mock"}
            covertOsBaseUrl={covertOsBaseUrl || undefined}
            onExitDoorMode={() => requestRoleChange("promoter")}
          />
        )}

        {/* Global Toast */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="fixed bottom-20 md:bottom-6 left-1/2 md:left-auto md:right-6 -translate-x-1/2 md:translate-x-0 z-50 max-w-[390px] w-[calc(100%-32px)] md:w-auto md:min-w-[300px] bg-[#1B1E27] border border-white/[0.12] text-[#F0F1F5] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 pointer-events-none"
            >
              <CheckCircle2 size={18} className="text-[#34D399] shrink-0" />
              <span className="text-[13px] font-semibold leading-snug">{toast}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
