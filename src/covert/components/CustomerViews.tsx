// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Calendar,
  CheckCircle2,
  CreditCard,
  Filter,
  MapPin,
  Search,
  Share2,
  Smartphone,
  Ticket,
  User
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Event, TicketRecord, TicketTier } from '../types';
import { resolveEventImage } from '../eventAssets';
import { Button, Card, EventImage, MobileHeader, MobileScreen, hapticFeedback } from './MobileShell';

export function CustomerLayout({
  events,
  tickets,
  initialEventId,
  onPurchaseComplete,
  onRequestVipTable,
  userProfile,
  setUserProfile,
  showToast,
  onSwitchToPromoter
}: {
  events: Event[];
  tickets: TicketRecord[];
  initialEventId?: string | null;
  onPurchaseComplete: (payload: {
    event: Event;
    tier: TicketTier;
    quantity: number;
    promoCode?: string;
    customerInfo: { name: string; email: string; phone: string };
    marketingConsent?: { email: boolean; sms: boolean };
    demoPaymentResult?: 'success' | 'cancelled' | 'failed';
  }) => Promise<TicketRecord>;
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
}) {
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(() =>
    initialEventId ? events.find((e) => e.id === initialEventId) || null : null
  );
  const [selectedTier, setSelectedTier] = useState<TicketTier | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [isCheckout, setIsCheckout] = useState(false);
  const [confirmedTicket, setConfirmedTicket] = useState<TicketRecord | null>(null);

  const [searchQuery, setSearchQuery] = useState('');

  const [passLookup, setPassLookupState] = useState('');

  useEffect(() => { setPassLookupState(localStorage.getItem('covert-pass-lookup') || ''); }, []);

  const setPassLookup = (v: string) => { setPassLookupState(v); localStorage.setItem('covert-pass-lookup', v); };

  const lookupKey = passLookup.trim().toLowerCase();

  const lookupDigits = lookupKey.replace(/\D/g, '');

  const myTickets = !lookupKey ? tickets : tickets.filter((t) =>

    (t.customerEmail || '').toLowerCase() === lookupKey ||

    (lookupDigits.length >= 7 && (t.customerPhone || '').replace(/\D/g, '').endsWith(lookupDigits.slice(-10))));
  const [showSearch, setShowSearch] = useState(false);
  const [filter, setFilter] = useState<'upcoming' | 'past' | 'tickets'>('upcoming');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    if (initialEventId) {
      const found = events.find((e) => e.id === initialEventId);
      if (found) setSelectedEvent(found);
    }
  }, [initialEventId, events]);

  const activeSelectedEvent = selectedEvent
    ? events.find((e) => e.id === selectedEvent.id) || selectedEvent
    : null;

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
        onConfirm={async (promoCode, customerInfo, marketingConsent, demoPaymentResult) => {
          const newTicket = await onPurchaseComplete({
            event: activeSelectedEvent,
            tier: selectedTier,
            quantity,
            promoCode,
            customerInfo,
            marketingConsent,
            demoPaymentResult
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
              customerInfo: userProfile
            });
            setConfirmedTicket(newTicket);
            showToast('RSVP confirmed!');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Unable to confirm RSVP.');
          }
        }}
      />
    );
  }

  const categories = ['All', '4th Rope Wrestling', 'Westside Gunn', 'Afterparty'];

  const filteredEvents = events.filter((e) => {
    if (e.status === 'Draft' || e.isTemplate) return false;
    const matchesSearch =
      e.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.venue.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.city.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === 'All' || e.category === categoryFilter;
    const isPast = e.status === 'Ended';
    if (filter === 'upcoming') return matchesSearch && matchesCategory && !isPast;
    if (filter === 'past') return matchesSearch && matchesCategory && isPast;
    return matchesSearch && matchesCategory;
  });

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Covert Tickets"
          subtitle="Official event access"
          rightAction={
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Search events"
                onClick={() => setShowSearch(!showSearch)}
                className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                  showSearch ? 'bg-[#232734] text-[#F0F1F5]' : 'text-[#8C92A0] hover:text-[#F0F1F5]'
                }`}
              >
                <Search size={19} />
              </button>
              <button
                type="button"
                aria-label="Filter events"
                onClick={() => setShowFilters(true)}
                className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors ${
                  categoryFilter !== 'All'
                    ? 'bg-[#F5A524] text-[#0B0C10]'
                    : 'text-[#8C92A0] hover:text-[#F0F1F5]'
                }`}
              >
                <Filter size={19} />
              </button>
            </div>
          }
        />
      }
      bottomBar={
        onSwitchToPromoter ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-[#8C92A0]">Previewing Fan Ticket Storefront</span>
            <button
              type="button"
              onClick={onSwitchToPromoter}
              className="px-4 min-h-[40px] rounded-lg bg-[#1B1E27] border border-white/[0.09] text-[12px] font-semibold text-[#F0F1F5] whitespace-nowrap"
            >
              Promoter HQ
            </button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <AnimatePresence>
          {showSearch && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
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

        {/* Segmented Control + Tablet/Desktop Inline Search */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#13151B] border border-white/[0.07] rounded-xl md:w-[380px] shrink-0">
            {[
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'past', label: 'Past' },
              { id: 'tickets', label: `My Passes (${tickets.length})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticFeedback('light');
                  setFilter(tab.id as 'upcoming' | 'past' | 'tickets');
                }}
                className={`min-h-[40px] px-2 rounded-lg text-[12px] font-semibold transition-all whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-[#232734] text-[#F0F1F5] border border-white/[0.1]'
                    : 'text-[#8C92A0] hover:text-[#F0F1F5]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="hidden md:block relative flex-1 max-w-[340px]">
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

        {filter === 'tickets' ? (
          <div className="space-y-3.5">
            <div className="flex gap-2">
              <input
                value={passLookup}
                onChange={(e) => setPassLookup(e.target.value)}
                placeholder="Enter your email or phone to find your passes"
                aria-label="Look up my passes"
                className="co-input py-2.5 text-[13px] flex-1"
              />
              {passLookup && (
                <Button variant="ghost" onClick={() => setPassLookup('')}>Clear</Button>
              )}
            </div>
            {lookupKey && myTickets.length === 0 && tickets.length > 0 && (
              <p className="text-[13px] text-[#8C92A0]">No passes found for that email or phone.</p>
            )}
            {tickets.length === 0 ? (
              <Card className="py-12 text-center space-y-3">
                <Ticket size={36} className="mx-auto text-zinc-600" />
                <p className="text-sm text-zinc-400">No active passes yet. Grab tickets to an upcoming show.</p>
                <Button variant="primary" onClick={() => setFilter('upcoming')} className="mx-auto">
                  Browse Shows
                </Button>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {myTickets.map((tk) => {
                  const evt = events.find((e) => e.id === tk.eventId) || events[0];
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
                        <p className="font-bold text-[15px] text-[#F0F1F5] truncate">{tk.eventName}</p>
                        <p className="text-[12px] text-[#8C92A0] truncate mt-0.5">
                          {tk.tierName} · {tk.quantity} {tk.quantity === 1 ? 'Pass' : 'Passes'}
                        </p>
                        <p className="text-[12px] font-mono text-[#F5A524] mt-1 tabular-nums">
                          {tk.code} · {tk.checkedIn ? 'Checked In' : 'Valid for Entry'}
                        </p>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
              {filteredEvents.map((event) => {
                const lowestPrice = Math.min(...event.tiers.map((t) => t.price));
                const soldOut = event.tiers.every((t) => t.sold >= t.quantity);
                return (
                  <Card
                    key={event.id}
                    onClick={() => {
                      hapticFeedback('light');
                      setSelectedEvent(event);
                    }}
                    className="p-0 overflow-hidden hover:border-white/20 transition-colors flex flex-col"
                  >
                    <div className="relative h-44 md:h-48">
                      <EventImage
                        src={resolveEventImage(event.image)}
                        alt={event.name}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#13151B] via-black/30 to-transparent" />
                      <div className="absolute bottom-3 left-4 right-4">
                        <p className="text-[11px] font-medium text-[#F5A524]">
                          {event.category} · {event.date}
                        </p>
                        <h3 className="font-display-title text-2xl font-extrabold text-[#F0F1F5] tracking-tight leading-tight">
                          {event.name}
                        </h3>
                      </div>
                    </div>
                    <div className="px-4 py-3 flex items-center justify-between gap-3 border-t border-white/[0.06] mt-auto">
                      <p className="text-[13px] text-[#8C92A0] truncate">
                        {event.venue} · {event.city}
                      </p>
                      <span className="text-[13px] font-bold text-[#F0F1F5] tabular-nums whitespace-nowrap">
                        {soldOut ? 'Sold Out' : event.isRSVPOnly ? 'Free RSVP' : `From $${lowestPrice}`}
                      </span>
                    </div>
                  </Card>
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
                    setSearchQuery('');
                    setCategoryFilter('All');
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

      <AnimatePresence>
        {showFilters && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowFilters(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40"
            />
            <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center pointer-events-none md:p-4">
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                className="pointer-events-auto w-full max-w-[440px] bg-[#13151B] border-t md:border border-white/10 rounded-t-3xl md:rounded-2xl p-6 space-y-5 shadow-2xl"
              >
                <div className="w-10 h-1 bg-[#2B3040] rounded-full mx-auto md:hidden" />
                <h3 className="text-lg font-bold">Filter by Brand / Roster</h3>
                <div className="grid grid-cols-2 gap-2.5">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`min-h-[44px] px-3 rounded-xl text-[13px] font-semibold border transition-colors ${
                        categoryFilter === cat
                          ? 'bg-[#232734] text-[#F0F1F5] border-[#F5A524]/40'
                          : 'bg-[#0B0C10] text-[#8C92A0] border-white/[0.08]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <Button variant="primary" className="w-full" onClick={() => setShowFilters(false)}>
                  Apply Filter
                </Button>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </MobileScreen>
  );
}

function EventDetailView({
  event,
  onBack,
  onSelectTier,
  onRequestVipTable,
  userProfile,
  onQuickRSVP,
  showToast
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
  userProfile: { name: string; email: string; phone: string } | null;
  onQuickRSVP: () => void;
  showToast: (m: string) => void;
}) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [showVipForm, setShowVipForm] = useState(false);
  const [tableInquirySent, setTableInquirySent] = useState(false);
  const [vipForm, setVipForm] = useState({
    name: userProfile?.name || '',
    phone: userProfile?.phone || '',
    email: userProfile?.email || '',
    guests: 6,
    notes: ''
  });
  const [vipSubmitting, setVipSubmitting] = useState(false);

  const isRSVPOnly = !!event.isRSVPOnly;
  const hasUserInfo = !!(userProfile && userProfile.name && (userProfile.email || userProfile.phone));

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
      header={
        <MobileHeader
          title={event.name}
          subtitle={`${event.venue} · ${event.date}`}
          onBack={onBack}
          rightAction={
            <button
              type="button"
              aria-label="Share event link"
              onClick={() => {
                const url = `${window.location.origin}/?event=${event.id}`;
                navigator.clipboard?.writeText(url);
                showToast('Event ticket link copied!');
              }}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#F0F1F5]"
            >
              <Share2 size={18} />
            </button>
          }
        />
      }
      bottomBar={
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block text-[13px] text-[#8C92A0] truncate">
            {totalSelected > 0 && selectedTier
              ? `${totalSelected} × ${selectedTier.name} selected`
              : `${event.venue} · ${event.date}`}
          </div>
          <Button
            disabled={!isRSVPOnly && totalSelected === 0}
            onClick={handleAction}
            variant="primary"
            className="w-full md:w-auto md:min-w-[260px]"
          >
            {isRSVPOnly
              ? hasUserInfo
                ? 'Confirm RSVP'
                : 'Continue to RSVP'
              : totalSelected > 0 && selectedTier
              ? `Checkout · $${(selectedTier.price * totalSelected).toLocaleString()}`
              : 'Select Ticket Quantity'}
          </Button>
        </div>
      }
    >
      <div className="relative h-56 md:h-72 lg:h-80 md:mx-6 md:mt-6 lg:mx-8 md:rounded-2xl md:overflow-hidden md:border md:border-white/[0.08]">
        <EventImage
          src={resolveEventImage(event.image)}
          alt={event.name}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-black/30 to-transparent" />
        <div className="absolute bottom-4 left-4 right-4 md:bottom-6 md:left-6 md:right-6">
          <p className="text-[12px] font-semibold text-[#F5A524]">
            {event.category} · {event.status}
          </p>
          <h2 className="font-display-title text-3xl md:text-4xl font-extrabold text-[#F0F1F5] leading-tight mt-0.5">
            {event.name}
          </h2>
        </div>
      </div>

      <div className="px-4 py-5 md:px-6 md:py-7 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] md:text-[14px] text-[#C8CDD8]">
            <span className="flex items-center gap-1.5">
              <Calendar size={15} className="text-[#F5A524]" />
              {event.date} · {event.time}
            </span>
            <span className="flex items-center gap-1.5">
              <MapPin size={15} className="text-[#F5A524]" />
              {event.venue}, {event.city}
            </span>
          </div>

          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-[#8C92A0]">Event Details</h3>
            <p className="text-[14px] text-[#C8CDD8] leading-relaxed">
              {event.description || 'Official Covert Operations live event.'}
            </p>
          </section>

          {event.tableDeposit && event.tableDeposit > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-[13px] font-semibold text-[#8C92A0]">VIP Tables & Suites</h3>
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
                    <input
                      value={vipForm.name}
                      onChange={(e) => setVipForm({ ...vipForm, name: e.target.value })}
                      placeholder="Full Name"
                      className="co-input py-2.5 text-sm"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={vipForm.phone}
                        onChange={(e) => setVipForm({ ...vipForm, phone: e.target.value })}
                        placeholder="Mobile Number"
                        className="co-input py-2.5 text-sm"
                      />
                      <input
                        type="number"
                        min={1}
                        value={vipForm.guests}
                        onChange={(e) => setVipForm({ ...vipForm, guests: Math.max(1, Number(e.target.value)) })}
                        placeholder="Party Size"
                        className="co-input py-2.5 text-sm tabular-nums"
                      />
                    </div>
                    <input
                      value={vipForm.notes}
                      onChange={(e) => setVipForm({ ...vipForm, notes: e.target.value })}
                      placeholder="Bottle / seating preferences (optional)"
                      className="co-input py-2.5 text-sm"
                    />
                    <div className="flex gap-2">
                      <Button variant="secondary" className="flex-1" onClick={() => setShowVipForm(false)}>
                        Cancel
                      </Button>
                      <Button
                        variant="gold"
                        className="flex-1"
                        disabled={vipSubmitting || !vipForm.name.trim() || vipForm.phone.replace(/\D/g, '').length < 7}
                        onClick={async () => {
                          setVipSubmitting(true);
                          try {
                            await onRequestVipTable({
                              eventId: event.id,
                              name: vipForm.name.trim(),
                              phone: vipForm.phone.trim(),
                              email: vipForm.email.trim() || undefined,
                              guests: vipForm.guests,
                              notes: vipForm.notes.trim() || undefined
                            });
                            setTableInquirySent(true);
                            setShowVipForm(false);
                            showToast('VIP request saved. Host will text you shortly.');
                          } finally {
                            setVipSubmitting(false);
                          }
                        }}
                      >
                        {vipSubmitting ? 'Sending...' : 'Submit Inquiry'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button
                    variant={tableInquirySent ? 'secondary' : 'gold'}
                    disabled={tableInquirySent}
                    className="w-full"
                    onClick={() => setShowVipForm(true)}
                  >
                    {tableInquirySent ? 'VIP Inquiry Saved' : 'Request VIP Table'}
                  </Button>
                )}
              </Card>
            </section>
          )}
        </div>

        <section className="lg:col-span-5 space-y-3 lg:sticky lg:top-6">
          <h3 className="text-[13px] font-semibold text-[#8C92A0]">Select Tickets</h3>
          <div className="space-y-2.5">
            {event.tiers.map((tier) => {
              const remaining = Math.max(0, tier.quantity - tier.sold);
              const isSoldOut = remaining === 0;
              const qty = quantities[tier.id] || 0;
              return (
                <Card
                  key={tier.id}
                  className={`flex items-center justify-between gap-3 ${isSoldOut ? 'opacity-50' : ''}`}
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[15px] text-[#F0F1F5] truncate">{tier.name}</p>
                    <p className="text-[13px] text-[#8C92A0] tabular-nums mt-0.5">
                      ${tier.price} · {isSoldOut ? 'Sold Out' : `${remaining} left`}
                    </p>
                  </div>
                  {!isSoldOut && (
                    <div className="flex items-center gap-2 bg-[#0B0C10] rounded-xl p-1 border border-white/10 shrink-0">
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
        </section>
      </div>
    </MobileScreen>
  );
}

function CheckoutView({
  event,
  tier,
  quantity,
  onConfirm,
  onBack,
  userProfile,
  setUserProfile
}: {
  event: Event;
  tier: TicketTier;
  quantity: number;
  onConfirm: (
    promoCode: string | undefined,
    customerInfo: { name: string; email: string; phone: string },
    marketingConsent: { email: boolean; sms: boolean },
    demoPaymentResult: 'success' | 'cancelled' | 'failed'
  ) => Promise<void>;
  onBack: () => void;
  userProfile: { name: string; email: string; phone: string } | null;
  setUserProfile: (p: { name: string; email: string; phone: string } | null) => void;
}) {
  const [agreed, setAgreed] = useState(true);
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [marketingSms, setMarketingSms] = useState(false);
  const [demoPaymentResult, setDemoPaymentResult] = useState<'success' | 'cancelled' | 'failed'>('success');
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | undefined>(undefined);
  const [discount, setDiscount] = useState(0);
  const [promoStatus, setPromoStatus] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [customerInfo, setCustomerInfo] = useState({
    name: userProfile?.name || '',
    email: userProfile?.email || '',
    phone: userProfile?.phone || ''
  });

  const subtotal = tier.price * quantity;
  const serviceFee = event.isRSVPOnly ? 0 : Math.round(subtotal * 0.08 * 100) / 100;
  const total = Math.max(0, subtotal - discount + serviceFee);
  const isRSVP = event.isRSVPOnly || tier.price === 0;

  const applyPromo = () => {
    const clean = promoCode.trim().toUpperCase();
    const matched = event.promoCodes?.find((p) => p.code.toUpperCase() === clean);
    if (!matched) {
      setDiscount(0);
      setAppliedPromoCode(undefined);
      setPromoStatus({ type: 'error', text: 'Code not valid for this event.' });
      return;
    }
    if (matched.maxUsage && matched.usageCount >= matched.maxUsage) {
      setDiscount(0);
      setAppliedPromoCode(undefined);
      setPromoStatus({ type: 'error', text: 'Promo code redemption limit reached.' });
      return;
    }
    const amt =
      matched.discountType === 'percent' ? subtotal * (matched.value / 100) : matched.value;
    setDiscount(Math.min(subtotal, amt));
    setAppliedPromoCode(matched.code);
    setPromoStatus({
      type: 'ok',
      text: `${matched.code} applied (-$${Math.min(subtotal, amt).toFixed(2)})`
    });
    hapticFeedback('success');
  };

  const canConfirm =
    !isSubmitting &&
    agreed &&
    customerInfo.name.trim().length > 1 &&
    customerInfo.phone.replace(/\D/g, '').length >= 7 &&
    customerInfo.email.includes('@');

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setUserProfile(customerInfo);
    try {
      await onConfirm(appliedPromoCode, customerInfo, { email: marketingEmail, sms: marketingSms }, demoPaymentResult);
      hapticFeedback('success');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to complete checkout.');
      hapticFeedback('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <MobileScreen
      contentWidth="narrow"
      header={<MobileHeader title="Checkout" subtitle={event.name} onBack={onBack} />}
      bottomBar={
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block text-[13px] text-[#C8CDD8]">
            {tier.name} × {quantity} · <span className="font-bold text-[#F0F1F5] tabular-nums">${total.toFixed(2)}</span>
          </div>
          <Button disabled={!canConfirm} variant="gold" className="w-full md:w-auto md:min-w-[260px]" onClick={handleConfirm}>
            {isSubmitting
              ? 'Processing...'
              : isRSVP
              ? 'Confirm RSVP'
              : `Complete demo checkout · $${total.toFixed(2)}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {submitError && (
          <div className="p-3.5 rounded-xl bg-red-500/15 border border-red-500/30 text-[13px] text-red-300">
            {submitError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5">
            {!isRSVP && (
              <section className="rounded-2xl border border-[#F5A524]/25 bg-[#F5A524]/[0.06] p-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#F5A524]/12 text-[#F5A524] flex items-center justify-center shrink-0">
                    <CreditCard size={19} />
                  </div>
                  <div>
                    <h3 className="text-[14px] font-bold text-[#F2F3F6]">Demo payment provider</h3>
                    <p className="text-[12px] leading-relaxed text-[#A0A5B1] mt-1">
                      No card or wallet details are collected. This checkout only simulates an approved payment response for product testing.
                    </p>
                    <label className="block mt-3">
                      <span className="block text-[11px] font-bold uppercase tracking-wide text-[#8D93A0] mb-1.5">Test response</span>
                      <select
                        value={demoPaymentResult}
                        onChange={(event) => setDemoPaymentResult(event.target.value as typeof demoPaymentResult)}
                        className="co-input min-h-10 py-2"
                      >
                        <option value="success">Approved</option>
                        <option value="cancelled">Customer cancels</option>
                        <option value="failed">Payment fails</option>
                      </select>
                    </label>
                  </div>
                </div>
              </section>
            )}

            <section className="space-y-2.5">
              <h3 className="text-[13px] font-semibold text-[#8C92A0]">
                Attendee Info (For SMS Pass Delivery)
              </h3>
              <div className="space-y-2.5">
                <input
                  value={customerInfo.name}
                  onChange={(e) => setCustomerInfo({ ...customerInfo, name: e.target.value })}
                  placeholder="Full Name"
                  autoComplete="name"
                  className="co-input"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    value={customerInfo.phone}
                    onChange={(e) => setCustomerInfo({ ...customerInfo, phone: e.target.value })}
                    type="tel"
                    placeholder="Mobile Number (SMS Ticket Delivery)"
                    autoComplete="tel"
                    className="co-input"
                  />
                  <input
                    value={customerInfo.email}
                    onChange={(e) => setCustomerInfo({ ...customerInfo, email: e.target.value })}
                    type="email"
                    placeholder="Email Address"
                    autoComplete="email"
                    className="co-input"
                  />
                </div>
              </div>
            </section>

            <button
              type="button"
              onClick={() => setAgreed(!agreed)}
              className="flex items-center gap-3 text-left min-h-[44px]"
            >
              <span
                className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                  agreed ? 'bg-[#ECEEF2] border-[#ECEEF2] text-[#0B0C10]' : 'border-[#676C7A]'
                }`}
              >
                {agreed && <CheckCircle2 size={14} />}
              </span>
              <span className="text-[12px] text-[#8C92A0]">
                I accept the event policies and understand that transactional ticket messages are required for pass delivery.
              </span>
            </button>

            <div className="rounded-xl border border-white/[0.07] bg-[#101217] p-3.5 space-y-3">
              <div>
                <p className="text-[13px] font-bold">Optional event marketing</p>
                <p className="text-[11px] text-[#7E8492] mt-0.5">These permissions are separate from order and pass notifications.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ConsentToggle label="Email updates" checked={marketingEmail} onChange={setMarketingEmail} />
                <ConsentToggle label="SMS updates" checked={marketingSms} onChange={setMarketingSms} />
              </div>
            </div>
          </div>

          <Card className="lg:col-span-5 space-y-3 lg:sticky lg:top-6">
            <div className="flex justify-between items-start gap-3">
              <div>
                <p className="font-bold text-[15px]">{tier.name}</p>
                <p className="text-[12px] text-[#8C92A0]">
                  {quantity} {quantity === 1 ? 'Ticket' : 'Tickets'} · {event.venue}
                </p>
              </div>
              <p className="font-bold text-[15px] tabular-nums">${subtotal.toFixed(2)}</p>
            </div>

            {!isRSVP && (
              <div className="pt-3 border-t border-white/[0.07] space-y-2">
                <div className="flex gap-2">
                  <input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="Promo code (e.g. 4THROPE10)"
                    className="co-input py-2.5 text-sm flex-1"
                  />
                  <Button variant="secondary" onClick={applyPromo} className="min-h-[44px] px-4 text-xs">
                    Apply
                  </Button>
                </div>
                {promoStatus && (
                  <p
                    className={`text-[12px] ${
                      promoStatus.type === 'error' ? 'text-red-400' : 'text-emerald-400'
                    }`}
                  >
                    {promoStatus.text}
                  </p>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-white/[0.07] space-y-1.5 text-[13px]">
              {discount > 0 && (
                <div className="flex justify-between text-emerald-400 tabular-nums">
                  <span>Discount</span>
                  <span>-${discount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#8C92A0] tabular-nums">
                <span>Service Fee</span>
                <span>${serviceFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[16px] font-bold text-[#F0F1F5] pt-1 tabular-nums">
                <span>Total</span>
                <span>${total.toFixed(2)}</span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </MobileScreen>
  );
}

function ConsentToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`min-h-10 px-3 rounded-lg border text-[12px] font-semibold transition-colors ${
        checked
          ? 'bg-[#F5A524]/12 border-[#F5A524]/35 text-[#FFD181]'
          : 'bg-white/[0.02] border-white/[0.09] text-[#9A9FAB]'
      }`}
    >
      {checked ? '✓ ' : ''}{label}
    </button>
  );
}

function ConfirmationView({
  event,
  ticket,
  onBack,
  showToast
}: {
  event: Event;
  ticket: TicketRecord;
  onBack: () => void;
  showToast: (m: string) => void;
}) {
  const [addedToWallet, setAddedToWallet] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    const payload = ticket.qrPayload || ticket.code;
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      color: { dark: '#0B0C10', light: '#FFFFFF' }
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [ticket.code, ticket.qrPayload]);

  const downloadICS = () => {
    const dt = event.date.replace(/-/g, '');
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `SUMMARY:${event.name}`,
      `LOCATION:${event.venue}, ${event.city}`,
      `DTSTART:${dt}T200000Z`,
      `DTEND:${dt}T235900Z`,
      `DESCRIPTION:Ticket Code: ${ticket.code}`,
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\n');
    const blob = new Blob([ics], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${event.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Calendar invite downloaded!');
  };

  return (
    <MobileScreen
      contentWidth="narrow"
      header={<MobileHeader title="Your Pass" subtitle="Covert Tickets" onBack={onBack} />}
      bottomBar={
        <Button variant="primary" className="w-full md:w-auto md:min-w-[220px] md:ml-auto" onClick={onBack}>
          Back to Shows
        </Button>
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

          <div className="grid grid-cols-2 md:grid-cols-1 gap-2.5">
            <Button
              variant={addedToWallet ? 'gold' : 'secondary'}
              onClick={() => {
                setAddedToWallet(true);
                showToast('Pass saved to Apple Wallet!');
              }}
            >
              <Smartphone size={17} />
              {addedToWallet ? 'Saved to Wallet' : 'Add to Apple Wallet'}
            </Button>
            <Button variant="secondary" onClick={downloadICS}>
              <Calendar size={17} />
              Add to Calendar
            </Button>
            <Button
              variant="secondary"
              className="col-span-2 md:col-span-1"
              onClick={async () => {
                const url = `${window.location.origin}/events/${encodeURIComponent(event.id)}`;
                const text = `I'm going to ${event.name} at ${event.venue}. Get your tickets:`;
                try {
                  if (navigator.share) {
                    await navigator.share({ title: event.name, text, url });
                  } else {
                    await navigator.clipboard.writeText(`${text} ${url}`);
                    showToast('Event link copied. Send it to your friends!');
                  }
                } catch {
                  // Share sheet dismissed.
                }
              }}
            >
              <Share2 size={17} />
              Invite Friends
            </Button>
          </div>
        </div>

        <div className="md:col-span-7">
          <div className="bg-[#ECEEF2] text-[#0B0C10] rounded-3xl p-6 space-y-5 shadow-2xl max-w-[440px] mx-auto w-full">
            <div className="flex justify-between items-start gap-3">
              <div>
                <p className="text-[11px] font-bold text-zinc-500">COVERT OPERATIONS PASS</p>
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

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-200 text-[13px]">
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
                  {event.date} · {event.time}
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
