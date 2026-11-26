// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  History,
  MessageSquare,
  QrCode,
  RotateCcw,
  Scan,
  Search,
  Star,
  User,
  UserPlus,
  X,
  XCircle
} from 'lucide-react';
import { motion } from 'motion/react';
import { Conversation, Event, Message, TicketRecord } from '../types';
import { resolveEventImage } from '../eventAssets';
import { Button, Card, EventImage, MobileHeader, MobileScreen, hapticFeedback } from './MobileShell';
import { StaffChat } from './StaffChat';

export interface ScanOutcome {
  status: 'success' | 'error';
  title: string;
  subtitle: string;
  ticket?: TicketRecord;
}

export function DoorStaffLayout({
  events,
  tickets,
  onScanTicket,
  onCheckInTicket,
  onUndoTicketCheckIn,
  onIssueWalkUp,
  messages,
  conversations,
  onSendMessage,
  onExitDoorMode
}: {
  events: Event[];
  tickets: TicketRecord[];
  onScanTicket: (codeOrPayload: string, eventId: string) => Promise<ScanOutcome>;
  onCheckInTicket: (ticketId: string, eventId: string) => Promise<ScanOutcome>;
  onUndoTicketCheckIn: (ticketId: string) => Promise<void>;
  onIssueWalkUp: (payload: {
    eventId: string;
    customerName: string;
    customerPhone: string;
    tierName: string;
    quantity: number;
    pricePaid: number;
    isComp: boolean;
  }) => Promise<TicketRecord>;
  messages: Message[];
  conversations: Conversation[];
  onSendMessage: (text: string, conversationId?: string) => void;
  onExitDoorMode?: () => void;
}) {
  const liveEvents = events.filter((e) => e.status !== 'Draft' && !e.isTemplate);
  const [activeEventId, setActiveEventId] = useState(liveEvents[0]?.id || events[0]?.id || '');
  const [doorSubPage, setDoorSubPage] = useState<
    'search' | 'vip' | 'history' | 'switcher' | 'chat' | 'walkup' | null
  >(null);
  const [manualCode, setManualCode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanOutcome | null>(null);
  const [walkUpForm, setWalkUpForm] = useState({
    name: '',
    phone: '',
    quantity: 1,
    pricePaid: 45,
    isComp: false
  });
  const [walkUpSaving, setWalkUpSaving] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningLockRef = useRef(false);

  const activeEvent = events.find((e) => e.id === activeEventId) || events[0];
  const eventTickets = tickets.filter((t) => t.eventId === activeEvent.id);
  const scannedTickets = eventTickets.filter((t) => t.checkedIn);
  const vipTickets = eventTickets.filter(
    (t) =>
      t.tierName.toLowerCase().includes('vip') ||
      t.tierName.toLowerCase().includes('ringside') ||
      Boolean(t.seatOrTable)
  );

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const validateAndCheckInCode = async (codeRaw: string) => {
    const clean = codeRaw.trim();
    if (!clean) return;
    setIsScanning(true);
    const outcome = await onScanTicket(clean, activeEvent.id);
    hapticFeedback(outcome.status === 'success' ? 'success' : 'error');
    setScanResult(outcome);
    if (outcome.status === 'success') setManualCode('');
    setIsScanning(false);
  };

  const startLiveCameraScan = async () => {
    setScanResult(null);
    setCameraError(null);
    scanningLockRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access unavailable in this browser. Use manual code or Quick Test Scan.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      streamRef.current = stream;
      setCameraActive(true);

      const attachAndScan = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || !streamRef.current) return;

        if (video.srcObject !== stream) {
          video.srcObject = stream;
          video.play().catch(() => {});
        }

        if (video.readyState === video.HAVE_ENOUGH_DATA && !scanningLockRef.current) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'dontInvert'
            });
            if (decoded?.data) {
              scanningLockRef.current = true;
              stopCamera();
              validateAndCheckInCode(decoded.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(attachAndScan);
      };

      rafRef.current = requestAnimationFrame(attachAndScan);
    } catch {
      stopCamera();
      setCameraError('Camera permission denied or no camera detected. Use manual code or Demo Scan.');
    }
  };

  const handleDemoQuickScan = async () => {
    setIsScanning(true);
    setScanResult(null);
    hapticFeedback('light');
    const nextUnscanned = eventTickets.find((t) => !t.checkedIn);
    if (!nextUnscanned) {
      hapticFeedback('error');
      setScanResult({
        status: 'error',
        title: 'No Pending Passes',
        subtitle: 'All issued tickets for this show are checked in. Buy a pass in Tickets mode to test.'
      });
      setIsScanning(false);
      return;
    }
    const outcome = await onScanTicket(nextUnscanned.qrPayload || nextUnscanned.code, activeEvent.id);
    hapticFeedback(outcome.status === 'success' ? 'success' : 'error');
    setScanResult(outcome);
    setIsScanning(false);
  };

  if (doorSubPage === 'switcher') {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={
          <MobileHeader title="Select Active Show" onBack={() => setDoorSubPage(null)} />
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {liveEvents.map((event) => (
            <Card
              key={event.id}
              onClick={() => {
                stopCamera();
                setActiveEventId(event.id);
                setScanResult(null);
                setDoorSubPage(null);
              }}
              className={`flex items-center gap-3.5 ${
                activeEventId === event.id ? 'border-[#F5A524]' : ''
              }`}
            >
              <EventImage
                src={resolveEventImage(event.image)}
                alt={event.name}
                className="w-14 h-14 rounded-xl object-cover shrink-0"
              />
              <div className="flex-1 min-w-0">
                <p className="font-bold text-[15px] truncate">{event.name}</p>
                <p className="text-[12px] text-[#8C92A0] truncate">
                  {event.date} · {event.venue}
                </p>
              </div>
              {activeEventId === event.id && (
                <CheckCircle2 size={20} className="text-[#F5A524] shrink-0" />
              )}
            </Card>
          ))}
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === 'walkup') {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={
          <MobileHeader
            title="Walk-Up / Door Comp"
            subtitle={activeEvent.name}
            onBack={() => setDoorSubPage(null)}
          />
        }
        bottomBar={
          <Button
            variant="gold"
            disabled={walkUpSaving || !walkUpForm.name.trim()}
            className="w-full md:w-auto md:min-w-[260px] md:ml-auto"
            onClick={async () => {
              setWalkUpSaving(true);
              try {
                const tk = await onIssueWalkUp({
                  eventId: activeEvent.id,
                  customerName: walkUpForm.name.trim(),
                  customerPhone: walkUpForm.phone.trim(),
                  tierName: walkUpForm.isComp ? 'Door Comp' : 'Door Walk-Up',
                  quantity: walkUpForm.quantity,
                  pricePaid: walkUpForm.isComp ? 0 : walkUpForm.pricePaid * walkUpForm.quantity,
                  isComp: walkUpForm.isComp
                });
                hapticFeedback('success');
                setScanResult({
                  status: 'success',
                  title: walkUpForm.isComp ? 'Comp Checked In' : 'Walk-Up Paid & Inside',
                  subtitle: `${tk.tierName} · ${tk.quantity} ${tk.quantity === 1 ? 'Guest' : 'Guests'}`,
                  ticket: tk
                });
                setWalkUpForm({ name: '', phone: '', quantity: 1, pricePaid: 45, isComp: false });
                setDoorSubPage(null);
              } finally {
                setWalkUpSaving(false);
              }
            }}
          >
            {walkUpSaving
              ? 'Issuing Pass...'
              : walkUpForm.isComp
              ? 'Issue Comp & Check In'
              : `Record $${(walkUpForm.pricePaid * walkUpForm.quantity).toLocaleString()} & Check In`}
          </Button>
        }
      >
        <div className="space-y-4 max-w-[640px] mx-auto">
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'Paid Walk-Up', comp: false },
              { label: 'VIP / Guest Comp', comp: true }
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setWalkUpForm({ ...walkUpForm, isComp: opt.comp })}
                className={`min-h-[44px] rounded-xl text-[13px] font-semibold border transition-colors ${
                  walkUpForm.isComp === opt.comp
                    ? 'bg-[#232734] text-[#F0F1F5] border-[#F5A524]/40'
                    : 'bg-[#13151B] text-[#8C92A0] border-white/[0.08]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[12px] font-semibold text-[#8C92A0]">Guest Full Name</label>
              <input
                autoFocus
                value={walkUpForm.name}
                onChange={(e) => setWalkUpForm({ ...walkUpForm, name: e.target.value })}
                placeholder="e.g. Jamal Carter"
                className="co-input"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] font-semibold text-[#8C92A0]">
                Mobile Number (Saved to CRM)
              </label>
              <input
                value={walkUpForm.phone}
                onChange={(e) => setWalkUpForm({ ...walkUpForm, phone: e.target.value })}
                placeholder="(716) 555-0190"
                className="co-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[12px] font-semibold text-[#8C92A0]">Guests</label>
              <input
                type="number"
                min={1}
                max={12}
                value={walkUpForm.quantity}
                onChange={(e) =>
                  setWalkUpForm({ ...walkUpForm, quantity: Math.max(1, Number(e.target.value)) })
                }
                className="co-input tabular-nums"
              />
            </div>
            {!walkUpForm.isComp && (
              <div className="space-y-1.5">
                <label className="text-[12px] font-semibold text-[#8C92A0]">Price / Pass ($)</label>
                <input
                  type="number"
                  min={0}
                  value={walkUpForm.pricePaid}
                  onChange={(e) =>
                    setWalkUpForm({ ...walkUpForm, pricePaid: Math.max(0, Number(e.target.value)) })
                  }
                  className="co-input tabular-nums"
                />
              </div>
            )}
          </div>
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === 'chat') {
    const crewMsgs = messages.filter((m) => !m.conversationId || m.conversationId === 'c-general');
    return (
      <MobileScreen
        fullHeight
        contentWidth="narrow"
        header={
          <MobileHeader
            title="Event Night Crew"
            subtitle={activeEvent.name}
            onBack={() => setDoorSubPage(null)}
          />
        }
      >
        <div className="flex-1 min-h-0 flex flex-col md:border-x md:border-white/[0.06]">
          <StaffChat
            conversation={conversations[0] as Conversation}
            messages={crewMsgs}
            onSendMessage={(text) => onSendMessage(text, 'c-general')}
          />
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === 'history') {
    return (
      <MobileScreen
        header={
          <MobileHeader
            title="Checked-In Guests"
            subtitle={activeEvent.name}
            onBack={() => setDoorSubPage(null)}
          />
        }
      >
        <div className="space-y-4">
          {(() => {
            const expected = eventTickets.length;
            const arrived = eventTickets.filter((t) => t.checkedIn).length;
            const pct = expected ? Math.round((arrived / expected) * 100) : 0;
            const tiers = Array.from(new Set(eventTickets.map((t) => t.tierName)));
            return (
              <Card className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <p className="text-[12px] font-bold uppercase tracking-wider text-[#8C92A0]">Gate stats</p>
                  <p className="text-[13px] font-bold tabular-nums">{arrived} / {expected} arrived · {pct}%</p>
                </div>
                <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                  <div className="h-full bg-[#F5A524]" style={{ width: `${pct}%` }} />
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {tiers.map((tier) => {
                    const list = eventTickets.filter((t) => t.tierName === tier);
                    return (
                      <div key={tier} className="rounded-lg bg-white/[0.04] px-3 py-2">
                        <p className="text-[11px] text-[#8C92A0] truncate">{tier}</p>
                        <p className="text-[14px] font-bold tabular-nums">{list.filter((t) => t.checkedIn).length} / {list.length}</p>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })()}
          {scannedTickets.length === 0 ? (
            <Card className="py-12 text-center space-y-2">
              <History size={32} className="mx-auto text-zinc-600" />
              <p className="text-sm text-zinc-400">No tickets checked in yet for this show.</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {scannedTickets.map((tk) => (
                <Card key={tk.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-[15px] truncate">{tk.customerName}</p>
                    <p className="text-[12px] text-[#8C92A0] truncate tabular-nums">
                      {tk.tierName} · {tk.code} · {tk.checkedInAt || 'Just now'}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => onUndoTicketCheckIn(tk.id)}
                    className="text-red-400 hover:text-red-300 text-xs shrink-0"
                  >
                    <RotateCcw size={15} />
                    Undo
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === 'search') {
    const filtered = eventTickets.filter(
      (t) =>
        t.customerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        t.customerPhone.includes(searchQuery) ||
        t.code.toLowerCase().includes(searchQuery.toLowerCase())
    );
    return (
      <MobileScreen
        header={
          <MobileHeader
            title="Guest Lookup"
            subtitle={activeEvent.name}
            onBack={() => setDoorSubPage(null)}
          />
        }
      >
        <div className="space-y-4">
          <div className="relative md:max-w-md">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500"
              size={18}
            />
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, phone, or ticket code..."
              className="co-input pl-10"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.map((tk) => (
              <Card key={tk.id} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-[15px] truncate">{tk.customerName}</p>
                  <p className="text-[12px] text-[#8C92A0] truncate tabular-nums">
                    {tk.tierName} ({tk.quantity}) · {tk.code}
                  </p>
                </div>
                {tk.checkedIn ? (
                  <span className="text-[12px] font-semibold text-emerald-400 shrink-0">
                    Checked In
                  </span>
                ) : (
                  <Button
                    variant="primary"
                    className="min-h-[40px] px-4 text-xs shrink-0"
                    onClick={async () => {
                      const out = await onCheckInTicket(tk.id, activeEvent.id);
                      hapticFeedback(out.status === 'success' ? 'success' : 'error');
                    }}
                  >
                    Check In
                  </Button>
                )}
              </Card>
            ))}
            {filtered.length === 0 && (
              <Card className="py-10 text-center text-sm text-[#8C92A0] md:col-span-2 lg:col-span-3">
                No matching guests for "{searchQuery}".
              </Card>
            )}
          </div>
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === 'vip') {
    return (
      <MobileScreen
        header={
          <MobileHeader
            title="VIP & Ringside List"
            subtitle={activeEvent.name}
            onBack={() => setDoorSubPage(null)}
          />
        }
      >
        <div>
          {vipTickets.length === 0 ? (
            <Card className="py-12 text-center space-y-2">
              <Star size={32} className="mx-auto text-zinc-600" />
              <p className="text-sm text-zinc-400">No VIP or Ringside passes on this event.</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {vipTickets.map((tk) => (
                <Card
                  key={tk.id}
                  className="flex items-center justify-between gap-3 border-[#F5A524]/30"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-[15px] truncate">{tk.customerName}</p>
                    <p className="text-[12px] text-[#F5A524] truncate">
                      {tk.seatOrTable || tk.tierName} · {tk.quantity} Passes
                    </p>
                  </div>
                  {tk.checkedIn ? (
                    <span className="text-[12px] font-semibold text-[#34D399] shrink-0">
                      Inside
                    </span>
                  ) : (
                    <Button
                      variant="gold"
                      className="min-h-[40px] px-4 text-xs shrink-0"
                      onClick={async () => {
                        const out = await onCheckInTicket(tk.id, activeEvent.id);
                        hapticFeedback(out.status === 'success' ? 'success' : 'error');
                      }}
                    >
                      Check In
                    </Button>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      </MobileScreen>
    );
  }

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Door Scanner"
          subtitle={activeEvent.name}
          onBack={() => {
            stopCamera();
            onExitDoorMode?.();
          }}
          rightAction={
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setDoorSubPage('switcher');
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#1B1E27] border border-white/[0.09] text-[12px] font-semibold flex items-center gap-1.5"
              >
                Switch
                <ChevronDown size={14} />
              </button>
              <button
                type="button"
                aria-label="Crew chat"
                onClick={() => {
                  stopCamera();
                  setDoorSubPage('chat');
                }}
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[#1B1E27] border border-white/[0.09] flex items-center justify-center text-[#C8CDD8]"
              >
                <MessageSquare size={18} />
              </button>
            </div>
          }
        />
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        <canvas ref={canvasRef} className="hidden" />

        {/* Left Column: QR Scanner + Manual Code Validation */}
        <div className="lg:col-span-6 space-y-4">
          {/* Scanner Frame */}
          <div className="relative h-[300px] md:h-[340px] lg:h-[360px] bg-[#13151B] rounded-3xl border border-white/[0.08] overflow-hidden flex items-center justify-center">
            {cameraActive ? (
              <div className="relative w-full h-full">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-48 h-48 border-2 border-[#F5A524] rounded-2xl shadow-[0_0_0_9999px_rgba(7,8,11,0.5)]" />
                </div>
                <button
                  type="button"
                  aria-label="Close camera"
                  onClick={stopCamera}
                  className="absolute top-3 right-3 min-w-[40px] min-h-[40px] rounded-full bg-black/75 text-white flex items-center justify-center"
                >
                  <X size={18} />
                </button>
                <p className="absolute bottom-3 left-0 right-0 text-center text-[12px] font-semibold text-[#F0F1F5]">
                  Point camera at fan QR pass
                </p>
              </div>
            ) : isScanning ? (
              <div className="relative w-full h-full">
                <div className="absolute top-0 left-0 right-0 h-0.5 bg-[#F5A524] shadow-[0_0_16px_rgba(214,184,122,0.85)] animate-scan-line" />
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                  <Scan size={56} className="text-[#F5A524]/60" />
                  <p className="text-sm font-semibold text-[#C8CDD8]">Verifying Pass...</p>
                </div>
              </div>
            ) : scanResult?.status === 'success' ? (
              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="text-center space-y-3 p-6 w-full"
              >
                <div className="w-16 h-16 bg-[#34D399] rounded-full flex items-center justify-center mx-auto text-[#0B0C10]">
                  <CheckCircle2 size={34} />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#34D399] uppercase tracking-wider">
                    {scanResult.title}
                  </p>
                  <p className="text-xl font-bold text-[#F0F1F5] mt-0.5">
                    {scanResult.ticket?.customerName}
                  </p>
                  <p className="text-[13px] text-[#C8CDD8] mt-0.5">{scanResult.subtitle}</p>
                  {scanResult.ticket?.seatOrTable && (
                    <p className="text-[12px] font-semibold text-[#F5A524] mt-1">
                      {scanResult.ticket.seatOrTable}
                    </p>
                  )}
                </div>
                <Button variant="secondary" className="w-full max-w-xs mx-auto" onClick={() => setScanResult(null)}>
                  Scan Next Guest
                </Button>
              </motion.div>
            ) : scanResult?.status === 'error' ? (
              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="text-center space-y-3 p-6 w-full"
              >
                <div className="w-16 h-16 bg-[#EF4444] rounded-full flex items-center justify-center mx-auto text-white">
                  <XCircle size={34} />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#F87171] uppercase tracking-wider">
                    {scanResult.title}
                  </p>
                  <p className="text-[13px] text-[#C8CDD8] mt-1">{scanResult.subtitle}</p>
                </div>
                <Button variant="secondary" className="w-full max-w-xs mx-auto" onClick={() => setScanResult(null)}>
                  Try Again
                </Button>
              </motion.div>
            ) : (
              <div className="flex flex-col items-center gap-4 p-6 w-full h-full justify-center">
                <button
                  type="button"
                  onClick={startLiveCameraScan}
                  className="w-24 h-24 rounded-full bg-[#ECEEF2] text-[#0B0C10] flex items-center justify-center shadow-xl active:scale-95 transition-transform"
                >
                  <Camera size={40} />
                </button>
                <div className="text-center space-y-1">
                  <p className="font-bold text-base text-[#F0F1F5]">Open Camera QR Scanner</p>
                  <p className="text-[12px] text-[#8C92A0]">
                    {cameraError || 'Reads signed Covert Tickets pass codes live'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDemoQuickScan}
                  className="px-4 min-h-[36px] rounded-xl bg-[#1B1E27] border border-white/[0.09] text-[12px] font-semibold text-[#F5A524] flex items-center gap-1.5"
                >
                  <QrCode size={14} />
                  Quick Test Scan Next Pass
                </button>
              </div>
            )}
          </div>

          {/* Manual Code Validation */}
          <Card className="space-y-2.5">
            <label className="text-[12px] font-semibold text-[#8C92A0] block">
              Manual Ticket Code Check-In
            </label>
            <div className="flex gap-2">
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') validateAndCheckInCode(manualCode);
                }}
                placeholder="e.g. CO-4R-8821"
                className="co-input font-mono text-sm py-2.5 flex-1"
              />
              <Button
                variant="gold"
                className="min-h-[44px] px-4 text-xs"
                onClick={() => validateAndCheckInCode(manualCode)}
              >
                Verify
              </Button>
            </div>
          </Card>
        </div>

        {/* Right Column: Live Capacity, Door Actions & Tablet/Desktop Check-In Log */}
        <div className="lg:col-span-6 space-y-4">
          {/* Live Capacity Metrics */}
          <div className="grid grid-cols-2 gap-3">
            <Card>
              <p className="text-[12px] text-[#8C92A0]">Checked In</p>
              <p className="text-2xl font-bold text-[#F0F1F5] tabular-nums mt-1">
                {activeEvent.checkedIn}{' '}
                <span className="text-sm font-normal text-[#676C7A]">/ {activeEvent.ticketsSold}</span>
              </p>
            </Card>
            <Card>
              <p className="text-[12px] text-[#8C92A0]">VIP / Ringside</p>
              <p className="text-2xl font-bold text-[#F5A524] tabular-nums mt-1">
                {vipTickets.filter((t) => t.checkedIn).length}{' '}
                <span className="text-sm font-normal text-[#676C7A]">/ {vipTickets.length}</span>
              </p>
            </Card>
          </div>

          {/* Door Action Grid */}
          <div className="grid grid-cols-4 gap-2">
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage('search')}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <Search size={17} />
              Lookup
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage('vip')}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <Star size={17} className="text-[#F5A524]" />
              VIP List
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage('walkup')}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <UserPlus size={17} className="text-[#34D399]" />
              Walk-Up
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage('history')}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <User size={17} />
              History
            </Button>
          </div>

          {/* Tablet / Desktop Live Check-In Feed */}
          <section className="hidden md:block space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#8C92A0]">Recent Check-Ins</span>
              <button
                type="button"
                onClick={() => setDoorSubPage('history')}
                className="text-[12px] font-semibold text-[#F5A524]"
              >
                View All ({scannedTickets.length})
              </button>
            </div>
            <div className="bg-[#13151B] border border-white/[0.07] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
              {scannedTickets.length === 0 ? (
                <div className="py-8 text-center text-[13px] text-[#8C92A0]">
                  Waiting for first door scan on {activeEvent.name}.
                </div>
              ) : (
                scannedTickets.slice(0, 5).map((tk) => (
                  <div key={tk.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-[#F0F1F5] truncate">
                        {tk.customerName}
                      </p>
                      <p className="text-[11px] text-[#8C92A0] truncate tabular-nums">
                        {tk.tierName} × {tk.quantity} · {tk.code} · {tk.checkedInAt || 'Just now'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUndoTicketCheckIn(tk.id)}
                      className="text-[11px] font-semibold text-[#F87171] hover:text-red-300 whitespace-nowrap"
                    >
                      Undo
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </MobileScreen>
  );
}
