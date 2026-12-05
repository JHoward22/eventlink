import React, { useEffect, useRef, useState } from "react";
import { CheckCircle2, Database, RotateCcw } from "lucide-react";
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
  const isPublicEventLink = Boolean(initialEventId) || role === "customer";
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
    navigate(targetRole === "customer" ? "/tickets" : targetRole === "door" ? "/scan" : "/app");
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
      <div className="min-h-dvh bg-[#090A0D] text-[#F2F3F6] flex items-center justify-center">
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
    <div className="min-h-dvh w-full bg-[#080808] text-[#F6F1E7] flex flex-col">
      <div className="w-full h-dvh bg-[#080808] flex flex-col overflow-hidden relative">
        {/* Standalone product context bar (hidden on public event deep-links). */}
        {!isPublicEventLink && (
          <div className="min-h-[68px] shrink-0 px-3 md:px-7 lg:px-10 py-2 bg-[#080808]/90 backdrop-blur-2xl border-b border-white/[0.08] flex items-center justify-between gap-3 z-40">
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#F4B942]/40 bg-[#F4B942]/10 font-display-title text-[19px] font-black text-[#F4B942]">
                C
              </div>
              <div className="min-w-0">
                <p className="text-[13px] md:text-[14px] font-extrabold tracking-[0.08em] text-[#F6F1E7] uppercase whitespace-nowrap">
                  Covert
                </p>
                <span className="hidden sm:flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[#77746F] whitespace-nowrap">
                  <Database size={12} aria-hidden="true" />
                  {providerState.dataMode === "mock"
                    ? "Isolated mock workspace"
                    : "Supabase workspace"}
                </span>
              </div>
            </div>
            {service.mode === "mock" && (
              <button
                type="button"
                onClick={handleResetDemo}
                className="hidden lg:flex min-h-9 items-center gap-1.5 px-3 ml-auto rounded-lg border border-white/[0.09] text-[12px] font-semibold text-[#A7ACB8] hover:text-white hover:border-white/20 transition-colors"
              >
                <RotateCcw size={13} aria-hidden="true" /> Reset demo data
              </button>
            )}
            {service.mode === "mock" ? (
              <div className="grid grid-cols-3 gap-1 p-1 bg-white/[0.04] rounded-full border border-white/[0.09] shrink-0">
                {(
                  [
                    {
                      id: "promoter",
                      label: "Operate",
                      desktopLabel: "Operations",
                    },
                    {
                      id: "customer",
                      label: "Fan Store",
                      desktopLabel: "Fan Store",
                    },
                    {
                      id: "door",
                      label: "Scanner",
                      desktopLabel: "Door Scanner",
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => requestRoleChange(opt.id)}
                    className={`px-2.5 md:px-4 py-2 rounded-full text-[10px] md:text-[11px] font-bold transition-colors whitespace-nowrap ${
                      role === opt.id
                        ? "bg-[#F6F1E7] text-[#080808]"
                        : "text-[#8E8B85] hover:text-[#F6F1E7]"
                    }`}
                  >
                    <span className="md:hidden">{opt.label}</span>
                    <span className="hidden md:inline">{opt.desktopLabel}</span>
                  </button>
                ))}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void requireSupabase().auth.signOut()}
                className="min-h-9 px-3 rounded-lg border border-white/[0.09] text-[12px] font-semibold text-[#A7ACB8] hover:text-white"
              >
                Sign out
              </button>
            )}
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
            onSwitchToPromoter={isPublicEventLink ? undefined : () => requestRoleChange("promoter")}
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
