// @ts-nocheck -- ported prototype code; strict types pending
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  CheckCircle2,
  Copy,
  CreditCard,
  House,
  LogIn,
  Lock,
  LogOut,
  Mail,
  Map,
  MapPin,
  Search,
  Share2,
  Smartphone,
  Ticket,
  User,
} from "lucide-react";
import { motion, AnimatePresence, useDragControls } from "motion/react";
import {
  Event,
  ExternalListing,
  PublicEventDetails,
  PublicOrganization,
  TicketRecord,
  TicketTier,
} from "../types";
import { storefrontSlug } from "../fanRoutes";
import { pageItems } from "../promoterPage";
import { ExternalListingCard, PromoterProfileHeader } from "./PromoterPage";
import { resolveEventImage } from "../eventAssets";
import { fanTiers } from "../fanTiers";
import {
  Button,
  Card,
  EventImage,
  MOBILE_HEADER_FRAME_CLASS,
  MobileHeader,
  MobileScreen,
  hapticFeedback,
} from "./MobileShell";
import { requireSupabase } from "../integrations/supabase/client";
import { getTicketingService } from "../services";
import type { FeeConfig } from "../services/TicketingService";
import { serviceFeeFor } from "../fees";
import { formatEventDate, formatEventTime, formatEventWhen } from "../dates";
import { googleMapsEmbedUrl } from "../googleMaps";
import {
  backOrReplaceUiHistory,
  pushUiHistory,
  replaceUiHistory,
  uiHistoryEntry,
} from "../uiHistory";

type FanHistoryView = {
  fanNav: "home" | "profile";
  profilePage: FanProfilePage;
  stage: "root" | "event" | "tickets" | "checkout" | "confirmation";
  eventId?: string;
  tierId?: string;
  ticketId?: string;
  quantity?: number;
};

