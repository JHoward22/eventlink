// @ts-nocheck -- ported prototype code; strict types pending
import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  CheckCircle2,
  CreditCard,
  Filter,
  House,
  LogIn,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Plus,
  Search,
  Share2,
  Smartphone,
  Ticket,
  Trash2,
  User,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { Event, PublicEventDetails, SavedCardsStatus, TicketRecord, TicketTier } from "../types";
import { resolveEventImage } from "../eventAssets";
import {
  Button,
  Card,
  EventImage,
  MOBILE_HEADER_FRAME_CLASS,
  MobileHeader,
  MobileScreen,
  hapticFeedback,
} from "./MobileShell";
import { hasSupabaseConfig, requireSupabase } from "../integrations/supabase/client";
import { Drawer } from "vaul";
import { getTicketingService } from "../services";
import type { FeeConfig } from "../services/TicketingService";
import { serviceFeeFor } from "../fees";
import { formatEventWhen } from "../dates";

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
  const [confirmedTicket, setConfirmedTicket] = useState<TicketRecord | null>(null);
  const [claimToken, setClaimToken] = useState("");
  const [claimBusy, setClaimBusy] = useState(false);
  const [fanSignInContact, setFanSignInContact] = useState("");
  const [claimError, setClaimError] = useState<string | null>(null);
  const [retrievalStarted, setRetrievalStarted] = useState(false);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [filter, setFilter] = useState<"upcoming" | "past" | "tickets">("upcoming");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [showFilters, setShowFilters] = useState(false);
  const [fanNav, setFanNav] = useState<"home" | "tickets" | "profile">("home");

  useEffect(() => {
    if (initialEventId) {
      const found = findEvent(initialEventId);
      if (found) setSelectedEvent(found);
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
      setFanNav("tickets");
      setFilter("tickets");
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
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
      setFanNav("profile");
      showToast(cards === "saved" ? "Card saved to your profile." : "No card was added.");
      return;
    }
    const outcome = params.get("checkout");
    if (!outcome) return;
    const sessionId = params.get("session_id") || "";
    params.delete("checkout");
    params.delete("session_id");
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    if (outcome === "cancelled") {
      showToast("Checkout cancelled. You weren't charged.");
      return;
    }
    if (outcome !== "success" || !sessionId || !onConfirmPaidCheckout) return;
    let stopped = false;
    setPaidReturn("waiting");
    setFanNav("tickets");
    setFilter("tickets");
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
        showToast(error instanceof Error ? error.message : "Payment received. Your tickets are on the way by email.");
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
    setFanNav("tickets");
    setFilter("tickets");
    void claimGuestOrder(token);
  }, [retrievalStarted]);

  if (confirmedTicket && activeSelectedEvent) {
    return (
      <ConfirmationView
        event={activeSelectedEvent}
        ticket={confirmedTicket}
        showToast={showToast}
        onBack={() => {
          setConfirmedTicket(null);
          setSelectedEvent(null);
          setSelectedTier(null);
          setIsCheckout(false);
          setQuantity(1);
        }}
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
        onBack={() => setIsCheckout(false)}
        onConfirm={async (
          accessCode,
          promoCode,
          customerInfo,
          marketingConsent,
          demoPaymentResult,
        ) => {
          const newTicket = await onPurchaseComplete({
            event: activeSelectedEvent,
            tier: selectedTier,
            quantity,
            accessCode,
            promoCode,
            customerInfo,
            marketingConsent,
            demoPaymentResult,
          });
          setConfirmedTicket(newTicket);
          setIsCheckout(false);
        }}
      />
    );
  }

  if (activeSelectedEvent) {
    return (
      <EventDetailView
        event={activeSelectedEvent}
        showToast={showToast}
        onBack={() => setSelectedEvent(null)}
        onRequestVipTable={onRequestVipTable}
        onUnlockEvent={onUnlockEvent}
        onSelectTier={(tier, qty) => {
          setSelectedTier(tier);
          setQuantity(qty);
          setIsCheckout(true);
        }}
        userProfile={userProfile}
        onQuickRSVP={async () => {
          if (!userProfile) return;
          try {
            const newTicket = await onPurchaseComplete({
              event: activeSelectedEvent,
              tier: activeSelectedEvent.tiers[0],
              quantity: 1,
              customerInfo: userProfile,
            });
            setConfirmedTicket(newTicket);
            showToast("RSVP confirmed!");
          } catch (err) {
            showToast(err instanceof Error ? err.message : "Unable to confirm RSVP.");
          }
        }}
      />
    );
  }

  const categories = ["All", "4th Rope Wrestling", "Westside Gunn", "Afterparty"];

  const filteredEvents = events.filter((e) => {
    if (e.status === "Draft" || e.isTemplate) return false;
    const matchesSearch =
      e.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.venue.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.city.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === "All" || e.category === categoryFilter;
    const isPast = e.isPast || e.status === "Ended";
    if (filter === "upcoming") return matchesSearch && matchesCategory && !isPast;
    if (filter === "past") return matchesSearch && matchesCategory && isPast;
    return matchesSearch && matchesCategory;
  });

  const openFanHome = () => {
    setFanNav("home");
    setFilter("upcoming");
    setShowSearch(false);
  };

  const openFanTickets = () => {
    setFanNav("tickets");
    setFilter("tickets");
    setShowSearch(false);
  };

  const openFanProfile = () => {
    setFanNav("profile");
    setShowSearch(false);
  };

  const fanBottomBar = (
    <nav className="fan-bottom-nav grid grid-cols-3 gap-1 md:hidden" aria-label="Fan navigation">
      {[
        { id: "home", label: "Home", icon: House, onClick: openFanHome },
        { id: "tickets", label: "Tickets", icon: Ticket, onClick: openFanTickets },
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
        <span className="block text-[17px] font-extrabold tracking-[-0.03em] text-white">
          FOURTH ROPE
        </span>
      </button>
      <nav
        className="hidden items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1 md:flex"
        aria-label="Fan navigation"
      >
        {[
          { id: "home", label: "Discover", onClick: openFanHome },
          { id: "tickets", label: "My tickets", onClick: openFanTickets },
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
            className="hidden min-h-9 rounded-lg border border-[#F59E0B]/25 bg-[#F59E0B]/10 px-3 text-[12px] font-bold text-[#FBBF24] lg:inline-flex lg:items-center"
          >
            Ticket operations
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
        <button
          type="button"
          aria-label="Filter events"
          onClick={() => setShowFilters(true)}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
            categoryFilter !== "All"
              ? "border-[#F59E0B] bg-[#F59E0B] text-[#160f02]"
              : "border-white/10 text-[#a0a0a7] hover:text-white"
          }`}
        >
          <Filter size={19} />
        </button>
      </div>
    </header>
  );

  if (fanNav === "profile") {
    return (
      <MobileScreen header={fanHeader} bottomBar={fanBottomBar} className="fan-surface">
        <FanProfileView
          userProfile={userProfile}
          setUserProfile={setUserProfile}
          onOpenTickets={openFanTickets}
          showToast={showToast}
        />
      </MobileScreen>
    );
  }

  return (
    <MobileScreen header={fanHeader} bottomBar={fanBottomBar} className="fan-surface">
      <div className="space-y-8">
        {paidReturn && (
          <div className="flex items-center gap-3 rounded-2xl border border-[#F5A524]/25 bg-[#F5A524]/[0.07] p-4" role="status">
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

        {/* Posh tab bar filter + Tablet/Desktop Inline Search */}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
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
                  setFilter(tab.id as "upcoming" | "past" | "tickets");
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

        {filter === "tickets" ? (
          <div className="space-y-4">
            {!userProfile ? (
              <div className="py-8 space-y-6 max-w-[360px] mx-auto">
                <div className="text-center space-y-2">
                  <div className="mx-auto h-14 w-14 rounded-full bg-[#F5A524]/15 flex items-center justify-center">
                    <Ticket size={22} className="text-[#F5A524]" />
                  </div>
                  <h3 className="text-[20px] font-bold text-white">Access your tickets</h3>
                  <p className="text-[13px] text-white/50">
                    Enter your phone number or email to sign in and view your tickets.
                  </p>
                </div>
                <div className="space-y-3">
                  <input
                    value={fanSignInContact}
                    onChange={(e) => setFanSignInContact(e.target.value)}
                    placeholder="Phone number or email"
                    className="co-input"
                    type="text"
                    inputMode="email"
                  />
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={fanSignInContact.trim().length < 5}
                    onClick={() => {
                      const contact = fanSignInContact.trim();
                      const isEmail = contact.includes("@");
                      setUserProfile({
                        name: "",
                        email: isEmail ? contact : "",
                        phone: !isEmail ? contact : "",
                      });
                      setFanSignInContact("");
                      showToast("Signed in successfully!");
                    }}
                  >
                    Sign in
                  </Button>
                </div>
              </div>
            ) : tickets.length === 0 ? (
              <Card className="py-12 text-center space-y-3">
                <Ticket size={36} className="mx-auto text-zinc-600" />
                <p className="text-sm text-zinc-400">
                  No active passes yet. Grab tickets to an upcoming show.
                </p>
                <Button variant="primary" onClick={() => setFilter("upcoming")} className="mx-auto">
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
                          setSelectedEvent(evt);
                          setConfirmedTicket(tk);
                        }}
                        className="flex items-center gap-3.5 hover:border-white/20 transition-colors"
                      >
                        <EventImage
                          src={resolveEventImage(evt.image)}
                          alt={evt.name}
                          className="w-16 h-16 rounded-xl object-cover shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-[15px] text-[#F0F1F5] truncate">
                            {tk.eventName}
                          </p>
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
                        Your event policy still applies. Paid orders require staff review and a
                        completed provider refund.
                      </p>
                    </div>
                    {cancelError && (
                      <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-300">
                        {cancelError}
                      </p>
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
                              error instanceof Error
                                ? error.message
                                : "Unable to request cancellation.",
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
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5 xl:grid-cols-3">
              {filteredEvents.map((event, i) => {
                const lowestPrice = Math.min(...event.tiers.map((t) => t.price));
                const soldOut = event.tiers.every((t) => t.sold >= t.quantity);
                return (
                  <motion.div
                    key={event.id}
                    initial={{ opacity: 0, y: 32 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ type: "spring", damping: 28, stiffness: 260, delay: i * 0.055 }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        hapticFeedback("light");
                        setSelectedEvent(event);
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
                            {event.category} · {formatEventWhen(event)}
                          </p>
                          <h3 className="mt-1.5 font-display-title text-[30px] font-extrabold text-white leading-[0.93] tracking-[-0.03em] md:text-[36px]">
                            {event.name}
                          </h3>
                        </div>
                      </div>
                      <div className="absolute inset-x-5 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-white/[0.1] py-3.5 md:inset-x-6">
                        <p className="text-[12px] font-semibold text-white/50 truncate">
                          {event.venue} · {event.city}
                        </p>
                        <span className={`text-[13px] font-extrabold tabular-nums whitespace-nowrap ${soldOut ? "text-white/35" : "text-white"}`}>
                          {soldOut
                            ? "Sold Out"
                            : event.isRSVPOnly
                              ? "Free RSVP"
                              : `From $${lowestPrice}`}
                        </span>
                      </div>
                    </button>
                  </motion.div>
                );
              })}
            </div>

            {filteredEvents.length === 0 && (
              <Card className="py-12 text-center space-y-3">
                <Search size={32} className="mx-auto text-[#676C7A]" />
                <p className="text-sm text-[#8C92A0]">No {filter} events match your filters.</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchQuery("");
                    setCategoryFilter("All");
                    setShowSearch(false);
                  }}
                  className="mx-auto"
                >
                  Reset Filters
                </Button>
              </Card>
            )}
          </div>
        )}
      </div>

      <Drawer.Root open={showFilters} onOpenChange={setShowFilters}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-[1.75rem] border-t border-white/[0.08] bg-[#111111] px-5 pt-5 pb-8 focus:outline-none">
            <div className="mx-auto mb-5 h-[3px] w-10 rounded-full bg-white/20" />
            <h3 className="mb-4 text-[18px] font-bold text-white tracking-[-0.02em]">Filter by Brand / Roster</h3>
            <div className="grid grid-cols-2 gap-2.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`min-h-[44px] rounded-xl co-press px-3 text-[13px] font-semibold border transition-colors ${
                    categoryFilter === cat
                      ? "border-[#F5A524]/40 bg-[#F5A524]/10 text-[#F5A524]"
                      : "border-white/[0.08] bg-white/[0.04] text-white/50"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <Button variant="primary" className="mt-5 w-full" onClick={() => setShowFilters(false)}>
              Apply Filter
            </Button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </MobileScreen>
  );
}

function FanProfileView({
  userProfile,
  setUserProfile,
  onOpenTickets,
  showToast,
}: {
  userProfile: { name: string; email: string; phone: string } | null;
  setUserProfile: (profile: { name: string; email: string; phone: string } | null) => void;
  onOpenTickets: () => void;
  showToast: (message: string) => void;
}) {
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState(userProfile?.name || "");
  const [email, setEmail] = useState(userProfile?.email || "");
  const [phone, setPhone] = useState(userProfile?.phone || "");
  const [savedDetails, setSavedDetails] = useState({ name: userProfile?.name || "", phone: userProfile?.phone || "" });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Demo mode has no sign-in: the profile shows as signed in with demo cards.
  const demo = !hasSupabaseConfig;
  const signedIn = demo || Boolean(signedInEmail);

  useEffect(() => {
    if (!hasSupabaseConfig) return;
    const client = requireSupabase();
    void client.auth.getSession().then(({ data }) => {
      const user = data.session?.user;
      if (!user || user.is_anonymous) return;
      const metadata = user.user_metadata || {};
      const nextProfile = {
        name: String(metadata["name"] || metadata["full_name"] || userProfile?.name || ""),
        email: user.email || userProfile?.email || "",
        phone: String(metadata["phone"] || userProfile?.phone || ""),
      };
      setSignedInEmail(nextProfile.email);
      setName(nextProfile.name);
      setEmail(nextProfile.email);
      setPhone(nextProfile.phone);
      setSavedDetails({ name: nextProfile.name, phone: nextProfile.phone });
      setUserProfile(nextProfile);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      if (!demo) {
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
    if (!demo) await requireSupabase().auth.signOut();
    setSignedInEmail(null);
    setUserProfile(null);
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
  const detailsChanged = name.trim() !== savedDetails.name.trim() || phone.trim() !== savedDetails.phone.trim();

  if (!signedIn) {
    return (
      <div className="mx-auto w-full max-w-md space-y-6 pb-8 pt-2">
        <div className="space-y-1.5">
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-white">Your profile</h1>
          <p className="text-[13.5px] leading-5 text-white/50">
            Optional. Keep your passes together, check out faster and save cards for next time.
          </p>
        </div>

        <div className="posh-tab-bar" role="tablist" aria-label="Profile">
          {(["signin", "signup"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              className={mode === item ? "is-active" : ""}
              onClick={() => setMode(item)}
            >
              {item === "signin" ? "Sign in" : "Create profile"}
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/[0.08] px-3.5 py-3 text-[13px] text-red-200">
            {error}
          </p>
        )}

        <div className="co-field-group">
          {mode === "signup" && (
            <label className="co-field">
              <span>Name</span>
              <input value={name} autoComplete="name" placeholder="First and last name" onChange={(e) => setName(e.target.value)} />
            </label>
          )}
          <label className="co-field">
            <span>Email</span>
            <input type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {mode === "signup" && (
            <label className="co-field">
              <span>Mobile</span>
              <input type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 555-0123" value={phone} onChange={(e) => setPhone(e.target.value)} />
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
                if (e.key === "Enter" && email.includes("@") && password.length >= 8) void authenticate();
              }}
            />
          </label>
        </div>

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          disabled={busy || !email.includes("@") || password.length < 8 || (mode === "signup" && !name.trim())}
          onClick={() => void authenticate()}
        >
          <LogIn size={16} />
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create profile"}
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-7 pb-8 pt-2">
      <header className="flex items-center gap-4">
        <div className="relative grid size-16 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#F8B23A] to-[#B4690E] text-[20px] font-bold text-[#140e02] shadow-[0_8px_24px_-10px_rgba(245,158,11,0.6)]">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] text-white">{name || "Your profile"}</h1>
          <p className="truncate text-[13.5px] text-white/50">{signedInEmail || email || "Demo profile"}</p>
        </div>
        {!demo && (
          <Button variant="ghost" size="sm" onClick={() => void signOut()} aria-label="Sign out">
            <LogOut size={15} />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        )}
      </header>

      <button
        type="button"
        onClick={onOpenTickets}
        className="co-press flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5 text-left hover:border-white/[0.12]"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#F5A524]/10 text-[#F5A524]">
          <Ticket size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-medium text-white">My tickets</span>
          <span className="block text-[12.5px] text-white/45">Passes for upcoming and past events</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-white/30" />
      </button>

      {error && (
        <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/[0.08] px-3.5 py-3 text-[13px] text-red-200">
          {error}
        </p>
      )}

      <section className="space-y-3" aria-label="Personal details">
        <div>
          <h2 className="co-section-label">Personal details</h2>
          <p className="mt-1 text-[12.5px] text-white/45">Fills in checkout for you.</p>
        </div>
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
            <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>
        {detailsChanged && (
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || !name.trim()} onClick={() => void saveProfile()}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setName(savedDetails.name);
                setPhone(savedDetails.phone);
              }}
            >
              Cancel
            </Button>
          </div>
        )}
      </section>

      <PaymentMethods showToast={showToast} />
    </div>
  );
}

const CARD_BRANDS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
  diners: "Diners Club",
  jcb: "JCB",
  unionpay: "UnionPay",
  cartes_bancaires: "Cartes Bancaires",
  eftpos_au: "eftpos",
};
const WALLETS: Record<string, string> = { apple_pay: "Apple Pay", google_pay: "Google Pay", link: "Link" };

/** Profile › Payment methods: saved cards (from checkout or added here) and what checkout accepts. */
export function PaymentMethods({ showToast }: { showToast: (message: string) => void }) {
  const [status, setStatus] = useState<SavedCardsStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getTicketingService()
      .listSavedCards()
      .then((next) => active && setStatus(next))
      .catch((e) => active && setLoadError(e instanceof Error ? e.message : "Couldn't load your cards."));
    return () => {
      active = false;
    };
  }, []);

  const addCard = async () => {
    setBusy("add");
    try {
      const url = new URL(window.location.href);
      url.search = "";
      url.hash = "";
      const { redirectUrl } = await getTicketingService().addSavedCard(url.toString());
      window.location.assign(redirectUrl);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Couldn't open the card form.");
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    try {
      setStatus(await getTicketingService().removeSavedCard(id));
      showToast("Card removed.");
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Couldn't remove that card.");
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  };

  return (
    <section className="space-y-3" aria-label="Payment methods">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="co-section-label">Payment methods</h2>
          <p className="mt-1 text-[12.5px] text-white/45">Saved securely with Stripe. Pick one at checkout.</p>
        </div>
        {status?.available && (
          <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => void addCard()}>
            <Plus size={14} />
            {busy === "add" ? "Opening…" : "Add card"}
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.02]">
        {status === null && !loadError && (
          <div className="space-y-2 p-4" aria-busy="true">
            <div className="h-4 w-40 animate-pulse rounded bg-white/[0.06]" />
            <div className="h-4 w-28 animate-pulse rounded bg-white/[0.06]" />
          </div>
        )}
        {loadError && <p className="p-4 text-[13px] text-red-300">{loadError}</p>}
        {status && !status.available && (
          <p className="p-4 text-[13px] text-white/50">Card payments aren't set up yet, so there's nothing to save.</p>
        )}
        {status?.available && status.methods.length === 0 && (
          <div className="flex items-center gap-3 p-4">
            <CreditCard size={18} className="shrink-0 text-white/35" />
            <p className="text-[13px] text-white/50">
              No saved cards. Tick "Save my info" when you pay, or add one here.
            </p>
          </div>
        )}
        {status?.available &&
          status.methods.map((card) => (
            <div key={card.id} className="flex items-center gap-3 border-b border-white/[0.05] px-4 py-3.5 last:border-b-0">
              <span className="grid h-8 w-11 shrink-0 place-items-center rounded-md border border-white/10 bg-white/[0.04] text-[10px] font-bold uppercase tracking-wide text-white/70">
                {(CARD_BRANDS[card.brand] || card.brand).slice(0, 4)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] text-white">
                  {CARD_BRANDS[card.brand] || card.brand} •••• {card.last4}
                  {card.wallet && WALLETS[card.wallet] && (
                    <span className="ml-2 text-[12px] text-white/45">via {WALLETS[card.wallet]}</span>
                  )}
                </p>
                <p className={`text-[12px] ${card.expired ? "text-red-300" : "text-white/45"}`}>
                  {card.expired ? "Expired" : "Expires"} {String(card.expMonth).padStart(2, "0")}/{String(card.expYear).slice(-2)}
                </p>
              </div>
              {confirming === card.id ? (
                <div className="flex shrink-0 gap-1.5">
                  <Button variant="danger" size="sm" disabled={busy !== null} onClick={() => void remove(card.id)}>
                    {busy === card.id ? "Removing…" : "Remove"}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setConfirming(null)}>
                    Keep
                  </Button>
                </div>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy !== null}
                  aria-label={`Remove card ending ${card.last4}`}
                  onClick={() => setConfirming(card.id)}
                >
                  <Trash2 size={14} />
                </Button>
              )}
            </div>
          ))}
      </div>
      <p className="text-[12px] text-white/40">Checkout also takes Apple Pay, Google Pay and Link.</p>
    </section>
  );
}

export function EventDetailView({
  event,
  onBack,
  onSelectTier,
  onRequestVipTable,
  onUnlockEvent,
  userProfile,
  onQuickRSVP,
  showToast,
}: {
  event: Event;
  onBack: () => void;
  onSelectTier: (tier: TicketTier, qty: number) => void;
  onRequestVipTable: (payload: {
    eventId: string;
    name: string;
    phone: string;
    email?: string;
    guests: number;
    notes?: string;
  }) => Promise<void>;
  onUnlockEvent: (eventId: string, accessCode: string) => Promise<void>;
  userProfile: { name: string; email: string; phone: string } | null;
  onQuickRSVP: () => void;
  showToast: (m: string) => void;
}) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [showVipForm, setShowVipForm] = useState(false);
  const [tableInquirySent, setTableInquirySent] = useState(false);
  const [vipForm, setVipForm] = useState({
    name: userProfile?.name || "",
    phone: userProfile?.phone || "",
    email: userProfile?.email || "",
    guests: 6,
    notes: "",
  });
  const [vipSubmitting, setVipSubmitting] = useState(false);
  const [accessCode, setAccessCode] = useState("");
  const [accessBusy, setAccessBusy] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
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

  const isRSVPOnly = !!event.isRSVPOnly;
  const hasUserInfo = !!(
    userProfile &&
    userProfile.name &&
    (userProfile.email || userProfile.phone)
  );

  const updateQty = (id: string, delta: number, remaining: number) => {
    const current = quantities[id] || 0;
    const maxAllowed = Math.min(8, remaining);
    const next = Math.max(0, Math.min(maxAllowed, current + delta));
    if (delta > 0) {
      setQuantities({ [id]: next });
    } else {
      setQuantities({ ...quantities, [id]: next });
    }
  };

  const selectedTier = event.tiers.find((t) => (quantities[t.id] || 0) > 0);
  const totalSelected = selectedTier ? quantities[selectedTier.id] : 0;

  const handleAction = () => {
    if (isRSVPOnly) {
      if (hasUserInfo) onQuickRSVP();
      else onSelectTier(event.tiers[0], 1);
      return;
    }
    if (selectedTier) {
      onSelectTier(selectedTier, totalSelected);
    }
  };

  return (
    <MobileScreen
      noPadding
      bottomBar={
        <Button
          disabled={!isRSVPOnly && totalSelected === 0}
          onClick={handleAction}
          variant="primary"
          className="w-full min-h-[52px] text-[16px] font-bold"
        >
          {isRSVPOnly
            ? hasUserInfo
              ? "Confirm RSVP"
              : "RSVP"
            : totalSelected > 0 && selectedTier
              ? selectedTier.kind === "rsvp" || selectedTier.price === 0
                ? `RSVP · ${totalSelected} ${totalSelected === 1 ? "spot" : "spots"} · Free`
                : `Get Tickets · $${(selectedTier.price * totalSelected).toLocaleString()}`
              : event.tiers.length > 0 &&
                  event.tiers.every((tier) => tier.kind === "rsvp" || tier.price === 0)
                ? "Choose your RSVP"
                : "Select tickets"}
        </Button>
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
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-white"
          >
            <ArrowLeft size={20} />
          </button>
          <button
            type="button"
            aria-label="Share event"
            onClick={() => {
              const url = `${window.location.origin}/?event=${event.id}`;
              navigator.clipboard?.writeText(url);
              showToast("Event link copied!");
            }}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full bg-black/50 backdrop-blur-md border border-white/10 text-white"
          >
            <Share2 size={18} />
          </button>
        </div>
      </div>

      <div className="px-4 py-5 space-y-5">
        {/* Event name + date + location */}
        <div className="space-y-1.5">
          <h2 className="text-[26px] font-bold text-white tracking-[-0.02em] leading-tight">
            {event.name}
          </h2>
          <p className="text-[13px] text-white/50">
            {formatEventWhen(event)}
          </p>
          {(event.venue || event.city) && (
            <p className="flex items-center gap-1.5 text-[13px] text-white/50">
              <MapPin size={13} className="shrink-0" />
              <span className="truncate">{[event.venue, event.city].filter(Boolean).join(", ")}</span>
            </p>
          )}
        </div>

        {/* Promo / presale code */}
        <div className="border-t border-white/[0.07] pt-4 space-y-1.5">
          <div className="flex gap-2">
            <input
              aria-label="Promo or presale access code"
              className="co-input py-2.5 text-sm flex-1"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
              placeholder="Have a promo or presale code?"
            />
            <Button
              variant="secondary"
              disabled={accessBusy || accessCode.trim().length < 3}
              onClick={async () => {
                setAccessBusy(true);
                setAccessError(null);
                try {
                  await onUnlockEvent(event.id, accessCode);
                } catch (error) {
                  setAccessError(
                    error instanceof Error ? error.message : "Unable to unlock presale.",
                  );
                } finally {
                  setAccessBusy(false);
                }
              }}
            >
              {accessBusy ? "Checking…" : "Apply"}
            </Button>
          </div>
          {accessError && <p className="text-xs text-red-300">{accessError}</p>}
        </div>

        {/* About */}
        {event.description && (
          <div className="space-y-1.5">
            <p className="text-[12px] font-semibold text-white/40 uppercase tracking-[0.08em]">About</p>
            <p className="text-[14px] text-white/70 leading-6">{event.description}</p>
          </div>
        )}


        {/* Ticket tiers */}
        <div className="space-y-2.5">
          {event.tiers.map((tier) => {
            const remaining = Math.max(0, tier.quantity - tier.sold);
            const isSoldOut = remaining === 0;
            const qty = quantities[tier.id] || 0;
            return (
              <Card
                key={tier.id}
                className={`flex items-center justify-between gap-3 !rounded-[1.25rem] !bg-white/[0.035] !p-4 ${isSoldOut ? "opacity-50" : ""}`}
              >
                <div className="min-w-0">
                  <p className="font-extrabold text-[15px] text-[#F6F1E7] truncate">
                    {tier.name}
                  </p>
                  <p className="text-[13px] text-[#8C92A0] tabular-nums mt-0.5">
                    {tier.kind === "rsvp" || tier.price === 0
                      ? "Free RSVP · no fees"
                      : `$${tier.price.toFixed(2)}`}{" "}
                    · {isSoldOut ? "Sold Out" : `${remaining} left`}
                  </p>
                  {tier.description && (
                    <p className="mt-1 text-[12px] leading-snug text-[#AEB3BF] whitespace-pre-line">
                      {tier.description}
                    </p>
                  )}
                  {(tier.entitlements || []).length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 text-[12px] text-[#AEB3BF]">
                      {tier.entitlements.map((perk, i) => (
                        <li key={`${perk.code}-${i}`}>
                          <span className="text-[#F5A524]">+</span> {perk.name}
                          {perk.description ? ` · ${perk.description}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {!isSoldOut && (
                  <div className="flex items-center gap-1 bg-[#080808] rounded-xl p-1 border border-white/10 shrink-0">
                    <button
                      type="button"
                      aria-label={`Decrease ${tier.name}`}
                      onClick={() => updateQty(tier.id, -1, remaining)}
                      className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#8C92A0] hover:text-[#F0F1F5] font-bold text-lg"
                    >
                      -
                    </button>
                    <span className="w-6 text-center font-bold text-sm tabular-nums">{qty}</span>
                    <button
                      type="button"
                      aria-label={`Increase ${tier.name}`}
                      disabled={qty >= Math.min(8, remaining)}
                      onClick={() => updateQty(tier.id, 1, remaining)}
                      className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#8C92A0] hover:text-[#F0F1F5] font-bold text-lg disabled:opacity-30"
                    >
                      +
                    </button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>

        {/* VIP Table */}
        {event.tableDeposit && event.tableDeposit > 0 && (
          <section className="space-y-2.5">
            <Card className="space-y-3 border-[#F5A524]/30">
              <div className="flex justify-between items-start gap-3">
                <div>
                  <p className="font-bold text-[15px]">VIP Table Deposit</p>
                  <p className="text-sm font-bold text-[#F5A524] tabular-nums">${event.tableDeposit}</p>
                </div>
                <span className="text-[12px] font-semibold text-[#34D399]">Available</span>
              </div>
              {event.tableNotes && (
                <p className="text-[13px] text-[#8C92A0] leading-relaxed">{event.tableNotes}</p>
              )}
              {showVipForm && !tableInquirySent ? (
                <div className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                  <input value={vipForm.name} onChange={(e) => setVipForm({ ...vipForm, name: e.target.value })} placeholder="Full Name" className="co-input py-2.5 text-sm" />
                  <div className="grid grid-cols-2 gap-2">
                    <input value={vipForm.phone} onChange={(e) => setVipForm({ ...vipForm, phone: e.target.value })} placeholder="Mobile Number" className="co-input py-2.5 text-sm" />
                    <input type="number" min={1} value={vipForm.guests} onChange={(e) => setVipForm({ ...vipForm, guests: Math.max(1, Number(e.target.value)) })} placeholder="Party Size" className="co-input py-2.5 text-sm tabular-nums" />
                  </div>
                  <input value={vipForm.notes} onChange={(e) => setVipForm({ ...vipForm, notes: e.target.value })} placeholder="Bottle / seating preferences (optional)" className="co-input py-2.5 text-sm" />
                  <div className="flex gap-2">
                    <Button variant="secondary" className="flex-1" onClick={() => setShowVipForm(false)}>Cancel</Button>
                    <Button
                      variant="gold"
                      className="flex-1"
                      disabled={vipSubmitting || !vipForm.name.trim() || vipForm.phone.replace(/\D/g, "").length < 7}
                      onClick={async () => {
                        setVipSubmitting(true);
                        try {
                          await onRequestVipTable({ eventId: event.id, name: vipForm.name.trim(), phone: vipForm.phone.trim(), email: vipForm.email.trim() || undefined, guests: vipForm.guests, notes: vipForm.notes.trim() || undefined });
                          setTableInquirySent(true);
                          setShowVipForm(false);
                          showToast("VIP request saved. Host will text you shortly.");
                        } finally {
                          setVipSubmitting(false);
                        }
                      }}
                    >
                      {vipSubmitting ? "Sending..." : "Submit Inquiry"}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button variant={tableInquirySent ? "secondary" : "gold"} disabled={tableInquirySent} className="w-full" onClick={() => setShowVipForm(true)}>
                  {tableInquirySent ? "VIP Inquiry Saved" : "Request VIP Table"}
                </Button>
              )}
            </Card>
          </section>
        )}

        <EventLocation event={event} details={details} />

        {details?.contactEmail && (
          <a
            href={`mailto:${details.contactEmail}?subject=${encodeURIComponent(event.name)}`}
            className="co-link-row"
          >
            <Mail size={14} className="shrink-0" />
            <span className="truncate">
              Questions? Contact {details.organizerName || "the organizer"}
            </span>
          </a>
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

/** Map of the venue; tapping it opens Google Maps directions in a new tab. */
function EventLocation({ event, details }: { event: Event; details: PublicEventDetails | null }) {
  const query = mapQuery(event, details);
  if (!query) return null;
  const encoded = encodeURIComponent(query);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encoded}`;
  const venue = details?.venue || event.venue;
  const line = details?.address
    ? [details.address, details.city || event.city, details.region].filter(Boolean).join(", ")
    : details?.city || event.city;
  return (
    <section className="space-y-2.5" aria-label="Location">
      <p className="text-[12px] font-semibold text-white/40 uppercase tracking-[0.08em]">Location</p>
      <a
        href={directionsUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="group block overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111] transition-colors hover:border-white/[0.16] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A524]/60"
        aria-label={`Open directions to ${venue || query} in Google Maps`}
      >
        <div className="relative h-44 w-full overflow-hidden bg-[#1A1A1A] md:h-56">
          <iframe
            title={`Map of ${venue || query}`}
            src={`https://maps.google.com/maps?q=${encoded}&z=15&output=embed`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            tabIndex={-1}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full border-0 grayscale-[35%] contrast-[1.05]"
          />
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
      </a>
    </section>
  );
}

function CheckoutView({
  event,
  tier,
  quantity,
  onConfirm,
  onBack,
  userProfile,
  setUserProfile,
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
  ) => Promise<void>;
  onBack: () => void;
  userProfile: { name: string; email: string; phone: string } | null;
  setUserProfile: (p: { name: string; email: string; phone: string } | null) => void;
}) {
  const [agreed, setAgreed] = useState(true);
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [marketingSms, setMarketingSms] = useState(false);
  const [demoPaymentResult, setDemoPaymentResult] = useState<"success" | "cancelled" | "failed">(
    "success",
  );
  const [promoCode, setPromoCode] = useState("");
  const [accessCode, setAccessCode] = useState("");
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
  const productionCheckout = hasSupabaseConfig;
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
  const serviceFee = isRSVP || !feeConfig ? 0 : serviceFeeFor(feeConfig, subtotal - discount, quantity);
  const total = Math.max(0, subtotal - discount + serviceFee);
  const paidSalesUnavailable = productionCheckout && !isRSVP && feeConfig !== null && !feeConfig.paidCheckout;
  const feeLoading = !isRSVP && feeConfig === null;

  const applyPromo = () => {
    const clean = promoCode.trim().toUpperCase();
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
      );
      hapticFeedback("success");
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to complete checkout.");
      hapticFeedback("error");
    } finally {
      setIsSubmitting(false);
    }
  };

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
            {!isRSVP && productionCheckout && !paidSalesUnavailable && !feeLoading && !isSubmitting && (
              <Lock size={15} aria-hidden="true" />
            )}
            {payLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* What you're buying */}
        <div className="flex items-center gap-3.5">
          <div className="size-14 shrink-0 overflow-hidden rounded-xl bg-[#1A1A1A]">
            <EventImage src={resolveEventImage(event.image)} alt="" className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-white">{event.name}</p>
            <p className="truncate text-[12.5px] text-white/50">{formatEventWhen(event)}</p>
            {event.venue && <p className="truncate text-[12.5px] text-white/40">{event.venue}</p>}
          </div>
        </div>

        {submitError && (
          <div role="alert" className="rounded-xl border border-red-500/25 bg-red-500/[0.08] px-3.5 py-3 text-[13px] text-red-300">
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
                    <p className="mt-1 text-[12.5px] text-white/45">Optional. Keeps your passes in one place.</p>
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
                  disabled={accountBusy || !customerInfo.email.includes("@") || accountPassword.length < 8}
                  onClick={() => void authenticateFan()}
                >
                  {accountBusy ? "Please wait…" : accountMode === "signin" ? "Sign in" : "Create account"}
                </Button>
              </section>
            )}

            <section className="space-y-3" aria-label="Your details">
              <div>
                <h3 className="co-section-label">Your details</h3>
                <p className="mt-1 text-[12.5px] text-white/45">Your passes are sent to this phone and email.</p>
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
                        <p className="text-[13.5px] font-medium text-white">Card payments aren't open for this event yet</p>
                        <p className="mt-0.5 text-[12.5px] text-white/45">The organizer is still setting up payments. Check back soon.</p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-[13.5px] font-medium text-white">Secure checkout with Stripe</p>
                        <p className="mt-0.5 text-[12.5px] text-white/45">
                          Card, Apple Pay or Google Pay on the next step. Your tickets are held while you pay.
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5 space-y-3">
                    <div className="flex items-start gap-3">
                      <CreditCard size={16} className="mt-0.5 shrink-0 text-white/45" aria-hidden="true" />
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
                        onChange={(e) => setDemoPaymentResult(e.target.value as typeof demoPaymentResult)}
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
              <label className="co-check">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>I accept the event policies. Order and pass messages are always sent.</span>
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
                      <Button variant="secondary" size="sm" onClick={applyPromo}>
                        Apply
                      </Button>
                    </div>
                    {promoStatus && (
                      <p className={`text-[12px] ${promoStatus.type === "error" ? "text-red-400" : "text-emerald-400"}`}>
                        {promoStatus.text}
                      </p>
                    )}
                  </div>
                ) : (
                  <button type="button" className="co-text-button" onClick={() => setPromoOpen(true)}>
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
                <p className="font-bold tabular-nums">
                  {formatEventWhen(event)}
                </p>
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
