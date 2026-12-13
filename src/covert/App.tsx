// @ts-nocheck -- ported prototype code; strict types pending
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type AccessInfo,
  AutomationRule,
  Campaign,
  CrewMember,
  Customer,
  Event,
  Notification,
  Order,
  OperationalStatus,
  ProviderState,
  RefundOrderInput,
  SecurityConfig,
  ScannerDevice,
  ScannerAssignment,
  TicketRecord,
  TicketTier,
  UserRole,
  AuditEvent,
  CancellationRequest,
  RefundRecord,
  LegalStatus,
} from "./types";
import { captureTrackingRef } from "./trackingRef";
import { storefrontSlug } from "./fanRoutes";
import { CustomerLayout } from "./components/CustomerViews";
import type { ScanOutcome } from "./components/DoorViews";
import { hapticFeedback, installTapHaptics } from "./haptics";
import { getTicketingService, type TicketingSnapshot } from "./services";
import { EventCreatedError, type EventScreenSave } from "./services/TicketingService";
import { requireSupabase } from "./integrations/supabase/client";
import { isGlobalDemoMode, usesSupabaseAuthentication } from "./demo/demoMode";
import { DEMO_VIEWER_CUSTOMER_ID } from "./demo/demoSeed";
import { DemoBanner } from "./components/DemoBanner";
import { StaffSignIn } from "./components/StaffAuthGate";
import { ChoosePasswordScreen, InvitationPrompt } from "./components/InvitationPrompt";
import { LegalAcceptancePrompt, OrganizationSetup } from "./components/TrustPrompts";
import type { TeamInvitation } from "./types";
// Buyers only download the storefront; staff screens (charts, scanner, PDF export) load on demand.
const PromoterLayout = lazy(() =>
  import("./components/PromoterViews").then((m) => ({ default: m.PromoterLayout })),
);
const DoorStaffLayout = lazy(() =>
  import("./components/DoorViews").then((m) => ({ default: m.DoorStaffLayout })),
);
const EventEditor = lazy(() =>
  import("./components/EventEditor").then((m) => ({ default: m.EventEditor })),
);