export function CustomerLayout({
  events,
  tickets,
  initialEventId,
  onPurchaseComplete,
  onUnlockEvent,
  onClaimOrder,
  onConfirmPaidCheckout,
  onRequestCancellation,
  onRequestVipTable,
  userProfile,
  setUserProfile,
  showToast,
  onSwitchToPromoter,
  onViewEvent,
  onSignedIn,
  dataMode,
  authMode,
}: {
  events: Event[];
  tickets: TicketRecord[];
  initialEventId?: string | null;
  onPurchaseComplete: (payload: {
    event: Event;
    tier: TicketTier;
    quantity: number;
    accessCode?: string;
    promoCode?: string;
    customerInfo: { name: string; email: string; phone: string };
    buyerTermsVersion: string;
    marketingConsent?: { email: boolean; sms: boolean };
    demoPaymentResult?: "success" | "cancelled" | "failed";
  }) => Promise<TicketRecord>;
  onUnlockEvent: (eventId: string, accessCode: string) => Promise<void>;
  onClaimOrder: (token: string) => Promise<void>;
  onConfirmPaidCheckout?: (sessionId: string) => Promise<"pending" | "confirmed" | "expired">;
  onRequestCancellation: (orderId: string, reason: string) => Promise<string>;
  onRequestVipTable: (payload: {
    eventId: string;
    name: string;
    phone: string;
    email?: string;
    guests: number;
    notes?: string;
  }) => Promise<void>;
  userProfile: { name: string; email: string; phone: string } | null;
  setUserProfile: (p: { name: string; email: string; phone: string } | null) => void;
  showToast: (m: string) => void;
  onSwitchToPromoter?: () => void;
  /** A fan opened an event's ticket page (counts as a page visit). */
  onViewEvent?: (eventId: string) => void;
  /** Someone signed in from the profile: the app sends staff and door crew to their screens. */
  onSignedIn?: () => void;
  dataMode: "mock" | "supabase";
  authMode: "none" | "supabase";
}) {
  // An event page address may use the event's id or its public link name (/events/<slug>).
  const findEvent = (key: string) =>
    events.find((e) => e.id === key) || events.find((e) => e.publicSlug && e.publicSlug === key);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(() =>
    initialEventId ? findEvent(initialEventId) || null : null,
  );
  const [selectedTier, setSelectedTier] = useState<TicketTier | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [isCheckout, setIsCheckout] = useState(false);
  // Posh-style: the event page has one "Get tickets" button; tickets are picked on their own screen.
  const [choosingTickets, setChoosingTickets] = useState(false);
  const [carriedCodes, setCarriedCodes] = useState<{ accessCode?: string; promoCode?: string }>({});
  const [confirmedTicket, setConfirmedTicket] = useState<TicketRecord | null>(null);
  const [claimToken, setClaimToken] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [retrievalStarted, setRetrievalStarted] = useState(false);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  // A promoter's page (/<slug>): their profile and their events on other platforms. undefined =
  // loading (or not a promoter page), null = no promoter has this address.
  const [pageSlug] = useState(() => storefrontSlug(window.location.pathname));
  const [org, setOrg] = useState<PublicOrganization | null | undefined>(undefined);
  const [listings, setListings] = useState<ExternalListing[]>([]);
  useEffect(() => {
    if (!pageSlug) return;
    let active = true;
    const service = getTicketingService();
    service
      .getPublicOrganization(pageSlug)
      .then((found) => {
        if (!active) return;
        setOrg(found);
        if (found) document.title = found.name;
      })
      .catch(() => active && setOrg(null));
    service
      .getPublicExternalListings(pageSlug)
      .then((found) => active && setListings(found))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pageSlug]);
  const [filter, setFilter] = useState<"upcoming" | "past">("upcoming");
  // Home and Profile. My tickets, payment methods and personal info are pages inside Profile.
  // /tickets and pass links open My tickets; ?signin=1 (from a staff page) opens the sign-in.
  const [fanNav, setFanNav] = useState<"home" | "profile">(() => {
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    return path === "/tickets" || path.startsWith("/passes") || params.get("signin") === "1"
      ? "profile"
      : "home";
  });
  const [profilePage, setProfilePage] = useState<FanProfilePage>(() => {
    const path = window.location.pathname;
    return path === "/tickets" || path.startsWith("/passes") ? "tickets" : null;
  });
  const openMyTickets = () => {
    openFanView({ fanNav: "profile", profilePage: "tickets", stage: "root" });
  };

  const fanHomeView: FanHistoryView = {
    fanNav: "home",
    profilePage: null,
    stage: "root",
  };

  const fanViewForLocation = (): FanHistoryView => {
    const path = window.location.pathname;
    if (path.startsWith("/events/")) {
      return {
        fanNav: "home",
        profilePage: null,
        stage: "event",
        eventId: decodeURIComponent(path.slice("/events/".length)),
      };
    }
    const params = new URLSearchParams(window.location.search);
    if (path === "/tickets" || path.startsWith("/passes")) {
      return { fanNav: "profile", profilePage: "tickets", stage: "root" };
    }
    if (params.get("signin") === "1") {
      return { fanNav: "profile", profilePage: null, stage: "root" };
    }
    return fanHomeView;
  };

  const applyFanView = (view: FanHistoryView) => {
    const event = view.eventId ? findEvent(view.eventId) || null : null;
    const tier = event?.tiers.find((candidate) => candidate.id === view.tierId) || null;
    const ticket = view.ticketId
      ? tickets.find((candidate) => candidate.id === view.ticketId)
      : null;
    setFanNav(view.fanNav);
    setProfilePage(view.profilePage);
    setSelectedEvent(event);
    setSelectedTier(tier);
    setQuantity(view.quantity || 1);
    setChoosingTickets(view.stage === "tickets" || view.stage === "checkout");
    setIsCheckout(view.stage === "checkout");
    setConfirmedTicket(view.stage === "confirmation" ? ticket || null : null);
    setShowSearch(false);
  };

  const openFanView = (view: FanHistoryView) => {
    pushUiHistory("fan", view);
    applyFanView(view);
  };

  const backFromFanView = (fallback: FanHistoryView) =>
    backOrReplaceUiHistory("fan", fallback, applyFanView);

  const fanHistoryReady = useRef(false);
  useEffect(() => {
    const restore = () =>
      applyFanView(uiHistoryEntry<FanHistoryView>("fan") || fanViewForLocation());
    if (!fanHistoryReady.current) {
      fanHistoryReady.current = true;
      const existing = uiHistoryEntry<FanHistoryView>("fan");
      if (existing) applyFanView(existing);
      else replaceUiHistory("fan", fanViewForLocation());
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
    // Event and ticket records may arrive after the route; re-register with the latest collections.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, tickets]);

  useEffect(() => {
    if (initialEventId) {
      const found = findEvent(initialEventId);
      if (found) {
        const view: FanHistoryView = {
          fanNav: "home",
          profilePage: null,
          stage: "event",
          eventId: found.id,
        };
        replaceUiHistory("fan", view);
        applyFanView(view);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEventId, events]);

  // Each event page a fan opens counts once (the server keeps one visit per visitor per day).
  const viewedEventId = selectedEvent?.id;
  useEffect(() => {
    if (viewedEventId) onViewEvent?.(viewedEventId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewedEventId]);

  const activeSelectedEvent = selectedEvent
    ? events.find((e) => e.id === selectedEvent.id) || selectedEvent
    : null;

  const claimGuestOrder = async (providedToken?: string) => {
    setClaimBusy(true);
    setClaimError(null);
    try {
      const raw = (providedToken || claimToken).trim();
      let token = raw;
      try {
        const url = new URL(raw);
        token =
          url.searchParams.get("token") || url.pathname.split("/").filter(Boolean).at(-1) || "";
      } catch {
        // A raw retrieval token is also accepted.
      }
      if (token.length < 32)
        throw new Error("Enter the complete retrieval link or token from your ticket email.");

      await onClaimOrder(token);
      setClaimToken("");
      openMyTickets();
      showToast("Private ticket link loaded.");
    } catch (error) {
      setClaimError(error instanceof Error ? error.message : "Unable to claim this purchase.");
    } finally {
      setClaimBusy(false);
    }
  };

  // Back from Stripe Checkout: wait for the verified webhook to create the order, then show tickets.
  const [paidReturn, setPaidReturn] = useState<null | "waiting" | "slow">(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cards = params.get("cards");
    if (cards) {
      params.delete("cards");
      const rest = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${rest ? `?${rest}` : ""}`,
      );
      const view: FanHistoryView = {
        fanNav: "profile",
        profilePage: "payments",
        stage: "root",
      };
      replaceUiHistory("fan", view);
      applyFanView(view);
      showToast(cards === "saved" ? "Card saved to your profile." : "No card was added.");
      return;
    }
    const outcome = params.get("checkout");
    if (!outcome) return;
    const sessionId = params.get("session_id") || "";
    params.delete("checkout");
    params.delete("session_id");
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
    if (outcome === "cancelled") {
      showToast("Checkout cancelled. You weren't charged.");
      return;
    }
    if (outcome !== "success" || !sessionId || !onConfirmPaidCheckout) return;
    let stopped = false;
    setPaidReturn("waiting");
    openMyTickets();
    const poll = async (attempt: number) => {
      if (stopped) return;
      try {
        const status = await onConfirmPaidCheckout(sessionId);
        if (status === "confirmed") {
          setPaidReturn(null);
          showToast("Payment confirmed. Your tickets are ready.");
          return;
        }
        if (status === "expired") {
          setPaidReturn(null);
          showToast("That checkout expired before payment finished. You weren't charged.");
          return;
        }
      } catch (error) {
        setPaidReturn(null);
        showToast(
          error instanceof Error
            ? error.message
            : "Payment received. Your tickets are on the way by email.",
        );
        return;
      }
      if (attempt >= 20) {
        setPaidReturn("slow");
        return;
      }
      window.setTimeout(() => void poll(attempt + 1), attempt < 5 ? 1500 : 3000);
    };
    void poll(0);
    return () => {
      stopped = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (retrievalStarted || !window.location.pathname.startsWith("/passes")) return;
    const token = new URLSearchParams(window.location.search).get("token") || "";
    if (token.length < 32) return;
    setRetrievalStarted(true);
    setClaimToken(token);
    openMyTickets();
    void claimGuestOrder(token);
  }, [retrievalStarted]);

  if (confirmedTicket && activeSelectedEvent) {
    return (
      <ConfirmationView
        event={activeSelectedEvent}
        ticket={confirmedTicket}
        showToast={showToast}
        onBack={() => backFromFanView(fanHomeView)}
      />
    );
  }

  if (isCheckout && activeSelectedEvent && selectedTier) {
    return (
      <CheckoutView
        event={activeSelectedEvent}
        tier={selectedTier}
        quantity={quantity}
        userProfile={userProfile}
        setUserProfile={setUserProfile}
        initialAccessCode={carriedCodes.accessCode}
        initialPromoCode={carriedCodes.promoCode}
        dataMode={dataMode}
        onBack={() =>
          backFromFanView({
            fanNav,
            profilePage,
            stage: "tickets",
            eventId: activeSelectedEvent.id,
          })
        }
        onConfirm={async (
          accessCode,
          promoCode,
          customerInfo,
          marketingConsent,
          demoPaymentResult,
          buyerTermsVersion,
        ) => {
          const newTicket = await onPurchaseComplete({
            event: activeSelectedEvent,
            tier: selectedTier,
            quantity,
            accessCode,
            promoCode,
            customerInfo,
            buyerTermsVersion,
            marketingConsent,
            demoPaymentResult,
          });
          const confirmation: FanHistoryView = {
            fanNav,
            profilePage,
            stage: "confirmation",
            eventId: activeSelectedEvent.id,
            ticketId: newTicket.id,
          };
          pushUiHistory("fan", confirmation);
          setConfirmedTicket(newTicket);
          setIsCheckout(false);
          setChoosingTickets(false);
        }}
      />
    );
  }

  if (choosingTickets && activeSelectedEvent) {
    return (
      <TicketSelectView
        event={activeSelectedEvent}
        dataMode={dataMode}
        userProfile={userProfile}
        showToast={showToast}
        onBack={() =>
          backFromFanView({
            fanNav,
            profilePage,
            stage: "event",
            eventId: activeSelectedEvent.id,
          })
        }
        onUnlockEvent={onUnlockEvent}
        onRequestVipTable={onRequestVipTable}
        onContinue={(tier, qty, codes) => {
          setCarriedCodes(codes);
          openFanView({
            fanNav,
            profilePage,
            stage: "checkout",
            eventId: activeSelectedEvent.id,
            tierId: tier.id,
            quantity: qty,
          });
        }}
      />
    );
  }

  if (activeSelectedEvent) {
    return (
      <EventDetailView
        event={activeSelectedEvent}
        showToast={showToast}
        onBack={() => backFromFanView(fanHomeView)}
        onChooseTickets={() =>
          openFanView({
            fanNav,
            profilePage,
            stage: "tickets",
            eventId: activeSelectedEvent.id,
          })
        }
      />
    );
  }

  // This promoter's EventLink events and their events on other platforms, by date. (Events with
  // "Show on Explore" off are left out: only their own link opens them.)
  const items = pageItems(events, listings, filter, searchQuery);
  const pageMissing = Boolean(pageSlug) && org === null;

  const openFanHome = () => {
    if (fanNav !== "home" || profilePage !== null) openFanView(fanHomeView);
    setFilter("upcoming");
    setShowSearch(false);
  };

  const openFanProfile = () => {
    if (fanNav !== "profile" || profilePage !== null) {
      openFanView({ fanNav: "profile", profilePage: null, stage: "root" });
    }
    setShowSearch(false);
  };

  const fanBottomBar = (
    <nav className="fan-bottom-nav grid grid-cols-2 gap-1 md:hidden" aria-label="Fan navigation">
      {[
        { id: "home", label: "Home", icon: House, onClick: openFanHome },
        { id: "profile", label: "Profile", icon: User, onClick: openFanProfile },
      ].map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-lg text-[12px] font-semibold transition-colors ${fanNav === item.id ? "is-active" : ""}`}
          >
            <Icon size={20} />
            {item.label}
          </button>
        );
      })}
    </nav>
  );

  const fanHeader = (
    <header className={`fan-header ${MOBILE_HEADER_FRAME_CLASS}`}>
      <button type="button" onClick={openFanHome} className="min-w-0 text-left">
        <span className="flex items-center gap-2 text-[17px] font-extrabold tracking-[-0.03em] text-white">
          {org?.logoUrl && (
            <img src={org.logoUrl} alt="" className="size-7 rounded-full object-cover" />
          )}
          <span className="truncate">{org?.name || "EventLink"}</span>
        </span>
      </button>
      <nav
        className="hidden items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 md:flex"
        aria-label="Fan navigation"
      >
        {[
          { id: "home", label: "Discover", onClick: openFanHome },
          { id: "profile", label: "Profile", onClick: openFanProfile },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={`min-h-9 rounded-lg px-3 text-[13px] font-semibold ${fanNav === item.id ? "bg-white/10 text-white" : "text-[#a0a0a7]"}`}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="flex items-center gap-1.5">
        {onSwitchToPromoter && (
          <button
            type="button"
            onClick={onSwitchToPromoter}
            className="co-press inline-flex min-h-9 items-center rounded-[10px] border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-3 text-[12px] font-bold text-[#FBBF24]"
          >
            Operations
          </button>
        )}
        <button
          type="button"
          aria-label="Search events"
          onClick={() => {
            setFanNav("home");
            setFilter("upcoming");
            setShowSearch((value) => !value);
          }}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
            showSearch
              ? "border-[#F59E0B] bg-[#F59E0B] text-[#160f02]"
              : "border-white/10 text-[#a0a0a7] hover:text-white"
          }`}
        >
          <Search size={19} />
        </button>
      </div>
    </header>
  );

  const myTicketsPage = (
    <div className="space-y-4">
      {paidReturn && (
        <div
          className="flex items-center gap-3 rounded-2xl border border-[#F5A524]/25 bg-[#F5A524]/[0.07] p-4"
          role="status"
        >
          {paidReturn === "waiting" && (
            <div className="size-5 shrink-0 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
          )}
          <p className="text-[13px] text-[#F0F1F5]">
            {paidReturn === "waiting"
              ? "Payment received. Getting your tickets ready…"
              : "Payment received. Your tickets are taking a little longer; they'll also arrive by email."}
          </p>
        </div>
      )}
      {tickets.length === 0 ? (
        <Card className="py-12 text-center space-y-3">
          <Ticket size={36} className="mx-auto text-zinc-600" />
          <p className="text-sm text-zinc-400">
            No active passes yet. Grab tickets to an upcoming show.
          </p>
          <Button variant="primary" onClick={openFanHome} className="mx-auto">
            Browse Shows
          </Button>
        </Card>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {tickets.map((tk) => {
              const evt = events.find((e) => e.id === tk.eventId) || events[0];
              if (!evt) return null;
              return (
                <Card
                  key={tk.id}
                  onClick={() => {
                    openFanView({
                      fanNav: "profile",
                      profilePage: "tickets",
                      stage: "confirmation",
                      eventId: evt.id,
                      ticketId: tk.id,
                    });
                  }}
                  className="flex items-center gap-3.5 hover:border-white/20 transition-colors"
                >
                  <EventImage
                    src={resolveEventImage(evt.image)}
                    alt={evt.name}
                    className="w-16 h-16 rounded-xl object-cover shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-[15px] text-[#F0F1F5] truncate">{tk.eventName}</p>
                    <p className="text-[12px] text-[#8C92A0] truncate mt-0.5">
                      {tk.tierName} · {tk.quantity} {tk.quantity === 1 ? "Pass" : "Passes"}
                    </p>
                    <p className="text-[12px] font-mono text-[#F5A524] mt-1 tabular-nums">
                      {tk.code} · {tk.checkedIn ? "Checked In" : "Valid for Entry"}
                    </p>
                    {tk.orderId && tk.status === "valid" && !tk.checkedIn && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setCancelOrderId(tk.orderId || null);
                          setCancelReason("");
                          setCancelError(null);
                        }}
                        className="mt-2 text-[11px] font-bold text-[#F5A524] hover:text-white"
                      >
                        Request cancellation
                      </button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
          {cancelOrderId && (
            <Card className="space-y-3 border-[#F5A524]/25">
              <div>
                <p className="text-sm font-bold">Cancellation request</p>
                <p className="mt-1 text-xs text-[#8C92A0]">
                  Your event policy still applies. Paid orders require staff review and a completed
                  provider refund.
                </p>
              </div>
              {cancelError && (
                <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-300">{cancelError}</p>
              )}
              <textarea
                className="co-input min-h-20"
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Why are you requesting cancellation?"
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setCancelOrderId(null)}>
                  Keep tickets
                </Button>
                <Button
                  variant="gold"
                  disabled={cancelBusy || cancelReason.trim().length < 3}
                  onClick={async () => {
                    setCancelBusy(true);
                    setCancelError(null);
                    try {
                      await onRequestCancellation(cancelOrderId, cancelReason.trim());
                      setCancelOrderId(null);
                      showToast("Cancellation request sent for staff review.");
                    } catch (error) {
                      setCancelError(
                        error instanceof Error ? error.message : "Unable to request cancellation.",
                      );
                    } finally {
                      setCancelBusy(false);
                    }
                  }}
                >
                  {cancelBusy ? "Sending…" : "Send request"}
                </Button>
              </div>
            </Card>
          )}
        </div>
      )}
      <section className="space-y-2 pt-2" aria-label="Find a guest order">
        <h3 className="co-section-label">Bought as a guest?</h3>
        <p className="text-[12.5px] text-white/45">
          Paste the ticket link from your text or email.
        </p>
        <div className="flex gap-2">
          <input
            aria-label="Ticket link"
            value={claimToken}
            onChange={(e) => setClaimToken(e.target.value)}
            placeholder="https://…/passes?token=…"
            className="co-input !min-h-10 !py-2 !text-sm flex-1"
          />
          <Button
            variant="secondary"
            size="sm"
            disabled={claimBusy || claimToken.trim().length < 10}
            onClick={() => void claimGuestOrder()}
          >
            {claimBusy ? "Opening…" : "Open"}
          </Button>
        </div>
        {claimError && <p className="text-[12px] text-red-300">{claimError}</p>}
      </section>
    </div>
  );

  if (fanNav === "profile") {
    return (
      <MobileScreen header={fanHeader} bottomBar={fanBottomBar} className="fan-surface">
        <FanProfileView
          userProfile={userProfile}
          setUserProfile={setUserProfile}
          showToast={showToast}
          page={profilePage}
          onPage={(page) => {
            if (page === null && profilePage !== null) {
              backFromFanView({ fanNav: "profile", profilePage: null, stage: "root" });
              return;
            }
            openFanView({ fanNav: "profile", profilePage: page, stage: "root" });
          }}
          ticketCount={tickets.length}
          ticketsPage={myTicketsPage}
          onSignedIn={onSignedIn}
          dataMode={dataMode}
          authMode={authMode}
        />
        {!pageSlug && profilePage === null && (
          <Card className="mx-auto mt-7 flex w-full max-w-2xl flex-col gap-4 border-white/[0.07] bg-white/[0.035] sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[16px] font-bold text-white">Hosting an event?</p>
              <p className="mt-1 text-[13px] text-white/50">
                Create your promoter page and start selling tickets with EventLink.
              </p>
            </div>
            <a
              href="/app"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl co-action-neutral px-5 text-[13px] font-bold"
            >
              Sell tickets
            </a>
          </Card>
        )}
      </MobileScreen>
    );
  }

  return (
    <MobileScreen header={fanHeader} bottomBar={fanBottomBar} className="fan-surface">
      <div className="space-y-8">
        {org && <PromoterProfileHeader org={org} />}
        {pageMissing && (
          <Card className="space-y-2 py-12 text-center">
            <p className="text-[17px] font-bold text-white">This page doesn't exist</p>
            <p className="text-sm text-[#8C92A0]">
              Check the address, or ask the promoter for their EventLink link.
            </p>
          </Card>
        )}
        {!pageMissing && (
          <>
            <AnimatePresence>
              {showSearch && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden md:hidden"
                >
                  <div className="relative">
                    <Search
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#676C7A]"
                      size={17}
                    />
                    <input
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search shows, venues, cities..."
                      className="co-input pl-10"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Upcoming / Past (+ search on tablets and computers). Pins to the top while scrolling; the
            lock keeps the header from sliding back over it. */}
            <div
              data-mobile-header-lock
              className="sticky top-0 z-10 -mx-3 flex flex-col gap-4 bg-black px-3 pt-1 sm:-mx-5 sm:px-5 md:flex-row md:items-center md:justify-between md:pb-2 lg:-mx-6 lg:px-6"
            >
              <div className="posh-tab-bar shrink-0 -mx-0.5 px-0.5">
                {[
                  { id: "upcoming", label: "Upcoming" },
                  { id: "past", label: "Past" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      hapticFeedback("light");
                      setFilter(tab.id as "upcoming" | "past");
                      setFanNav("home");
                    }}
                    className={filter === tab.id ? "is-active" : ""}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="hidden md:block relative flex-1 max-w-[380px]">
                <Search
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#676C7A]"
                  size={16}
                />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search shows, venues, cities..."
                  className="co-input pl-10 py-2.5 text-[13px]"
                />
              </div>
            </div>

            {
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
                  {items.map((item, i) => {
                    if (item.kind === "external")
                      return (
                        <motion.div
                          key={item.key}
                          initial={{ opacity: 0, y: 32 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            type: "spring",
                            damping: 28,
                            stiffness: 260,
                            delay: i * 0.055,
                          }}
                        >
                          <ExternalListingCard listing={item.listing} past={filter === "past"} />
                        </motion.div>
                      );
                    const event = item.event;
                    const ended = Boolean(event.isPast || event.status === "Ended");
                    const tiers = fanTiers(event);
                    const paidPrices = tiers.map((t) => t.price).filter((price) => price > 0);
                    const lowestPrice = paidPrices.length ? Math.min(...paidPrices) : 0;
                    const soldOut = tiers.length > 0 && tiers.every((t) => t.sold >= t.quantity);
                    return (
                      <motion.div
                        key={event.id}
                        initial={{ opacity: 0, y: 32 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          type: "spring",
                          damping: 28,
                          stiffness: 260,
                          delay: i * 0.055,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            hapticFeedback("light");
                            openFanView({
                              fanNav: "home",
                              profilePage: null,
                              stage: "event",
                              eventId: event.id,
                            });
                          }}
                          className="co-poster-card w-full text-left"
                        >
                          <div className="absolute inset-0 h-full">
                            <EventImage
                              src={resolveEventImage(event.image)}
                              alt={event.name}
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-transparent" />
                            <div className="absolute bottom-14 left-5 right-5 z-10 md:left-6 md:right-6">
                              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#F4B942]">
                                {event.category}
                              </p>
                              <div className="mt-1 space-y-0.5 text-[11px] font-bold leading-tight text-white/75">
                                <p>{formatEventDate(event.date) || "Date to be announced"}</p>
                                <p>{formatEventTime(event) || "Time to be announced"}</p>
                              </div>
                              <h3 className="mt-2 font-display-title text-[30px] font-extrabold text-white leading-[0.93] tracking-[-0.03em] md:text-[36px]">
                                {event.name}
                              </h3>
                            </div>
                          </div>
                          <div className="absolute inset-x-5 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-white/[0.1] py-3.5 md:inset-x-6">
                            <p className="text-[12px] font-semibold text-white/50 truncate">
                              {event.venue} · {event.city}
                            </p>
                            <span
                              className={`text-[13px] font-extrabold tabular-nums whitespace-nowrap ${soldOut || ended ? "text-white/35" : "text-white"}`}
                            >
                              {ended
                                ? "Ended"
                                : tiers.length === 0
                                  ? ""
                                  : soldOut
                                    ? "Sold Out"
                                    : event.isRSVPOnly || lowestPrice === 0
                                      ? "Free RSVP"
                                      : `From $${lowestPrice}`}
                            </span>
                          </div>
                        </button>
                      </motion.div>
                    );
                  })}
                </div>

                {items.length === 0 && (
                  <Card className="py-12 text-center space-y-3">
                    <Search size={32} className="mx-auto text-[#676C7A]" />
                    <p className="text-sm text-[#8C92A0]">
                      {searchQuery
                        ? `No ${filter} events match “${searchQuery}”.`
                        : filter === "past"
                          ? "No past events yet."
                          : "No upcoming events right now. Check back soon."}
                    </p>
                    {searchQuery && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setSearchQuery("");
                          setShowSearch(false);
                        }}
                        className="mx-auto"
                      >
                        Clear search
                      </Button>
                    )}
                  </Card>
                )}
              </div>
            }
          </>
        )}
      </div>
    </MobileScreen>
  );
}

export type FanProfilePage = null | "tickets" | "payments" | "details";

/**
 * Profile: signed out, "Create account" (or sign in). Signed in, a hub that opens My tickets, Payment
 * methods and Personal info as their own pages. Fans only ever see their own things here.
 */
function FanProfileView({
  userProfile,
  setUserProfile,
  showToast,
  page,
  onPage,
  ticketCount,
  ticketsPage,
  onSignedIn,
  dataMode,
  authMode,
}: {
  userProfile: { name: string; email: string; phone: string } | null;
  setUserProfile: (profile: { name: string; email: string; phone: string } | null) => void;
  showToast: (message: string) => void;
  page: FanProfilePage;
  onPage: (page: FanProfilePage) => void;
  ticketCount: number;
  ticketsPage: React.ReactNode;
  onSignedIn?: () => void;
  dataMode: "mock" | "supabase";
  authMode: "none" | "supabase";
}) {
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [name, setName] = useState(userProfile?.name || "");
  const [email, setEmail] = useState(userProfile?.email || "");
  const [phone, setPhone] = useState(userProfile?.phone || "");
  const [savedDetails, setSavedDetails] = useState({
    name: userProfile?.name || "",
    phone: userProfile?.phone || "",
  });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const demoData = dataMode === "mock";
  const usesAuth = authMode === "supabase";
  const signedIn = usesAuth ? Boolean(signedInEmail) : true;

  useEffect(() => {
    if (!usesAuth) return;
    const client = requireSupabase();
    void client.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (!user || user.is_anonymous) return;
      const metadata = user.user_metadata || {};
      const nextProfile = {
        name: demoData
          ? "Demo Guest"
          : String(metadata["name"] || metadata["full_name"] || userProfile?.name || ""),
        email: demoData ? "demo.viewer@example.com" : user.email || userProfile?.email || "",
        phone: demoData ? "+15550100" : String(metadata["phone"] || userProfile?.phone || ""),
      };
      setSignedInEmail(nextProfile.email);
      setName(nextProfile.name);
      setEmail(nextProfile.email);
      setPhone(nextProfile.phone);
      setSavedDetails({ name: nextProfile.name, phone: nextProfile.phone });
      setUserProfile(nextProfile);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usesAuth, demoData]);

  const authenticate = async () => {
    setBusy(true);
    setError(null);
    try {
      const client = requireSupabase();
      const response =
        mode === "signin"
          ? await client.auth.signInWithPassword({ email: email.trim(), password })
          : await client.auth.signUp({
              email: email.trim(),
              password,
              options: { data: { name: name.trim(), phone: phone.trim() } },
            });
      if (response.error) throw response.error;
      const metadata = response.data.user?.user_metadata || {};
      const profile = {
        name: String(metadata["name"] || name).trim(),
        email: email.trim(),
        phone: String(metadata["phone"] || phone).trim(),
      };
      setName(profile.name);
      setPhone(profile.phone);
      setSavedDetails({ name: profile.name, phone: profile.phone });
      setUserProfile(profile);
      setSignedInEmail(response.data.session?.user.email || null);
      setPassword("");
      if (response.data.session) onSignedIn?.();
      showToast(
        response.data.session
          ? "You're signed in."
          : "Check your email to finish creating your profile.",
      );
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async () => {
    setBusy(true);
    setError(null);
    try {
      const profile = { name: name.trim(), email: email.trim(), phone: phone.trim() };
      // Authenticated demo profiles are intentionally local. Do not update production Auth metadata.
      if (!demoData) {
        const response = await requireSupabase().auth.updateUser({
          data: { name: profile.name, phone: profile.phone },
        });
        if (response.error) throw response.error;
      }
      setUserProfile(profile);
      setSavedDetails({ name: profile.name, phone: profile.phone });
      showToast("Profile updated.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save your profile.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    if (usesAuth) await requireSupabase().auth.signOut();
    setSignedInEmail(null);
    setUserProfile(null);
    onPage(null);
    showToast("Signed out.");
  };

  const initials =
    (name || email || "Fan")
      .split(/[\s@.]+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "F";
  const detailsChanged =
    name.trim() !== savedDetails.name.trim() || phone.trim() !== savedDetails.phone.trim();

  const back = (title: string) => (
    <div className="space-y-3">
      <button
        type="button"
        className="co-text-button inline-flex items-center gap-1"
        onClick={() => onPage(null)}
      >
        <ArrowLeft size={14} /> Profile
      </button>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-white">{title}</h1>
    </div>
  );

  // My tickets also works without an account: a guest's passes from this visit or a pasted ticket link.
  if (page === "tickets") {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-5 pb-8 pt-2">
        {back("My tickets")}
        {ticketsPage}
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="mx-auto w-full max-w-md space-y-6 pb-8 pt-2">
        <div className="space-y-1.5">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-white">
            {mode === "signup" ? "Create your account" : "Welcome back"}
          </h1>
          <p className="text-[13.5px] leading-5 text-white/50">
            Keep your tickets in one place, check out faster and save cards for next time.
          </p>
        </div>

        <div className="posh-tab-bar" role="tablist" aria-label="Account">
          {(["signup", "signin"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              className={mode === item ? "is-active" : ""}
              onClick={() => {
                setMode(item);
                setError(null);
              }}
            >
              {item === "signin" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-400/20 bg-red-400/[0.08] px-3.5 py-3 text-[13px] text-red-200"
          >
            {error}
          </p>
        )}

        <div className="co-field-group">
          {mode === "signup" && (
            <label className="co-field">
              <span>Name</span>
              <input
                value={name}
                autoComplete="name"
                placeholder="First and last name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <label className="co-field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {mode === "signup" && (
            <label className="co-field">
              <span>Mobile</span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="(555) 555-0123"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>
          )}
          <label className="co-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              placeholder="8 or more characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && email.includes("@") && password.length >= 8)
                  void authenticate();
              }}
            />
          </label>
        </div>

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={
            busy ||
            !email.includes("@") ||
            password.length < 8 ||
            (mode === "signup" && !name.trim())
          }
          onClick={() => void authenticate()}
        >
          <LogIn size={16} />
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </Button>

        <button
          type="button"
          onClick={() => onPage("tickets")}
          className="co-nav-row co-press text-left"
        >
          <Ticket size={17} className="shrink-0 text-white/45" />
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] text-white">
              {ticketCount > 0 ? `Tickets from this visit (${ticketCount})` : "Bought as a guest?"}
            </span>
            <span className="block text-[12px] text-white/45">
              {ticketCount > 0
                ? "Open your passes"
                : "Open your tickets with the link from your text or email"}
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-white/30" />
        </button>
      </div>
    );
  }

  if (page === "payments") {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5 pb-8 pt-2">
        {back("Payment methods")}
        <PaymentMethods />
      </div>
    );
  }

  if (page === "details") {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5 pb-8 pt-2">
        {back("Personal info")}
        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-400/20 bg-red-400/[0.08] px-3.5 py-3 text-[13px] text-red-200"
          >
            {error}
          </p>
        )}
        <p className="text-[12.5px] text-white/45">
          Used to fill in checkout and send your passes.
        </p>
        <div className="co-field-group">
          <label className="co-field">
            <span>Name</span>
            <input value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="co-field">
            <span>Email</span>
            <input value={signedInEmail || email} readOnly className="!text-white/50" />
          </label>
          <label className="co-field">
            <span>Mobile</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
        </div>
        <div className="flex gap-2">
          <Button
            disabled={busy || !name.trim() || !detailsChanged}
            onClick={() => void saveProfile()}
          >
            {busy ? "Saving…" : "Save changes"}
          </Button>
          {detailsChanged && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setName(savedDetails.name);
                setPhone(savedDetails.phone);
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </div>
    );
  }

  const rows: {
    id: Exclude<FanProfilePage, null>;
    label: string;
    hint: string;
  }[] = [
    {
      id: "tickets",
      label: "My tickets",
      hint: ticketCount
        ? `${ticketCount} ${ticketCount === 1 ? "pass" : "passes"}`
        : "Your passes for upcoming and past events",
    },
    {
      id: "payments",
      label: "Payment methods",
      hint: "Cards are remembered by Stripe Link",
    },
    { id: "details", label: "Personal info", hint: "Name, email and mobile" },
  ];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-7 pb-8 pt-2">
      <header className="flex items-center gap-4">
        <div className="relative grid size-16 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#F8B23A] to-[#B4690E] text-[20px] font-bold text-[#140e02] shadow-[0_8px_24px_-10px_rgba(245,158,11,0.6)]">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] text-white">
            {name || "Your profile"}
          </h1>
          <p className="truncate text-[13.5px] text-white/50">
            {signedInEmail || email || "Demo profile"}
          </p>
        </div>
      </header>

      <nav className="co-nav-list" aria-label="Profile">
        {rows.map((row) => {
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => onPage(row.id)}
              className="co-nav-row co-press text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-medium text-white">{row.label}</span>
                <span className="block truncate text-[12.5px] text-white/45">{row.hint}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-white/30" />
            </button>
          );
        })}
      </nav>

      {!demoData && (
        <Button variant="ghost" className="w-full" onClick={() => void signOut()}>
          <LogOut size={15} />
          Sign out
        </Button>
      )}
    </div>
  );
}

/**
 * Profile › Payment methods. Cards aren't stored by EventLink: each purchase is paid on the
 * promoter's own Stripe account, and Stripe Link remembers a buyer's card (by email or phone) for
 * every promoter on EventLink and beyond.
 */
export function PaymentMethods() {
  return (
    <section className="space-y-3" aria-label="Payment methods">
      <div>
        <h2 className="co-section-label">Payment methods</h2>
        <p className="mt-1 text-[12.5px] text-white/45">Handled by Stripe at checkout.</p>
      </div>
      <div className="flex items-start gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
        <CreditCard size={18} className="mt-0.5 shrink-0 text-white/35" />
        <div className="space-y-1.5 text-[13px] text-white/60">
          <p>
            Your card is remembered by <strong className="text-white">Stripe Link</strong> when you
            check out: tick &ldquo;Save my info&rdquo; and next time Link fills it in for any event
            on EventLink.
          </p>
          <p className="text-white/45">EventLink never stores your card number.</p>
        </div>
      </div>
      <p className="text-[12px] text-white/40">
        Checkout also takes Apple Pay, Google Pay and Link.
      </p>
    </section>
  );
}

export function EventDetailView({
  event,
  onBack,
  onChooseTickets,
  showToast,
}: {
  event: Event;
  onBack: () => void;
  /** Opens the ticket screen (promo code, ticket types, quantities). */
  onChooseTickets: () => void;
  showToast: (m: string) => void;
}) {
  const [details, setDetails] = useState<PublicEventDetails | null>(null);

  useEffect(() => {
    let active = true;
    setDetails(null);
    getTicketingService()
      .getPublicEventDetails(event.id)
      .then((next) => {
        if (active) setDetails(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [event.id]);

  const ended = Boolean(event.isPast || event.status === "Ended");
  const tiers = fanTiers(event);
  const onSale = tiers.filter((tier) => Math.max(0, tier.quantity - tier.sold) > 0);
  const allFree =
    tiers.length > 0 && tiers.every((tier) => tier.kind === "rsvp" || tier.price === 0);
  const fromPrice = onSale.length
    ? Math.min(...onSale.filter((t) => t.price > 0).map((t) => t.price))
    : 0;
  const soldOut = !ended && tiers.length > 0 && onSale.length === 0;
  const hasTickets = !ended && tiers.length > 0;

  return (
    <MobileScreen
      noPadding
      bottomBar={
        ended ? (
          <p className="py-3 text-center text-[13px] text-white/45">This event has ended.</p>
        ) : !hasTickets ? (
          // A password-protected event shows no tickets until the password is entered.
          <div className="space-y-2">
            <p className="text-center text-[13px] text-white/45">Tickets aren't on sale yet.</p>
            <Button variant="secondary" size="lg" className="w-full" onClick={onChooseTickets}>
              Have a password? Enter it
            </Button>
          </div>
        ) : (
          <div className="flex justify-center">
            <Button
              disabled={soldOut}
              onClick={onChooseTickets}
              variant="outline"
              size="lg"
              className="co-fan-ticket-cta"
            >
              {soldOut
                ? "Sold out"
                : allFree
                  ? "RSVP"
                  : Number.isFinite(fromPrice) && fromPrice > 0
                    ? `Get tickets · from $${fromPrice.toFixed(2)}`
                    : "Get tickets"}
            </Button>
          </div>
        )
      }
    >
      {/* Hero image with floating back + share */}
      <div className="relative">
        <div className="w-full" style={{ aspectRatio: "1 / 1" }}>
          <EventImage
            src={resolveEventImage(event.image)}
            alt={event.name}
            className="w-full h-full object-cover"
          />
        </div>
        <div className="absolute inset-x-0 top-0 safe-top flex items-start justify-between px-4 pt-4">
          <button
            type="button"
            aria-label="Back"
            onClick={onBack}
            className="co-press flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-white"
          >
            <ArrowLeft size={20} />
          </button>
          <button
            type="button"
            aria-label="Share event"
            onClick={() => {
              const url = `${window.location.origin}/events/${encodeURIComponent(event.publicSlug || event.id)}`;
              navigator.clipboard?.writeText(url);
              showToast("Event link copied!");
            }}
            className="co-press flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-white"
          >
            <Share2 size={18} />
          </button>
        </div>
      </div>

      <div className="px-4 py-5 space-y-6 md:mx-auto md:max-w-2xl">
        <div className="space-y-1.5">
          <h2 className="text-[26px] font-bold text-white tracking-[-0.02em] leading-tight">
            {event.name}
          </h2>
          <p className="text-[13px] text-white/50">{formatEventWhen(event)}</p>
          {(event.venue || event.city) && (
            <p className="flex items-center gap-1.5 text-[13px] text-white/50">
              <MapPin size={13} className="shrink-0" />
              <span className="truncate">
                {[event.venue, event.city].filter(Boolean).join(", ")}
              </span>
            </p>
          )}
        </div>

        {event.description && (
          <section className="space-y-1.5" aria-label="About">
            <p className="text-[12px] font-semibold text-white/40 uppercase tracking-[0.08em]">
              About
            </p>
            <p className="text-[14px] text-white/70 leading-6 whitespace-pre-line">
              {event.description}
            </p>
          </section>
        )}

        <EventLocation event={event} details={details} />
      </div>
    </MobileScreen>
  );
}

const PERK_TEXT = (perk: { name: string; description?: string }) =>
  perk.description ? `${perk.name} · ${perk.description}` : perk.name;

/**
 * The ticket screen (Posh-style): a promo or presale code at the top, then every ticket type with its
 * description, perks and a − / + quantity. "Continue to checkout" appears once something is picked.
 */
export function TicketSelectView({
  event,
  dataMode,
  onBack,
  onContinue,
  onUnlockEvent,
  onRequestVipTable,
  userProfile,
  showToast,
}: {
  event: Event;
  dataMode: "mock" | "supabase";
  onBack: () => void;
  onContinue: (
    tier: TicketTier,
    quantity: number,
    codes: { accessCode?: string; promoCode?: string },
  ) => void;
  onUnlockEvent: (eventId: string, accessCode: string) => Promise<void>;
  onRequestVipTable: (payload: {
    eventId: string;
    name: string;
    phone: string;
    email?: string;
    guests: number;
    notes?: string;
  }) => Promise<void>;
  userProfile: { name: string; email: string; phone: string } | null;
  showToast: (m: string) => void;
}) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [code, setCode] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeStatus, setCodeStatus] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [codes, setCodes] = useState<{ accessCode?: string; promoCode?: string }>({});
  const [showVipForm, setShowVipForm] = useState(false);
  const [tableInquirySent, setTableInquirySent] = useState(false);
  const [vipSubmitting, setVipSubmitting] = useState(false);
  const [vipForm, setVipForm] = useState({
    name: userProfile?.name || "",
    phone: userProfile?.phone || "",
    email: userProfile?.email || "",
    guests: 6,
    notes: "",
  });

  // One ticket type per order: picking another type starts that one from zero.
  const updateQty = (id: string, delta: number, remaining: number) => {
    const current = quantities[id] || 0;
    const next = Math.max(0, Math.min(Math.min(8, remaining), current + delta));
    setQuantities(delta > 0 ? { [id]: next } : { ...quantities, [id]: next });
  };
  const tiers = fanTiers(event, Boolean(codes.accessCode));
  const selectedTier = tiers.find((t) => (quantities[t.id] || 0) > 0);
  const totalSelected = selectedTier ? quantities[selectedTier.id] || 0 : 0;
  const selectedFree = Boolean(
    selectedTier && (selectedTier.kind === "rsvp" || selectedTier.price === 0),
  );

  const applyCode = async () => {
    const clean = code.trim().toUpperCase();
    if (clean.length < 3) return;
    setCodeBusy(true);
    setCodeStatus(null);
    try {
      // A presale code unlocks hidden tickets; anything else is a discount code checked at checkout.
      await onUnlockEvent(event.id, clean);
      setCodes({ accessCode: clean });
      setCodeStatus({ type: "ok", text: "Tickets unlocked." });
    } catch {
      const demoPromo = event.promoCodes?.find((p) => p.code.toUpperCase() === clean);
      if (dataMode === "mock" && !demoPromo) {
        setCodes({});
        setCodeStatus({ type: "error", text: "That code isn't valid for this event." });
      } else {
        setCodes({ promoCode: clean });
        setCodeStatus({ type: "ok", text: `${clean} will be applied at checkout.` });
      }
    } finally {
      setCodeBusy(false);
    }
  };

  return (
    <MobileScreen
      contentWidth="narrow"
      header={<MobileHeader title="Tickets" subtitle={event.name} onBack={onBack} />}
      bottomBar={
        selectedTier && totalSelected > 0 ? (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={() => onContinue(selectedTier, totalSelected, codes)}
          >
            {selectedFree
              ? `Continue · ${totalSelected} ${totalSelected === 1 ? "spot" : "spots"} · Free`
              : `Continue to checkout · $${(selectedTier.price * totalSelected).toFixed(2)}`}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-6">
        <section className="space-y-2" aria-label="Code">
          <div className="flex gap-2">
            <input
              aria-label="Password, promo or presale code"
              className="co-input !min-h-11 !py-2 !text-sm flex-1"
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setCodeStatus(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void applyCode();
              }}
              placeholder="Password, promo or presale code"
            />
            <Button
              variant="secondary"
              disabled={codeBusy || code.trim().length < 3}
              onClick={() => void applyCode()}
            >
              {codeBusy ? "Checking…" : "Apply"}
            </Button>
          </div>
          {codeStatus && (
            <p
              className={`text-[12px] ${codeStatus.type === "error" ? "text-red-300" : "text-emerald-400"}`}
            >
              {codeStatus.text}
            </p>
          )}
        </section>

        <section className="space-y-2.5" aria-label="Ticket types">
          <h3 className="co-section-label">Choose tickets</h3>
          {tiers.length === 0 && (
            <p className="rounded-2xl border border-white/[0.07] p-4 text-[13px] text-white/50">
              {codes.accessCode
                ? "No tickets are on sale right now."
                : "Tickets aren't on sale yet. Have a password? Enter it above to see tickets."}
            </p>
          )}
          {tiers.map((tier) => {
            const remaining = Math.max(0, tier.quantity - tier.sold);
            const isSoldOut = remaining === 0;
            const qty = quantities[tier.id] || 0;
            const free = tier.kind === "rsvp" || tier.price === 0;
            return (
              <div
                key={tier.id}
                className={`co-ticket-glass-tile rounded-2xl border p-4 transition-colors ${
                  qty > 0 ? "is-selected border-[#F5A524]/45" : "border-white/[0.09]"
                } ${isSoldOut ? "opacity-50" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-white">{tier.name}</p>
                    <p className="mt-0.5 text-[13px] tabular-nums text-white/60">
                      {free ? "Free" : `$${tier.price.toFixed(2)}`}
                      {isSoldOut ? " · Sold out" : remaining <= 20 ? ` · ${remaining} left` : ""}
                    </p>
                  </div>
                  {!isSoldOut && (
                    <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-[#080808] p-1">
                      <button
                        type="button"
                        aria-label={`Decrease ${tier.name}`}
                        disabled={qty === 0}
                        onClick={() => updateQty(tier.id, -1, remaining)}
                        className="co-press grid size-9 place-items-center rounded-lg text-lg font-bold text-white/70 hover:text-white disabled:opacity-30"
                      >
                        −
                      </button>
                      <span
                        className="w-6 text-center text-sm font-bold tabular-nums"
                        aria-live="polite"
                      >
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${tier.name}`}
                        disabled={qty >= Math.min(8, remaining)}
                        onClick={() => updateQty(tier.id, 1, remaining)}
                        className="co-press grid size-9 place-items-center rounded-lg text-lg font-bold text-white/70 hover:text-white disabled:opacity-30"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
                {tier.description && (
                  <p className="mt-2 text-[12.5px] leading-snug text-white/55 whitespace-pre-line">
                    {tier.description}
                  </p>
                )}
                {(tier.entitlements || []).length > 0 && (
                  <ul
                    className="mt-2 space-y-1 text-[12.5px] text-white/65"
                    aria-label={`${tier.name} perks`}
                  >
                    {(tier.entitlements || []).map((perk, i) => (
                      <li key={`${perk.code}-${i}`} className="flex gap-1.5">
                        <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-[#F5A524]" />
                        <span>{PERK_TEXT(perk)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          {tiers.length > 1 && (
            <p className="text-[12px] text-white/35">One ticket type per order.</p>
          )}
        </section>

        {event.tableDeposit && event.tableDeposit > 0 && (
          <section className="space-y-2.5" aria-label="VIP table">
            <h3 className="co-section-label">VIP table</h3>
            <div className="co-ticket-glass-tile space-y-3 rounded-2xl border border-[#F5A524]/25 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[15px] font-semibold text-white">VIP Table Deposit</p>
                  <p className="text-sm font-semibold tabular-nums text-[#F5A524]">
                    ${event.tableDeposit}
                  </p>
                </div>
                <span className="text-[12px] font-semibold text-[#34D399]">Available</span>
              </div>
              {event.tableNotes && (
                <p className="text-[13px] leading-relaxed text-white/55">{event.tableNotes}</p>
              )}
              {showVipForm && !tableInquirySent ? (
                <div className="space-y-2.5 border-t border-white/[0.06] pt-2">
                  <div className="co-field-group">
                    <label className="co-field">
                      <span>Full name</span>
                      <input
                        value={vipForm.name}
                        onChange={(e) => setVipForm({ ...vipForm, name: e.target.value })}
                      />
                    </label>
                    <label className="co-field">
                      <span>Mobile</span>
                      <input
                        type="tel"
                        value={vipForm.phone}
                        onChange={(e) => setVipForm({ ...vipForm, phone: e.target.value })}
                      />
                    </label>
                    <label className="co-field">
                      <span>Party size</span>
                      <input
                        type="number"
                        min={1}
                        value={vipForm.guests}
                        onChange={(e) =>
                          setVipForm({ ...vipForm, guests: Math.max(1, Number(e.target.value)) })
                        }
                      />
                    </label>
                    <label className="co-field">
                      <span>Bottle / seating preferences (optional)</span>
                      <input
                        value={vipForm.notes}
                        onChange={(e) => setVipForm({ ...vipForm, notes: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      className="flex-1"
                      onClick={() => setShowVipForm(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      className="flex-1"
                      disabled={
                        vipSubmitting ||
                        !vipForm.name.trim() ||
                        vipForm.phone.replace(/\D/g, "").length < 7
                      }
                      onClick={async () => {
                        setVipSubmitting(true);
                        try {
                          await onRequestVipTable({
                            eventId: event.id,
                            name: vipForm.name.trim(),
                            phone: vipForm.phone.trim(),
                            email: vipForm.email.trim() || undefined,
                            guests: vipForm.guests,
                            notes: vipForm.notes.trim() || undefined,
                          });
                          setTableInquirySent(true);
                          setShowVipForm(false);
                          showToast("VIP request saved. The host will text you shortly.");
                        } catch (error) {
                          showToast(
                            error instanceof Error ? error.message : "Couldn't send the request.",
                          );
                        } finally {
                          setVipSubmitting(false);
                        }
                      }}
                    >
                      {vipSubmitting ? "Sending…" : "Submit inquiry"}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="secondary"
                  disabled={tableInquirySent}
                  className="w-full"
                  onClick={() => setShowVipForm(true)}
                >
                  {tableInquirySent ? "VIP inquiry saved" : "Request VIP table"}
                </Button>
              )}
            </div>
          </section>
        )}
      </div>
    </MobileScreen>
  );
}

/** "Venue, street, city" for maps: the street address when Covert OS has one, else the map point, else venue and city. */
export function mapQuery(
  event: Pick<Event, "venue" | "city">,
  details: PublicEventDetails | null,
): string {
  const venue = details?.venue || event.venue || "";
  const city = details?.city || event.city || "";
  if (details?.address) {
    return [venue, details.address, city, details.region].filter(Boolean).join(", ");
  }
  if (details && details.latitude != null && details.longitude != null) {
    return `${details.latitude},${details.longitude}`;
  }
  return [venue, city].filter(Boolean).join(", ");
}

/** Venue preview. Tapping it opens a focused, app-style location sheet with map choices. */
function EventLocation({ event, details }: { event: Event; details: PublicEventDetails | null }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const dragControls = useDragControls();
  const query = mapQuery(event, details);
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);
  const contact = details?.contactEmail ? (
    <a
      href={`mailto:${details.contactEmail}?subject=${encodeURIComponent(event.name)}`}
      className="co-link-row"
    >
      <Mail size={14} className="shrink-0" />
      <span className="truncate">Contact {details.organizerName || "the organizer"}</span>
    </a>
  ) : null;
  if (!query) return contact ? <section aria-label="Contact">{contact}</section> : null;
  const encoded = encodeURIComponent(query);
  const embedUrl = googleMapsEmbedUrl(query, import.meta.env.VITE_GOOGLE_MAPS_EMBED_KEY);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encoded}`;
  const appleMapsUrl = `https://maps.apple.com/?daddr=${encoded}&dirflg=d`;
  const venue = details?.venue || event.venue;
  const line = details?.address
    ? [details.address, details.city || event.city, details.region].filter(Boolean).join(", ")
    : details?.city || event.city;
  const addressToCopy = details?.address
    ? [details.address, details.city || event.city, details.region, details.country]
        .filter(Boolean)
        .join(", ")
    : query;

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(addressToCopy);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = addressToCopy;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    setCopied(true);
    hapticFeedback("success");
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section className="space-y-2.5" aria-label="Location">
      <p className="text-[12px] font-semibold text-white/40 uppercase tracking-[0.08em]">
        Location
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group block overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111] transition-colors hover:border-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A524]/60"
        aria-label={`View location for ${venue || query}`}
      >
        <div className="relative h-44 w-full overflow-hidden bg-[#1A1A1A] md:h-56">
          {embedUrl ? (
            <iframe
              title={`Map of ${venue || query}`}
              src={embedUrl}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              tabIndex={-1}
              aria-hidden="true"
              className="co-dark-google-map pointer-events-none absolute inset-0 h-full w-full border-0"
            />
          ) : (
            <MapFallback venue={venue || query} />
          )}
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            {venue && <p className="truncate text-[14px] font-semibold text-white">{venue}</p>}
            {line && <p className="truncate text-[12px] text-white/50">{line}</p>}
          </div>
          <span className="flex shrink-0 items-center gap-1 text-[12px] font-semibold text-[#F5A524] transition-transform group-hover:translate-x-0.5">
            Directions
            <ArrowUpRight size={14} />
          </span>
        </div>
      </button>
      {contact}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65 px-0 backdrop-blur-sm sm:items-center sm:p-5"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onMouseDown={(mouseEvent) => {
                  if (mouseEvent.target === mouseEvent.currentTarget) setOpen(false);
                }}
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Location for ${venue || query}`}
                  drag="y"
                  dragControls={dragControls}
                  dragListener={false}
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.5 }}
                  onDragEnd={(_, info) => {
                    if (info.offset.y > 105 || info.velocity.y > 650) setOpen(false);
                  }}
                  initial={{ y: 42, opacity: 0, scale: 0.98 }}
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={{ y: 30, opacity: 0, scale: 0.985 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="co-location-sheet safe-bottom max-h-[92vh] w-full overflow-y-auto rounded-t-[30px] p-4 shadow-2xl sm:max-w-xl sm:rounded-[30px] sm:p-5"
                >
                  <button
                    type="button"
                    aria-label="Swipe down to close location"
                    onPointerDown={(pointerEvent) => dragControls.start(pointerEvent)}
                    onClick={() => setOpen(false)}
                    className="mx-auto mb-4 flex min-h-6 w-24 touch-none items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  >
                    <span className="h-1.5 w-16 rounded-full bg-white/25" />
                  </button>
                  <div className="min-w-0">
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-[25px] font-semibold tracking-[-0.03em] text-white">
                        {venue || "Event location"}
                      </h2>
                      {line && (
                        <p className="mt-1 text-[14px] leading-relaxed text-white/45">{line}</p>
                      )}
                    </div>
                  </div>

                  <div className="relative mt-5 h-60 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#151515] sm:h-72">
                    {embedUrl ? (
                      <iframe
                        title={`Map of ${venue || query}`}
                        src={embedUrl}
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                        tabIndex={-1}
                        aria-hidden="true"
                        className="co-dark-google-map pointer-events-none absolute inset-0 h-full w-full border-0"
                      />
                    ) : (
                      <MapFallback venue={venue || query} />
                    )}
                    <span className="absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/20 shadow-xl backdrop-blur-md">
                      <span className="size-5 rounded-full border-[5px] border-white bg-white" />
                    </span>
                  </div>

                  <div className="co-glass-list mt-4">
                    <a
                      href={directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="co-glass-list-row"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.05]">
                        <MapPin size={18} />
                      </span>
                      <span className="flex-1 text-[15px] font-semibold">Open in Google Maps</span>
                      <ArrowUpRight size={17} className="text-white/55" />
                    </a>
                    <a
                      href={appleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="co-glass-list-row"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.05]">
                        <Map size={18} />
                      </span>
                      <span className="flex-1 text-[15px] font-semibold">Open in Apple Maps</span>
                      <ArrowUpRight size={17} className="text-white/55" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void copyAddress()}
                      className="co-glass-list-row"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.05]">
                        <Copy size={18} />
                      </span>
                      <span className="flex-1 text-left text-[15px] font-semibold">
                        {copied ? "Address copied" : "Copy address"}
                      </span>
                      {copied && <CheckCircle2 size={17} className="text-emerald-300" />}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </section>
  );
}

function MapFallback({ venue }: { venue: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(245,165,36,0.12),transparent_48%),linear-gradient(145deg,#202020,#0d0d0d)] px-6 text-center">
      <div>
        <span className="mx-auto grid size-11 place-items-center rounded-full border border-white/10 bg-black/35 text-[#F5A524] backdrop-blur-xl">
          <MapPin size={20} />
        </span>
        <p className="mt-2 text-[12px] font-semibold text-white/65">{venue}</p>
        <p className="mt-0.5 text-[10px] text-white/35">Open Google Maps for the live map</p>
      </div>
    </div>
  );
}

export function CheckoutView({
  event,
  tier,
  quantity,
  onConfirm,
  onBack,
  userProfile,
  setUserProfile,
  initialAccessCode,
  initialPromoCode,
  dataMode,
}: {
  event: Event;
  tier: TicketTier;
  quantity: number;
  onConfirm: (
    accessCode: string | undefined,
    promoCode: string | undefined,
    customerInfo: { name: string; email: string; phone: string },
    marketingConsent: { email: boolean; sms: boolean },
    demoPaymentResult: "success" | "cancelled" | "failed",
    buyerTermsVersion: string,
  ) => Promise<void>;
  onBack: () => void;
  userProfile: { name: string; email: string; phone: string } | null;
  setUserProfile: (p: { name: string; email: string; phone: string } | null) => void;
  /** Codes entered on the ticket screen. */
  initialAccessCode?: string;
  initialPromoCode?: string;
  dataMode: "mock" | "supabase";
}) {
  const [agreed, setAgreed] = useState(false);
  const [buyerTermsVersion, setBuyerTermsVersion] = useState("");
  const [legalError, setLegalError] = useState<string | null>(null);
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [marketingSms, setMarketingSms] = useState(false);
  const [demoPaymentResult, setDemoPaymentResult] = useState<"success" | "cancelled" | "failed">(
    "success",
  );
  const [promoCode, setPromoCode] = useState(initialPromoCode || "");
  const [accessCode, setAccessCode] = useState(initialAccessCode || "");
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | undefined>(undefined);
  const [discount, setDiscount] = useState(0);
  const [promoStatus, setPromoStatus] = useState<{
    type: "error" | "ok";
    text: string;
  } | null>(null);
  const [promoOpen, setPromoOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [customerInfo, setCustomerInfo] = useState({
    name: userProfile?.name || "",
    email: userProfile?.email || "",
    phone: userProfile?.phone || "",
  });
  // Credentials are present in authenticated demo mode, but checkout must remain browser-only.
  const productionCheckout = dataMode === "supabase";
  const [accountChoice, setAccountChoice] = useState<"account" | "guest" | null>(
    productionCheckout ? null : "guest",
  );
  const [accountMode, setAccountMode] = useState<"signin" | "signup">("signin");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);

  useEffect(() => {
    if (!productionCheckout) return;
    void requireSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (data.session) setAccountChoice("account");
      });
  }, [productionCheckout]);

  useEffect(() => {
    let active = true;
    getTicketingService()
      .getLegalDocuments()
      .then((documents) => {
        if (!active) return;
        setBuyerTermsVersion(
          documents.find((item) => item.document === "buyer_terms")?.version || "",
        );
        setLegalError(null);
      })
      .catch(() => active && setLegalError("Buyer terms are unavailable. Try again shortly."));
    return () => {
      active = false;
    };
  }, []);

  const authenticateFan = async () => {
    setAccountBusy(true);
    setAccountError(null);
    const response =
      accountMode === "signin"
        ? await requireSupabase().auth.signInWithPassword({
            email: customerInfo.email,
            password: accountPassword,
          })
        : await requireSupabase().auth.signUp({
            email: customerInfo.email,
            password: accountPassword,
          });
    if (response.error) setAccountError(response.error.message);
    else setAccountChoice("account");
    setAccountBusy(false);
  };

  const subtotal = tier.price * quantity;
  // RSVPs are always free and never carry a service fee.
  const isRSVP = event.isRSVPOnly || tier.kind === "rsvp" || tier.price === 0;
  const [feeConfig, setFeeConfig] = useState<FeeConfig | null>(null);
  useEffect(() => {
    if (isRSVP) return;
    let cancelled = false;
    getTicketingService()
      .getFeeConfig(event.id)
      .then((config) => !cancelled && setFeeConfig(config))
      .catch(() => !cancelled && setFeeConfig({ bps: 0, fixed: 0, paidCheckout: false }));
    return () => {
      cancelled = true;
    };
  }, [event.id, isRSVP]);
  // Display only: the server computes the fee on the hold and that is what Stripe charges.
  const serviceFee =
    isRSVP || !feeConfig ? 0 : serviceFeeFor(feeConfig, subtotal - discount, quantity);
  const total = Math.max(0, subtotal - discount + serviceFee);
  const paidSalesUnavailable =
    productionCheckout && !isRSVP && feeConfig !== null && !feeConfig.paidCheckout;
  const feeLoading = !isRSVP && feeConfig === null;

  const applyPromo = (raw: string = promoCode) => {
    const clean = raw.trim().toUpperCase();
    if (productionCheckout) {
      setAppliedPromoCode(clean || undefined);
      setDiscount(0);
      setPromoStatus(
        clean
          ? {
              type: "ok",
              text: "Code will be securely validated when inventory is reserved.",
            }
          : null,
      );
      return;
    }
    const matched = event.promoCodes?.find((p) => p.code.toUpperCase() === clean);
    if (!matched) {
      setDiscount(0);
      setAppliedPromoCode(undefined);
      setPromoStatus({ type: "error", text: "Code not valid for this event." });
      return;
    }
    if (matched.maxUsage && matched.usageCount >= matched.maxUsage) {
      setDiscount(0);
      setAppliedPromoCode(undefined);
      setPromoStatus({
        type: "error",
        text: "Promo code redemption limit reached.",
      });
      return;
    }
    const amt =
      matched.discountType === "percent" ? subtotal * (matched.value / 100) : matched.value;
    setDiscount(Math.min(subtotal, amt));
    setAppliedPromoCode(matched.code);
    setPromoStatus({
      type: "ok",
      text: `${matched.code} applied (-$${Math.min(subtotal, amt).toFixed(2)})`,
    });
    hapticFeedback("success");
  };

  const canConfirm =
    !isSubmitting &&
    !paidSalesUnavailable &&
    !feeLoading &&
    accountChoice !== null &&
    agreed &&
    Boolean(buyerTermsVersion) &&
    customerInfo.name.trim().length > 1 &&
    customerInfo.phone.replace(/\D/g, "").length >= 7 &&
    customerInfo.email.includes("@");

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setUserProfile(customerInfo);
    try {
      await onConfirm(
        accessCode.trim() || undefined,
        appliedPromoCode,
        customerInfo,
        { email: marketingEmail, sms: marketingSms },
        demoPaymentResult,
        buyerTermsVersion,
      );
      hapticFeedback("success");
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to complete checkout.");
      hapticFeedback("error");
    } finally {
      setIsSubmitting(false);
    }
  };

  // A code from the ticket screen is applied as soon as checkout opens.
  useEffect(() => {
    if (initialPromoCode) applyPromo(initialPromoCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const money = (value: number) => `$${value.toFixed(2)}`;
  const payLabel = isSubmitting
    ? "Processing…"
    : paidSalesUnavailable
      ? "Card payments not open yet"
      : isRSVP
        ? "Confirm RSVP"
        : feeLoading
          ? "Loading price…"
          : productionCheckout
            ? `Continue to payment · ${money(total)}`
            : `Complete demo checkout · ${money(total)}`;

  return (
    <MobileScreen
      contentWidth="narrow"
      header={<MobileHeader title="Checkout" subtitle={event.name} onBack={onBack} />}
      bottomBar={
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block text-[13px] text-white/55">
            {tier.name} × {quantity} ·{" "}
            <span className="font-semibold text-white tabular-nums">{money(total)}</span>
          </div>
          <Button
            disabled={!canConfirm}
            variant="gold"
            className="w-full md:w-auto md:min-w-[260px]"
            onClick={handleConfirm}
          >
            {!isRSVP &&
              productionCheckout &&
              !paidSalesUnavailable &&
              !feeLoading &&
              !isSubmitting && <Lock size={15} aria-hidden="true" />}
            {payLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* What you're buying */}
        <div className="flex items-center gap-3.5">
          <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-[#1A1A1A]">
            <EventImage
              src={resolveEventImage(event.image)}
              alt=""
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-white">{event.name}</p>
            <p className="truncate text-[12.5px] text-white/50">{formatEventWhen(event)}</p>
            {event.venue && <p className="truncate text-[12.5px] text-white/40">{event.venue}</p>}
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/25 bg-red-500/[0.08] px-3.5 py-3 text-[13px] text-red-300"
          >
            {submitError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-6">
            {accountChoice === null && (
              <section className="space-y-3" aria-label="Account">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <h3 className="co-section-label">Account</h3>
                    <p className="mt-1 text-[12.5px] text-white/45">
                      Optional. Keeps your passes in one place.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="co-text-button shrink-0"
                    onClick={() => setAccountChoice("guest")}
                  >
                    Continue as guest
                  </button>
                </div>
                <div className="posh-tab-bar posh-tab-bar-sub" role="tablist" aria-label="Account">
                  {(["signin", "signup"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={accountMode === mode}
                      className={accountMode === mode ? "is-active" : ""}
                      onClick={() => setAccountMode(mode)}
                    >
                      {mode === "signin" ? "Sign in" : "Create account"}
                    </button>
                  ))}
                </div>
                {accountError && <p className="text-[12px] text-red-300">{accountError}</p>}
                <div className="co-field-group">
                  <label className="co-field">
                    <span>Email</span>
                    <input
                      type="email"
                      placeholder="you@example.com"
                      autoComplete="email"
                      value={customerInfo.email}
                      onChange={(e) => setCustomerInfo({ ...customerInfo, email: e.target.value })}
                    />
                  </label>
                  <label className="co-field">
                    <span>Password</span>
                    <input
                      type="password"
                      placeholder="8 or more characters"
                      autoComplete={accountMode === "signin" ? "current-password" : "new-password"}
                      value={accountPassword}
                      onChange={(e) => setAccountPassword(e.target.value)}
                    />
                  </label>
                </div>
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={
                    accountBusy || !customerInfo.email.includes("@") || accountPassword.length < 8
                  }
                  onClick={() => void authenticateFan()}
                >
                  {accountBusy
                    ? "Please wait…"
                    : accountMode === "signin"
                      ? "Sign in"
                      : "Create account"}
                </Button>
              </section>
            )}

            <section className="space-y-3" aria-label="Your details">
              <div>
                <h3 className="co-section-label">Your details</h3>
                <p className="mt-1 text-[12.5px] text-white/45">
                  Your passes are sent to this phone and email.
                </p>
              </div>
              <div className="co-field-group">
                <label className="co-field">
                  <span>Full name</span>
                  <input
                    value={customerInfo.name}
                    onChange={(e) => setCustomerInfo({ ...customerInfo, name: e.target.value })}
                    placeholder="First and last name"
                    autoComplete="name"
                  />
                </label>
                <label className="co-field">
                  <span>Mobile</span>
                  <input
                    value={customerInfo.phone}
                    onChange={(e) => setCustomerInfo({ ...customerInfo, phone: e.target.value })}
                    type="tel"
                    placeholder="(555) 555-0123"
                    autoComplete="tel"
                  />
                </label>
                <label className="co-field">
                  <span>Email</span>
                  <input
                    value={customerInfo.email}
                    onChange={(e) => setCustomerInfo({ ...customerInfo, email: e.target.value })}
                    type="email"
                    placeholder="you@example.com"
                    autoComplete="email"
                  />
                </label>
                {tier.visibility === "code" && (
                  <label className="co-field">
                    <span>Access code</span>
                    <input
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                      placeholder="Required for this ticket"
                    />
                  </label>
                )}
              </div>
            </section>

            {!isRSVP && (
              <section className="space-y-3" aria-label="Payment">
                <h3 className="co-section-label">Payment</h3>
                {productionCheckout ? (
                  <div className="flex items-start gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5">
                    <Lock size={16} className="mt-0.5 shrink-0 text-white/45" aria-hidden="true" />
                    {paidSalesUnavailable ? (
                      <div>
                        <p className="text-[13.5px] font-medium text-white">
                          Card payments aren't open for this event yet
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-white/45">
                          The organizer is still setting up payments. Check back soon.
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-[13.5px] font-medium text-white">
                          Secure checkout with Stripe
                        </p>
                        <p className="mt-0.5 text-[12.5px] text-white/45">
                          Card, Apple Pay or Google Pay on the next step. Your tickets are held
                          while you pay.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5 space-y-3">
                    <div className="flex items-start gap-3">
                      <CreditCard
                        size={16}
                        className="mt-0.5 shrink-0 text-white/45"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-[13.5px] font-medium text-white">Demo payment</p>
                        <p className="mt-0.5 text-[12.5px] text-white/45">
                          No card details are collected; this only simulates the payment response.
                        </p>
                      </div>
                    </div>
                    <label className="co-field !px-0 !py-0 !border-0">
                      <span>Test response</span>
                      <select
                        value={demoPaymentResult}
                        onChange={(e) =>
                          setDemoPaymentResult(e.target.value as typeof demoPaymentResult)
                        }
                      >
                        <option value="success">Approved</option>
                        <option value="cancelled">Customer cancels</option>
                        <option value="failed">Payment fails</option>
                      </select>
                    </label>
                  </div>
                )}
              </section>
            )}

            <section className="space-y-1" aria-label="Agreements">
              <div className="mb-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-[12.5px] leading-5 text-white/55">
                <p className="font-semibold text-white/80">Refund policy</p>
                <p className="mt-1">{event.ticketingPolicy.refund}</p>
              </div>
              {legalError && <p className="mb-2 text-[12px] text-red-300">{legalError}</p>}
              <label className="co-check">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                <span>
                  I accept this event&rsquo;s refund policy and the{" "}
                  <a
                    href="/legal/buyer-terms"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#F5A524] underline underline-offset-2"
                  >
                    Buyer Terms
                  </a>
                  . Order and pass messages are always sent.
                </span>
              </label>
              <label className="co-check">
                <input
                  type="checkbox"
                  checked={marketingEmail}
                  onChange={(e) => setMarketingEmail(e.target.checked)}
                />
                <span>Email me about future events (optional)</span>
              </label>
              <label className="co-check">
                <input
                  type="checkbox"
                  checked={marketingSms}
                  onChange={(e) => setMarketingSms(e.target.checked)}
                />
                <span>Text me about future events (optional)</span>
              </label>
            </section>
          </div>

          {/* Order summary */}
          <section
            aria-label="Order summary"
            className="lg:col-span-5 lg:sticky lg:top-6 rounded-2xl border border-white/[0.07] bg-[#0F0F10] p-4 space-y-3.5"
          >
            <h3 className="co-section-label">Order summary</h3>
            <div className="flex justify-between gap-3 text-[13.5px]">
              <span className="text-white/80">
                {tier.name} <span className="text-white/40">× {quantity}</span>
              </span>
              <span className="tabular-nums text-white">{money(subtotal)}</span>
            </div>

            {!isRSVP && (
              <div>
                {promoOpen || appliedPromoCode ? (
                  <div className="space-y-1.5">
                    <div className="flex gap-2">
                      <input
                        aria-label="Promo code"
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") applyPromo();
                        }}
                        placeholder="Promo code"
                        className="co-input !min-h-10 !py-2 !text-sm flex-1"
                      />
                      <Button variant="secondary" size="sm" onClick={() => applyPromo()}>
                        Apply
                      </Button>
                    </div>
                    {promoStatus && (
                      <p
                        className={`text-[12px] ${promoStatus.type === "error" ? "text-red-400" : "text-emerald-400"}`}
                      >
                        {promoStatus.text}
                      </p>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    className="co-text-button"
                    onClick={() => setPromoOpen(true)}
                  >
                    Add promo code
                  </button>
                )}
              </div>
            )}

            <div className="space-y-1.5 border-t border-white/[0.07] pt-3.5 text-[13px]">
              {discount > 0 && (
                <div className="flex justify-between text-emerald-400 tabular-nums">
                  <span>Discount</span>
                  <span>-{money(discount)}</span>
                </div>
              )}
              {!isRSVP && (
                <div className="flex justify-between text-white/50 tabular-nums">
                  <span>Service fee</span>
                  <span>{feeLoading ? "…" : money(serviceFee)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-[16px] font-semibold text-white tabular-nums">
                <span>Total</span>
                <span>{money(total)}</span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </MobileScreen>
  );
}

function ConfirmationView({
  event,
  ticket,
  onBack,
  showToast,
}: {
  event: Event;
  ticket: TicketRecord;
  onBack: () => void;
  showToast: (m: string) => void;
}) {
  const [addedToWallet, setAddedToWallet] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const walletPlatform = /android/i.test(navigator.userAgent)
    ? "google"
    : /iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent)
      ? "apple"
      : "generic";
  const walletUrl =
    walletPlatform === "google"
      ? ticket.googleWalletUrl
      : walletPlatform === "apple"
        ? ticket.appleWalletUrl
        : ticket.appleWalletUrl || ticket.googleWalletUrl;
  const walletLabel =
    walletPlatform === "google"
      ? "Save to Google Wallet"
      : walletPlatform === "apple"
        ? "Add to Apple Wallet"
        : "Save to mobile wallet";

  useEffect(() => {
    let active = true;
    const payload = ticket.qrPayload || ticket.code;
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      color: { dark: "#0B0C10", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [ticket.code, ticket.qrPayload]);

  return (
    <MobileScreen
      contentWidth="narrow"
      header={<MobileHeader title="Your Pass" subtitle="FOURTH ROPE" onBack={onBack} />}
      bottomBar={
        <div className="flex flex-col gap-2.5 w-full">
          <Button
            variant={addedToWallet ? "gold" : "primary"}
            className="w-full min-h-[52px] text-[16px] font-bold"
            onClick={() => {
              if (!walletUrl) {
                showToast(
                  "Wallet pass signing is not connected yet. Your QR pass is available on screen.",
                );
                return;
              }
              setAddedToWallet(true);
              window.location.assign(walletUrl);
            }}
          >
            <Smartphone size={19} />
            {addedToWallet ? "Opening wallet…" : walletLabel}
          </Button>
          <Button variant="secondary" className="w-full" onClick={onBack}>
            Back to Shows
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        <div className="md:col-span-5 space-y-4">
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-[#34D399]/10 border border-[#34D399]/25">
            <CheckCircle2 size={24} className="text-[#34D399] shrink-0" />
            <div>
              <p className="font-bold text-[15px] text-[#F0F1F5]">Order Confirmed</p>
              <p className="text-[12px] text-[#C8CDD8]">
                SMS & Email pass sent to {ticket.customerPhone}
              </p>
            </div>
          </div>
        </div>

        <div className="md:col-span-7">
          <div className="bg-[#161619] text-[#F5F5F3] border border-white/10 rounded-2xl p-6 space-y-5 shadow-2xl max-w-[440px] mx-auto w-full">
            <div className="flex justify-between items-start gap-3">
              <div>
                <p className="text-[11px] font-bold text-zinc-500">FOURTH ROPE PASS</p>
                <h2 className="font-display-title text-2xl font-extrabold leading-tight mt-0.5">
                  {event.name}
                </h2>
              </div>
              <User size={20} className="text-zinc-500 shrink-0" />
            </div>

            <div className="flex flex-col items-center justify-center py-4 bg-white rounded-2xl border border-zinc-200">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`Scannable QR pass for ${ticket.code}`}
                  className="w-44 h-44 object-contain"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-xs text-zinc-400">
                  Generating QR...
                </div>
              )}
              <p className="font-mono text-sm font-bold tracking-wider mt-2 tabular-nums">
                {ticket.code}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/10 text-[13px]">
              <div>
                <p className="text-[11px] text-zinc-500">Guest</p>
                <p className="font-bold truncate">{ticket.customerName}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-zinc-500">Tier & Qty</p>
                <p className="font-bold truncate">
                  {ticket.tierName} × {ticket.quantity}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-zinc-500">Date & Doors</p>
                <p className="font-bold tabular-nums">{formatEventWhen(event)}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-zinc-500">Venue</p>
                <p className="font-bold truncate">{event.venue}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </MobileScreen>
  );
}