function ScreenLoader() {
  return (
    <div className="flex flex-1 items-center justify-center bg-background">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
    </div>
  );
}
import type { User } from "@supabase/supabase-js";
import type { DirectMessageInput } from "./domain/contracts";
import { clearUiHistoryState } from "./uiHistory";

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
  const globalDemo = isGlobalDemoMode();
  const authEnabled = usesSupabaseAuthentication(service.mode);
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
    // The main address is the fan store; signing in there sends staff and door crew to their screens.
    const staffPreview = new URLSearchParams(window.location.search).get("preview") === "staff";
    if (globalDemo && !staffPreview && (path === "/" || path === ""))
      return {
        role: "promoter" as UserRole,
        tab: "home",
        eventId: null,
        setupEventId: null,
      };
    if (path === "/" || path === "" || path === "/tickets" || path.startsWith("/passes"))
      return {
        role: "customer" as UserRole,
        tab: "home",
        eventId: null,
        setupEventId: null,
      };
    // A promoter's page (/<slug>): their events on the fan side, no sign-in needed.
    if (storefrontSlug(path))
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
    const tab = path.startsWith("/app/")
      ? path.slice("/app/".length).split("/")[0]
      : path === "/events" || path.startsWith("/events/")
        ? "events"
        : "home";
    return {
      role: "promoter" as UserRole,
      tab: tab || "home",
      eventId: null,
      setupEventId: null,
    };
  };
  const initialRoute = routeForLocation();
  // A ticket page opened from a tracking link (?ref=) remembers the link before anything counts the visit.
  useState(() => captureTrackingRef());
  const [role, setRole] = useState<UserRole>(initialRoute.role);
  const [activeTab, setActiveTabState] = useState<string>(initialRoute.tab);
  const [initialEventId, setInitialEventId] = useState<string | null>(initialRoute.eventId);
  const [setupEventId, setSetupEventId] = useState<string | null>(initialRoute.setupEventId);
  const isFanPreview =
    role === "customer" && new URLSearchParams(window.location.search).get("preview") === "staff";
  const [isHydrated, setIsHydrated] = useState(false);
  const [authReady, setAuthReady] = useState(!authEnabled);
  const [authUser, setAuthUser] = useState<User | null>(null);
  /** Whose data (and access) has finished loading: decisions about access wait for this. */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  /** The access check itself failed (not the same as having no access). */
  const [accessCheckFailed, setAccessCheckFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const authUserId = authUser?.id ?? null;
  /** Team invitations waiting for this person (null until checked). */
  const [invites, setInvites] = useState<TeamInvitation[] | null>(null);
  const [invitesLater, setInvitesLater] = useState(false);
  const [legalStatus, setLegalStatus] = useState<LegalStatus | null>(null);
  const [legalLaterFor, setLegalLaterFor] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requiresAuth = globalDemo || (service.mode === "supabase" && role !== "customer");

  const [events, setEvents] = useState<Event[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [automations, setAutomations] = useState<AutomationRule[]>([]);
  const [crew, setCrew] = useState<CrewMember[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [scannerDevices, setScannerDevices] = useState<ScannerDevice[]>([]);
  const [scannerAssignments, setScannerAssignments] = useState<ScannerAssignment[]>([]);
  const [operationalStatus, setOperationalStatus] = useState<OperationalStatus[]>([]);
  const [cancellationRequests, setCancellationRequests] = useState<CancellationRequest[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [securityConfig, setSecurityConfig] = useState<{ requirePin: boolean }>({
    requirePin: false,
  });
  const [providerState, setProviderState] = useState<ProviderState>(EMPTY_PROVIDER_STATE);
  const [access, setAccess] = useState<AccessInfo>({
    level: "none",
    finance: false,
    platformAdmin: false,
    canManageTeam: false,
    doorOnly: false,
  });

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
    if (data.crew) setCrew(data.crew);
    if (data.notifications) setNotifications(data.notifications);
    if (data.auditEvents) setAuditEvents(data.auditEvents);
    if (data.scannerDevices) setScannerDevices(data.scannerDevices);
    if (data.scannerAssignments) setScannerAssignments(data.scannerAssignments);
    if (data.operationalStatus) setOperationalStatus(data.operationalStatus);
    if (data.cancellationRequests) setCancellationRequests(data.cancellationRequests);
    if (data.refunds) setRefunds(data.refunds);
    if (data.securityConfig) setSecurityConfig(data.securityConfig);
    if (data.providerState) setProviderState(data.providerState);
    if (data.access) setAccess(data.access);
    if (data.legalStatus) setLegalStatus(data.legalStatus);
  };

  useEffect(() => {
    if (!authEnabled) return;
    const client = requireSupabase();
    void client.auth.getSession().then(({ data }) => {
      const user = data.session?.user ?? null;
      setAuthUser(user);
      if (globalDemo && user) {
        setUserProfile({
          name: "Demo Guest",
          email: "demo.viewer@example.com",
          phone: "+15550100",
        });
      }
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      setAuthUser(user);
      if (globalDemo && user) {
        setUserProfile({
          name: "Demo Guest",
          email: "demo.viewer@example.com",
          phone: "+15550100",
        });
      }
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, [service, authEnabled, globalDemo]);

  useEffect(() => {
    if (requiresAuth && (!authReady || !authUser)) {
      if (authReady) setIsHydrated(true);
      return;
    }
    setLoadError(null);
    setAccessCheckFailed(false);
    setLegalStatus(null);
    setLegalLaterFor(null);
    // Until this load finishes nothing is decided from the previous person's (or a failed) access.
    setLoadedFor(null);
    let current = true;
    const owner = authUserId ?? "signed-out";
    service
      .bootstrap()
      .then((data) => {
        if (!current) return;
        applyBootstrap(data);
        setLoadedFor(owner);
        setIsHydrated(true);
      })
      .catch((error) => {
        if (!current) return;
        setLoadError(error instanceof Error ? error.message : "Unable to load ticketing data.");
        setAccessCheckFailed(Boolean(error && (error as { accessCheck?: boolean }).accessCheck));
        setLoadedFor(owner);
        setIsHydrated(true);
      });
    return () => {
      current = false;
    };
    // Reload for a different person (or Try again), not every time the sign-in token refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, requiresAuth, authReady, authUserId, reloadKey]);

  // Stable key — only changes when the actual set of event IDs changes, preventing
  // the subscription from tearing down and re-registering on every applyBootstrap call.
  const eventIdsKey = useMemo(() => events.map((e) => e.id).join("|"), [events]);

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
  }, [service, authUser, role, eventIdsKey]);

  // New events made in Covert OS (and changes from other devices) show up without restarting:
  // event data reloads when someone comes back to the app and every minute while it's on screen.
  useEffect(() => {
    if (!authUser || role === "customer" || !isHydrated) return;
    let last = Date.now();
    let busy = false;
    const refresh = (force = false) => {
      if (busy || document.visibilityState !== "visible") return;
      if (!force && Date.now() - last < 10_000) return;
      busy = true;
      last = Date.now();
      void service
        .refreshEventData()
        .then(applyBootstrap)
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    };
    const onVisible = () => refresh();
    const onFocus = () => refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => refresh(true), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service, authUserId, role, isHydrated]);

  // Ticket setup opened for an event this screen hasn't loaded yet (just made in Covert OS): load it.
  const [setupLookup, setSetupLookup] = useState<"idle" | "loading" | "missing">("idle");
  const setupEventLoaded = Boolean(
    setupEventId && events.some((event) => event.id === setupEventId),
  );
  useEffect(() => {
    if (!setupEventId || setupEventLoaded || !isHydrated || role !== "promoter") {
      setSetupLookup("idle");
      return;
    }
    let current = true;
    setSetupLookup("loading");
    void service
      .refreshEventData()
      .then((data) => {
        if (!current) return;
        applyBootstrap(data);
        if (!data.events?.some((event) => event.id === setupEventId)) setSetupLookup("missing");
      })
      .catch(() => current && setSetupLookup("missing"));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupEventId, setupEventLoaded, isHydrated, role]);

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

  // A light tick on every tap on phones (Android vibration, iPhone system haptic).
  useEffect(() => installTapHaptics(), []);

  // Door-only staff only ever see the scanner.
  useEffect(() => {
    if (access.doorOnly && role === "promoter") navigate("/scan");
  }, [access.doorOnly, role]);

  // One address for everyone. Signed out on a staff page: sign in on the fan store's profile, then come
  // back. Signed in on the store: owners, managers and full-access staff go to operations, door crew
  // to the scanner, and fans stay on the fan side (they never see a staff screen).
  const [routeAfterSignIn, setRouteAfterSignIn] = useState(false);
  const staffAccess =
    access.level === "owner" || access.level === "manager" || access.level === "full";
  const signedOutOnProtectedPage = requiresAuth && authReady && !authUser;
  useEffect(() => {
    if (!signedOutOnProtectedPage || globalDemo) return;
    const next = `${window.location.pathname}${window.location.search}`;
    replaceRoute(`/?signin=1&next=${encodeURIComponent(next)}`);
  }, [signedOutOnProtectedPage, globalDemo]);
  useEffect(() => {
    if (!authEnabled || !authUser || !isHydrated || loadedFor !== authUserId) return;
    if (accessCheckFailed || loadError) return;
    if (role === "customer") {
      if (isFanPreview) return;
      const params = new URLSearchParams(window.location.search);
      const path = window.location.pathname;
      const atStoreHome = path === "/" || path === "" || path === "/tickets";
      if (!atStoreHome && !routeAfterSignIn) return;
      setRouteAfterSignIn(false);
      const next = params.get("next") || "";
      const safeNext = /^\/(app|scan)(\/|\?|$)/.test(next) ? next : "";
      if (staffAccess) replaceRoute(safeNext || "/app");
      else if (access.doorOnly) replaceRoute(safeNext.startsWith("/scan") ? safeNext : "/scan");
      return;
    }
    // Signed-in people without a team stay on /app so they can create an organization.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authUserId,
    isHydrated,
    loadedFor,
    role,
    access.level,
    access.doorOnly,
    routeAfterSignIn,
    accessCheckFailed,
    loadError,
    invites,
    invitesLater,
  ]);

  useEffect(() => {
    if (service.mode !== "supabase" || globalDemo || !authUserId) {
      setInvites([]);
      return;
    }
    let current = true;
    setInvites(null);
    service
      .listMyInvitations()
      .then((list) => current && setInvites(list))
      .catch(() => current && setInvites([]));
    return () => {
      current = false;
    };
  }, [service, globalDemo, authUserId, reloadKey]);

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

  /** Swap the address without adding a Back step (used when sending someone to their screens). */
  const replaceRoute = (path: string) => {
    window.history.replaceState(clearUiHistoryState(window.history.state), "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };

  const navigate = (path: string) => {
    // Count in-app steps so a Back button knows it can go back instead of leaving the app.
    const depth = Number(
      (window.history.state as { covertDepth?: number } | null)?.covertDepth ?? 0,
    );
    window.history.pushState(
      { ...clearUiHistoryState(window.history.state), covertDepth: depth + 1 },
      "",
      path,
    );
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
        ? "/?preview=staff"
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

  /** The event screen's save: creates or updates the event and its tickets. */
  const handleSaveEventScreen = async (input: EventScreenSave) => {
    try {
      const { eventId, snapshot } = await service.saveEventScreen(input);
      applyBootstrap(snapshot);
      return eventId;
    } catch (error) {
      // Created but the tickets weren't saved: load the new event so the screen keeps editing it.
      if (error instanceof EventCreatedError)
        applyBootstrap(await service.refreshEventData().catch(() => service.bootstrap()));
      throw error;
    }
  };

  const handleUploadFlyer = (image: Blob, eventId: string | null) =>
    service.uploadEventFlyer(image, eventId);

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
    buyerTermsVersion,
    marketingConsent,
    demoPaymentResult,
  }: {
    event: Event;
    tier: TicketTier;
    quantity: number;
    accessCode?: string;
    promoCode?: string;
    customerInfo: { name: string; email: string; phone: string };
    buyerTermsVersion: string;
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
      buyerTermsVersion,
      demoPaymentResult: demoPaymentResult ?? "success",
      marketingConsent: marketingConsent ?? { email: false, sms: false },
    });
    if (data.redirectUrl) {
      // Paid tickets: Stripe Checkout takes over; the order is created when Stripe confirms payment.
      window.location.assign(data.redirectUrl);
      return new Promise<TicketRecord>(() => undefined);
    }
    applyBootstrap(data.snapshot);
    return data.tickets[0];
  };

  const handleConfirmPaidCheckout = async (sessionId: string) => {
    const result = await service.confirmPaidCheckout(sessionId);
    if (result.status === "confirmed") applyBootstrap(result.snapshot);
    return result.status;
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

  const handleRefundOrder = async (input: RefundOrderInput) => {
    const result = await service.refundOrder(input);
    applyBootstrap(result.snapshot);
    return { status: result.status };
  };

  const handleSendDirectMessage = async (customerId: string, message: DirectMessageInput) => {
    applyBootstrap(await service.messageCustomer(customerId, message));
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

  // Guests imported from Eventbrite and Posh: checked in by name (or by barcode through handleScanTicket).
  const handleLoadExternalGuests = (eventId: string) => service.listExternalTickets(eventId);
  const handleCheckInExternal = async (
    externalTicketId: string,
    eventId: string,
  ): Promise<ScanOutcome> => {
    const data = await service.scan({
      externalTicketId,
      eventId,
      deviceId: "mock-door-01",
      offline: !navigator.onLine,
    });
    applyBootstrap(data.snapshot);
    return data.outcome;
  };
  const handleUndoExternalCheckIn = async (eventId: string, externalTicketId: string) => {
    await service.reverseExternalCheckIn(eventId, externalTicketId);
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

  const handleLoadMoreCustomers = async () => {
    applyBootstrap(await service.loadMoreCustomers());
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
    action: "add-tag" | "set-stage";
    tag?: string;
    lifecycleStage?: Customer["lifecycleStage"];
  }) => {
    applyBootstrap(await service.bulkCustomers(payload));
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

  const handleResetDemo = async () => {
    applyBootstrap(await service.resetDemo());
    showToast("Demo data reset to the Covert Tickets baseline.");
  };

  if (globalDemo && signedOutOnProtectedPage) {
    return <StaffSignIn demo errorMessage={loadError} />;
  }

  if (signedOutOnProtectedPage) {
    // On the way to the store's sign-in (see the routing effect above).
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
      </div>
    );
  }

  // Signed in, but this person's own access hasn't loaded yet (they just signed in, or the app
  // loaded while signed out): keep loading rather than judging access from someone else's data.
  const accessPending = requiresAuth && authReady && Boolean(authUser) && loadedFor !== authUserId;

  // Arrived from a team invitation link: they choose their own password before anything else.
  if (
    service.mode === "supabase" &&
    !globalDemo &&
    authUser?.user_metadata?.eventlink_set_password === true
  ) {
    return (
      <ChoosePasswordScreen
        email={authUser.email || ""}
        onSave={async (password) => {
          const result = await requireSupabase().auth.updateUser({
            password,
            data: { eventlink_set_password: false },
          });
          if (result.error) throw result.error;
          if (result.data.user) setAuthUser(result.data.user);
        }}
      />
    );
  }

  // Team invitations: the person joins (or declines) each one themselves.
  if (
    requiresAuth &&
    authUser &&
    !accessPending &&
    invites &&
    invites.length > 0 &&
    !invitesLater
  ) {
    return (
      <InvitationPrompt
        invitations={invites}
        onAccept={async (organizationId) => {
          await service.acceptInvitation(organizationId);
          // Their access is reloaded for the team they joined; nothing is decided (such as "no
          // access, back to the store") from the access loaded before they joined.
          setLoadedFor(null);
          setInvites((list) =>
            (list || []).filter((invite) => invite.organizationId !== organizationId),
          );
          setReloadKey((key) => key + 1);
        }}
        onDecline={async (organizationId) => {
          await service.declineInvitation(organizationId);
          setInvites((list) =>
            (list || []).filter((invite) => invite.organizationId !== organizationId),
          );
        }}
        onLater={() => setInvitesLater(true)}
      />
    );
  }

  // The access check couldn't be completed: say so and offer a retry, never "no access".
  if (requiresAuth && authUser && !accessPending && accessCheckFailed) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-6 text-foreground">
        <div className="max-w-[360px] text-center">
          <p className="text-[17px] font-bold">Couldn't check your access</p>
          <p className="mt-2 text-[13px] leading-relaxed text-[#8C92A0]">
            {loadError || "Check your connection and try again."}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="min-h-11 rounded-xl co-action-neutral px-5 text-[13px] font-bold"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => void requireSupabase().auth.signOut()}
              className="min-h-11 rounded-xl border border-white/[0.12] px-5 text-[13px] font-semibold"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    service.mode === "supabase" &&
    !globalDemo &&
    authUser &&
    !accessPending &&
    role === "promoter" &&
    access.level === "none" &&
    invites !== null &&
    (invites.length === 0 || invitesLater) &&
    !loadError
  ) {
    return (
      <OrganizationSetup
        onCreated={() => {
          setLoadedFor(null);
          setReloadKey((key) => key + 1);
        }}
      />
    );
  }

  if (
    service.mode === "supabase" &&
    !globalDemo &&
    authUser &&
    !accessPending &&
    legalStatus?.required &&
    legalLaterFor !== legalStatus.organizationId
  ) {
    return (
      <LegalAcceptancePrompt
        status={legalStatus}
        onAccepted={setLegalStatus}
        onLater={() => setLegalLaterFor(legalStatus.organizationId)}
      />
    );
  }

  if (!isHydrated || (requiresAuth && !authReady) || accessPending) {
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

  const fanTickets = globalDemo
    ? tickets.filter(
        (ticket) =>
          ticket.customerId === DEMO_VIEWER_CUSTOMER_ID ||
          Boolean(
            userProfile?.email &&
            ticket.customerEmail.toLowerCase() === userProfile.email.toLowerCase(),
          ),
      )
    : tickets;

  return (
    <div className="h-dvh min-h-dvh w-full bg-background text-foreground flex flex-col overflow-hidden">
      {globalDemo && (
        <DemoBanner
          onReset={() => void handleResetDemo()}
          onSignOut={() => void requireSupabase().auth.signOut()}
        />
      )}
      <div className="w-full min-h-0 flex-1 bg-background flex flex-col overflow-hidden relative">
        {/* Active Role Experience */}
        <Suspense fallback={<ScreenLoader />}>
          {role === "promoter" && setupEventId && !setupEventLoaded && setupLookup !== "idle" ? (
            setupLookup === "loading" ? (
              <ScreenLoader />
            ) : (
              <div className="flex min-h-dvh items-center justify-center bg-background px-6 text-foreground">
                <div className="max-w-[360px] text-center">
                  <p className="text-[17px] font-bold">Event not found</p>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#8C92A0]">
                    This event isn't in Covert Tickets yet, or you don't have access to it. New
                    events appear here within a few seconds.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate("/app/events")}
                    className="mt-5 min-h-11 rounded-xl co-action-neutral px-5 text-[13px] font-bold"
                  >
                    Go to Events
                  </button>
                </div>
              </div>
            )
          ) : role === "promoter" &&
            setupEventId &&
            events.find((event) => event.id === setupEventId) ? (
            // "Set up tickets" (from Covert OS too) opens the event screen on its Tickets tab.
            <EventEditor
              key={setupEventId}
              event={events.find((event) => event.id === setupEventId)!}
              initialTab="tickets"
              canEditBasics={access.canManageTeam}
              onSave={handleSaveEventScreen}
              onUploadFlyer={handleUploadFlyer}
              onCreated={() => undefined}
              onClose={() => navigate("/app/events")}
              onDone={(_eventId, saved) => {
                showToast(saved.status === "Live" ? "Changes saved and live." : "Changes saved.");
                navigate("/app/events");
              }}
            />
          ) : (
            role === "promoter" && (
              <PromoterLayout
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                events={events}
                orders={orders}
                onRefundOrder={handleRefundOrder}
                cancellationRequests={cancellationRequests}
                refunds={refunds}
                onResolveCancellation={handleResolveCancellation}
                onCreateEvent={handleCreateEvent}
                onUpdateEvent={handleUpdateEvent}
                onDeleteEvent={handleDeleteEvent}
                onSaveEventScreen={handleSaveEventScreen}
                onUploadFlyer={handleUploadFlyer}
                customers={customers}
                onAddCustomer={handleAddCustomer}
                onUpdateCustomer={handleUpdateCustomer}
                onLoadMoreCustomers={handleLoadMoreCustomers}
                onBulkCustomers={handleBulkCustomers}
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
                onSendDirectMessage={handleSendDirectMessage}
                access={access}
                crew={crew}
                onAddCrew={handleAddCrew}
                onRemoveCrew={handleRemoveCrew}
                notifications={notifications}
                onMarkNotificationsRead={handleMarkNotificationsRead}
                auditEvents={auditEvents}
                providerState={providerState}
                operationalStatus={operationalStatus}
                securityConfig={securityConfig}
                onUpdateSecurityConfig={handleUpdateSecurityConfig}
                onEnterDoorMode={(eventId?: unknown) => {
                  // From an event's screen: open the scanner on that event, still inside the app.
                  if (typeof eventId !== "string") return requestRoleChange("door");
                  hapticFeedback("light");
                  navigate(`/scan?preview=staff&event=${encodeURIComponent(eventId)}`);
                }}
                onPreviewCustomerStore={() => requestRoleChange("customer")}
                onResetDemo={handleResetDemo}
                showToast={showToast}
                covertOsBaseUrl={covertOsBaseUrl || undefined}
              />
            )
          )}

          {role === "customer" && (
            <CustomerLayout
              events={events}
              tickets={fanTickets}
              initialEventId={initialEventId}
              onPurchaseComplete={handlePurchaseComplete}
              onUnlockEvent={handleUnlockEvent}
              onClaimOrder={handleClaimOrder}
              onConfirmPaidCheckout={handleConfirmPaidCheckout}
              onRequestCancellation={handleRequestCancellation}
              onRequestVipTable={handleRequestVipTable}
              userProfile={userProfile}
              setUserProfile={setUserProfile}
              showToast={showToast}
              onSwitchToPromoter={
                globalDemo || isFanPreview || (authUser && staffAccess)
                  ? () => requestRoleChange("promoter")
                  : undefined
              }
              dataMode={service.mode}
              authMode={authEnabled ? "supabase" : "none"}
              onSignedIn={() => setRouteAfterSignIn(true)}
              onViewEvent={
                isFanPreview ? undefined : (eventId) => void service.recordPageVisit?.(eventId)
              }
            />
          )}

          {role === "door" && (
            <DoorStaffLayout
              events={events}
              tickets={tickets}
              onScanTicket={handleScanTicket}
              onCheckInTicket={handleCheckInTicket}
              onUndoTicketCheckIn={handleUndoTicketCheckIn}
              onLoadExternalGuests={handleLoadExternalGuests}
              onCheckInExternal={handleCheckInExternal}
              onUndoExternalCheckIn={handleUndoExternalCheckIn}
              onIssueWalkUp={handleIssueWalkUp}
              covertOsBaseUrl={covertOsBaseUrl || undefined}
              loadError={loadError}
              access={access}
              {...(authEnabled ? { onSignOut: () => void requireSupabase().auth.signOut() } : {})}
              {...(access.doorOnly ? {} : { onExitDoorMode: () => requestRoleChange("promoter") })}
            />
          )}
        </Suspense>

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
