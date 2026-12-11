// @ts-nocheck -- ported prototype code; strict types pending
import React, { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  History,
  LogOut,
  QrCode,
  RotateCcw,
  Scan,
  Search,
  Star,
  User,
  UserPlus,
  X,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { AccessInfo, DoorPlatform, Event, ExternalTicket, TicketRecord } from "../types";
import { PlatformBadge } from "./PlatformBadge";
import { admissionsLabel } from "../scanLog";
import { GuideView } from "./GuideView";
import { resolveEventImage } from "../eventAssets";
import {
  Button,
  Card,
  EventImage,
  MobileHeader,
  MobileScreen,
  hapticFeedback,
} from "./MobileShell";
import { formatEventWhen } from "../dates";

export interface ScanOutcome {
  status: "success" | "error";
  title: string;
  subtitle: string;
  ticket?: TicketRecord;
  platform?: DoorPlatform;
  externalOrderRef?: string;
  externalTicketId?: string;
  holderName?: string;
  admissions?: number;
  admitted?: number;
  /** A code on no list (a Posh QR, say): staff can search the guest list instead. */
  unknownCode?: boolean;
}

/** One row of the door's guest search: an EventLink ticket or an imported Eventbrite/Posh guest. */
type GuestRow =
  | {
      kind: "eventlink";
      id: string;
      name: string;
      detail: string;
      inside: boolean;
      ticket: TicketRecord;
    }
  | {
      kind: "external";
      id: string;
      name: string;
      detail: string;
      inside: boolean;
      guest: ExternalTicket;
    };

/** Door scanner staff see the scanner help (used when the app hasn't said who's scanning). */
const DOOR_ONLY_ACCESS: AccessInfo = {
  level: "door",
  finance: false,
  platformAdmin: false,
  canManageTeam: false,
  doorOnly: true,
};

export function DoorStaffLayout({
  events,
  tickets,
  onScanTicket,
  onCheckInTicket,
  onUndoTicketCheckIn,
  onIssueWalkUp,
  covertOsBaseUrl,
  onExitDoorMode,
  onSignOut,
  loadError,
  access,
  onLoadExternalGuests,
  onCheckInExternal,
  onUndoExternalCheckIn,
}: {
  events: Event[];
  tickets: TicketRecord[];
  onScanTicket: (codeOrPayload: string, eventId: string) => Promise<ScanOutcome>;
  onCheckInTicket: (ticketId: string, eventId: string) => Promise<ScanOutcome>;
  onUndoTicketCheckIn: (ticketId: string) => Promise<void>;
  onIssueWalkUp: (payload: {
    eventId: string;
    productId: string;
    customerName: string;
    customerPhone: string;
    tierName: string;
    quantity: number;
    pricePaid: number;
    isComp: boolean;
  }) => Promise<TicketRecord>;
  covertOsBaseUrl?: string;
  onExitDoorMode?: () => void;
  onSignOut?: () => void;
  loadError?: string | null;
  /** Who's scanning, so the Guide shows the help their access covers. */
  access?: AccessInfo;
  /** Guests imported from Eventbrite and Posh for this event (checked in by name or barcode). */
  onLoadExternalGuests?: (eventId: string) => Promise<ExternalTicket[]>;
  onCheckInExternal?: (externalTicketId: string, eventId: string) => Promise<ScanOutcome>;
  onUndoExternalCheckIn?: (eventId: string, externalTicketId: string) => Promise<void>;
}) {
  const liveEvents = events.filter(
    (e) => e.status !== "Draft" && e.status !== "Ended" && !e.isPast && !e.isTemplate,
  );
  // Opened from an event's screen (/scan?event=<id>): start on that event.
  const [activeEventId, setActiveEventId] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get("event");
    if (requested && events.some((e) => e.id === requested)) return requested;
    return liveEvents[0]?.id || events[0]?.id || "";
  });
  const [doorSubPage, setDoorSubPage] = useState<
    "search" | "vip" | "history" | "conflicts" | "switcher" | "walkup" | "guide" | null
  >(null);
  const [manualCode, setManualCode] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanOutcome | null>(null);
  const [walkUpForm, setWalkUpForm] = useState({
    productId: "",
    name: "",
    phone: "",
    quantity: 1,
    pricePaid: 45,
    isComp: false,
  });
  const [walkUpSaving, setWalkUpSaving] = useState(false);
  const [scanFilter, setScanFilter] = useState<"all" | "scanned" | "not-scanned">("all");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningLockRef = useRef(false);

  const activeEvent = events.find((e) => e.id === activeEventId) || events[0];
  const communicationsUrl =
    covertOsBaseUrl && activeEvent
      ? `${covertOsBaseUrl}/events/${encodeURIComponent(activeEvent.id)}?tab=communications`
      : undefined;
  const selectedWalkUpTier =
    activeEvent?.tiers.find((tier) => tier.id === walkUpForm.productId) || activeEvent?.tiers[0];
  const walkUpAvailable = selectedWalkUpTier
    ? Math.max(0, selectedWalkUpTier.quantity - selectedWalkUpTier.sold)
    : 0;
  const eventTickets = activeEvent ? tickets.filter((t) => t.eventId === activeEvent.id) : [];
  const scannedTickets = eventTickets.filter((t) => t.checkedIn);
  const conflictTickets = eventTickets.filter((t) => t.syncStatus === "conflict");
  const vipTickets = eventTickets.filter(
    (t) =>
      t.tierName.toLowerCase().includes("vip") ||
      t.tierName.toLowerCase().includes("ringside") ||
      Boolean(t.seatOrTable),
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

  // Eventbrite and Posh guests for this door, refreshed after each of their check-ins.
  const [externalGuests, setExternalGuests] = useState<ExternalTicket[]>([]);
  const loadExternalGuests = async (eventId: string | undefined) => {
    if (!eventId || !onLoadExternalGuests) return;
    try {
      setExternalGuests(await onLoadExternalGuests(eventId));
    } catch {
      // The door still works for EventLink tickets; the list loads again on the next action.
    }
  };
  useEffect(() => {
    setExternalGuests([]);
    void loadExternalGuests(activeEvent?.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent?.id]);

  if (!activeEvent) {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={
          <MobileHeader
            title="Door Scanner"
            subtitle="Choose an assigned event to begin"
            {...(onExitDoorMode ? { onBack: onExitDoorMode } : {})}
            rightAction={
              onSignOut ? (
                <button
                  type="button"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={onSignOut}
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-white/[0.09] bg-[#1B1E27] text-[#C8CDD8] transition-colors hover:border-red-400/30 hover:text-red-300 flex items-center justify-center"
                >
                  <LogOut size={17} />
                </button>
              ) : undefined
            }
          />
        }
      >
        <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center text-center">
          <div className="grid size-16 place-items-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
            <Scan size={30} />
          </div>
          <h1 className="mt-5 text-[22px] font-bold tracking-[-0.02em] text-foreground">
            No scanner event is available
          </h1>
          <p className="mt-2 max-w-md text-[15px] leading-6 text-muted-foreground">
            {loadError ||
              "This account has not been assigned to an event, or the shared ticketing catalog has no events yet."}
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Button variant="primary" onClick={() => window.location.reload()}>
              Retry
            </Button>
            {onExitDoorMode && (
              <Button variant="secondary" onClick={onExitDoorMode}>
                Back to ticket operations
              </Button>
            )}
          </div>
        </div>
      </MobileScreen>
    );
  }

  const validateAndCheckInCode = async (codeRaw: string) => {
    const clean = codeRaw.trim();
    if (!clean) return;
    setIsScanning(true);
    let outcome: ScanOutcome;
    try {
      outcome = await onScanTicket(clean, activeEvent.id);
    } catch (cause) {
      outcome = {
        status: "error",
        title: "Not checked in",
        subtitle: cause instanceof Error ? cause.message : "Try again.",
      };
    }
    hapticFeedback(outcome.status === "success" ? "success" : "error");
    setScanResult(outcome);
    if (outcome.status === "success") setManualCode("");
    if (outcome.platform === "eventbrite" || outcome.platform === "posh")
      void loadExternalGuests(activeEvent.id);
    setIsScanning(false);
  };

  const checkInExternal = async (guest: ExternalTicket) => {
    if (!onCheckInExternal) return;
    let outcome: ScanOutcome;
    try {
      outcome = await onCheckInExternal(guest.id, activeEvent.id);
    } catch (cause) {
      outcome = {
        status: "error",
        title: "Not checked in",
        subtitle: cause instanceof Error ? cause.message : "Try again.",
      };
    }
    hapticFeedback(outcome.status === "success" ? "success" : "error");
    setScanResult(outcome);
    await loadExternalGuests(activeEvent.id);
  };

  const startLiveCameraScan = async () => {
    setScanResult(null);
    setCameraError(null);
    scanningLockRef.current = false;

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera access unavailable in this browser. Use manual code or Quick Test Scan.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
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
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: "dontInvert",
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
      setCameraError(
        "Camera permission denied or no camera detected. Use manual code or Demo Scan.",
      );
    }
  };

  const handleDemoQuickScan = async () => {
    setIsScanning(true);
    setScanResult(null);
    hapticFeedback("light");
    const nextUnscanned = eventTickets.find((t) => !t.checkedIn);
    if (!nextUnscanned) {
      hapticFeedback("error");
      setScanResult({
        status: "error",
        title: "No Pending Passes",
        subtitle:
          "All issued tickets for this show are checked in. Buy a pass in Tickets mode to test.",
      });
      setIsScanning(false);
      return;
    }
    const outcome = await onScanTicket(
      nextUnscanned.qrPayload || nextUnscanned.code,
      activeEvent.id,
    );
    hapticFeedback(outcome.status === "success" ? "success" : "error");
    setScanResult(outcome);
    setIsScanning(false);
  };

  if (doorSubPage === "guide") {
    return (
      <GuideView
        access={access ?? DOOR_ONLY_ACCESS}
        onBack={() => setDoorSubPage(null)}
        bottomNav={null}
      />
    );
  }

  if (doorSubPage === "switcher") {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={<MobileHeader title="Select Active Show" onBack={() => setDoorSubPage(null)} />}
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
                activeEventId === event.id ? "border-[#F5A524]" : ""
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
                  {formatEventWhen(event)} · {event.venue}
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

  if (doorSubPage === "walkup") {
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
            disabled={
              walkUpSaving ||
              !walkUpForm.name.trim() ||
              !selectedWalkUpTier ||
              walkUpForm.quantity > walkUpAvailable
            }
            className="w-full md:w-auto md:min-w-[260px] md:ml-auto"
            onClick={async () => {
              if (!selectedWalkUpTier) return;
              setWalkUpSaving(true);
              try {
                const tk = await onIssueWalkUp({
                  eventId: activeEvent.id,
                  productId: selectedWalkUpTier.id,
                  customerName: walkUpForm.name.trim(),
                  customerPhone: walkUpForm.phone.trim(),
                  tierName: selectedWalkUpTier.name,
                  quantity: walkUpForm.quantity,
                  pricePaid: walkUpForm.isComp ? 0 : walkUpForm.pricePaid * walkUpForm.quantity,
                  isComp: walkUpForm.isComp,
                });
                hapticFeedback("success");
                setScanResult({
                  status: "success",
                  title: walkUpForm.isComp ? "Comp Checked In" : "Walk-Up Paid & Inside",
                  subtitle: `${tk.tierName} · ${tk.quantity} ${tk.quantity === 1 ? "Guest" : "Guests"}`,
                  ticket: tk,
                });
                setWalkUpForm({
                  productId: selectedWalkUpTier.id,
                  name: "",
                  phone: "",
                  quantity: 1,
                  pricePaid: selectedWalkUpTier.price,
                  isComp: false,
                });
                setDoorSubPage(null);
              } finally {
                setWalkUpSaving(false);
              }
            }}
          >
            {walkUpSaving
              ? "Issuing Pass..."
              : walkUpForm.isComp
                ? "Issue Comp & Check In"
                : `Record $${(walkUpForm.pricePaid * walkUpForm.quantity).toLocaleString()} & Check In`}
          </Button>
        }
      >
        <div className="space-y-4 max-w-[640px] mx-auto">
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Paid Walk-Up", comp: false },
              { label: "VIP / Guest Comp", comp: true },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setWalkUpForm({ ...walkUpForm, isComp: opt.comp })}
                className={`min-h-[44px] rounded-xl text-[13px] font-semibold border transition-colors ${
                  walkUpForm.isComp === opt.comp
                    ? "bg-[#232734] text-[#F0F1F5] border-[#F5A524]/40"
                    : "bg-[#13151B] text-[#8C92A0] border-white/[0.08]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-[#8C92A0]">Admission Product</label>
            <select
              value={selectedWalkUpTier?.id || ""}
              onChange={(e) => {
                const tier = activeEvent.tiers.find((candidate) => candidate.id === e.target.value);
                setWalkUpForm({
                  ...walkUpForm,
                  productId: e.target.value,
                  pricePaid: tier?.price ?? walkUpForm.pricePaid,
                });
              }}
              className="co-input"
              disabled={!activeEvent.tiers.length}
            >
              {!activeEvent.tiers.length && (
                <option value="">No admission products configured</option>
              )}
              {activeEvent.tiers.map((tier) => {
                const available = Math.max(0, tier.quantity - tier.sold);
                return (
                  <option key={tier.id} value={tier.id} disabled={available === 0}>
                    {tier.name} · ${tier.price.toLocaleString()} · {available} available
                  </option>
                );
              })}
            </select>
            {selectedWalkUpTier && walkUpForm.quantity > walkUpAvailable && (
              <p className="text-[12px] text-red-400">
                Only {walkUpAvailable} admission{walkUpAvailable === 1 ? "" : "s"} remain for this
                product.
              </p>
            )}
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

  if (doorSubPage === "history") {
    const externalInside = externalGuests.filter((g) => g.admitted > 0);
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
        <div>
          {scannedTickets.length === 0 && externalInside.length === 0 ? (
            <Card className="py-12 text-center space-y-2">
              <History size={32} className="mx-auto text-zinc-600" />
              <p className="text-sm text-zinc-400">No tickets checked in yet for this show.</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {externalInside.map((guest) => (
                <Card key={guest.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <PlatformBadge platform={guest.platform} />
                      <p className="font-bold text-[15px] truncate">{guest.holderName}</p>
                    </div>
                    <p className="text-[12px] text-[#8C92A0] truncate tabular-nums">
                      {guest.orderRef} · {admissionsLabel(guest.admitted, guest.admissions)}
                    </p>
                  </div>
                  {onUndoExternalCheckIn && (
                    <Button
                      variant="ghost"
                      onClick={async () => {
                        await onUndoExternalCheckIn(activeEvent.id, guest.id);
                        await loadExternalGuests(activeEvent.id);
                      }}
                      className="text-red-400 hover:text-red-300 text-xs shrink-0"
                    >
                      <RotateCcw size={15} />
                      Undo
                    </Button>
                  )}
                </Card>
              ))}
              {scannedTickets.map((tk) => (
                <Card key={tk.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-[15px] truncate">{tk.customerName}</p>
                    <p className="text-[12px] text-[#8C92A0] truncate tabular-nums">
                      {tk.tierName} · {tk.code} · {tk.checkedInAt || "Just now"}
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

  if (doorSubPage === "conflicts") {
    return (
      <MobileScreen
        header={
          <MobileHeader
            title="Offline Scan Conflicts"
            subtitle={activeEvent.name}
            onBack={() => setDoorSubPage(null)}
          />
        }
      >
        <div className="space-y-3">
          <Card className="border-amber-400/25 bg-amber-400/[0.05]">
            <p className="text-[13px] font-bold text-amber-200">First accepted admission wins</p>
            <p className="mt-1 text-[12px] text-[#A0A5B1]">
              These provisional offline scans lost reconciliation to another scanner or failed
              server validation. Review them with the door lead; they were not counted as admitted.
            </p>
          </Card>
          {conflictTickets.length === 0 ? (
            <Card className="py-12 text-center space-y-2">
              <CheckCircle2 size={32} className="mx-auto text-emerald-400" />
              <p className="text-sm text-zinc-400">No unresolved scan conflicts for this event.</p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {conflictTickets.map((ticket) => (
                <Card key={ticket.id} className="border-red-400/25">
                  <div className="flex items-start gap-3">
                    <XCircle size={19} className="mt-0.5 shrink-0 text-red-400" />
                    <div className="min-w-0">
                      <p className="font-bold text-[15px] truncate">{ticket.customerName}</p>
                      <p className="text-[12px] text-[#8C92A0] truncate">{ticket.tierName}</p>
                      <p className="mt-1 text-[11px] font-mono text-red-300 truncate">
                        {ticket.id}
                      </p>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === "search") {
    const q = searchQuery.trim().toLowerCase();
    const rows: GuestRow[] = [
      ...eventTickets.map((t) => ({
        kind: "eventlink" as const,
        id: t.id,
        name: t.customerName,
        detail: `${t.tierName} · ${t.code}`,
        inside: t.checkedIn,
        ticket: t,
        haystack: [t.customerName, t.customerPhone, t.customerEmail, t.code, t.orderId],
      })),
      ...externalGuests.map((g) => ({
        kind: "external" as const,
        id: g.id,
        name: g.holderName,
        detail: [
          g.orderRef,
          g.ticketType,
          g.status === "valid" ? admissionsLabel(g.admitted, g.admissions) : g.status,
        ]
          .filter(Boolean)
          .join(" · "),
        inside: g.admitted >= g.admissions,
        guest: g,
        haystack: [g.holderName, g.email, g.phone, g.orderRef, g.barcode],
      })),
    ];
    const insideCount = rows.filter((r) => r.inside).length;
    const filtered = rows.filter((r) => {
      const matchesQuery =
        !q || r.haystack.some((value) => (value || "").toLowerCase().includes(q));
      if (!matchesQuery) return false;
      if (scanFilter === "scanned") return r.inside;
      if (scanFilter === "not-scanned") return !r.inside;
      return true;
    });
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
          <div className="relative">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
              size={17}
            />
            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, phone, order or code..."
              className="co-input pl-10"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="posh-tab-bar min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setScanFilter("all")}
                className={scanFilter === "all" ? "is-active" : ""}
              >
                All ({rows.length})
              </button>
              <button
                type="button"
                onClick={() => setScanFilter("scanned")}
                className={scanFilter === "scanned" ? "is-active" : ""}
              >
                Scanned ({insideCount})
              </button>
              <button
                type="button"
                onClick={() => setScanFilter("not-scanned")}
                className={scanFilter === "not-scanned" ? "is-active" : ""}
              >
                Not scanned ({rows.length - insideCount})
              </button>
            </div>
          </div>
          <div className="space-y-2.5">
            {filtered.map((row) => {
              const platform: DoorPlatform =
                row.kind === "eventlink" ? "eventlink" : row.guest.platform;
              const blocked = row.kind === "external" && row.guest.status !== "valid";
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#111111] px-4 py-3.5"
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <div
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${row.inside ? "bg-[#56D99F]/15 text-[#56D99F]" : "bg-white/[0.06] text-white/40"}`}
                    >
                      <User size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="font-bold text-[14px] text-white truncate">{row.name}</p>
                        <PlatformBadge platform={platform} />
                      </div>
                      <p className="text-[11px] text-white/35 truncate tabular-nums">
                        {row.detail}
                      </p>
                    </div>
                  </div>
                  {row.inside ? (
                    <span className="shrink-0 rounded-full bg-[#56D99F]/12 px-2.5 py-1 text-[11px] font-bold text-[#56D99F]">
                      Scanned
                    </span>
                  ) : blocked ? (
                    <span className="shrink-0 rounded-full bg-red-400/10 px-2.5 py-1 text-[11px] font-bold text-red-300">
                      {row.kind === "external" && row.guest.status === "refunded"
                        ? "Refunded"
                        : "Cancelled"}
                    </span>
                  ) : row.kind === "external" && !onCheckInExternal ? null : (
                    <Button
                      variant="primary"
                      className="min-h-[36px] px-4 text-[12px] shrink-0"
                      onClick={async () => {
                        if (row.kind === "external") {
                          await checkInExternal(row.guest);
                          return;
                        }
                        try {
                          const out = await onCheckInTicket(row.ticket.id, activeEvent.id);
                          hapticFeedback(out.status === "success" ? "success" : "error");
                          setScanResult(out);
                        } catch (cause) {
                          hapticFeedback("error");
                          setScanResult({
                            status: "error",
                            title: "Not checked in",
                            subtitle: cause instanceof Error ? cause.message : "Try again.",
                          });
                        }
                      }}
                    >
                      Scan In
                    </Button>
                  )}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="rounded-2xl border border-white/[0.07] bg-[#111111] py-12 text-center">
                <p className="text-[13px] text-white/35">
                  {searchQuery ? `No matches for "${searchQuery}"` : "No guests in this filter."}
                </p>
              </div>
            )}
          </div>
        </div>
      </MobileScreen>
    );
  }

  if (doorSubPage === "vip") {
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
                        hapticFeedback(out.status === "success" ? "success" : "error");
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
                  setDoorSubPage("switcher");
                }}
                className="min-h-[40px] px-3 rounded-xl bg-[#1B1E27] border border-white/[0.09] text-[12px] font-semibold flex items-center gap-1.5"
              >
                Switch
                <ChevronDown size={14} />
              </button>
              <button
                type="button"
                aria-label="Guide"
                title="Guide"
                onClick={() => {
                  stopCamera();
                  setDoorSubPage("guide");
                }}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#1B1E27] border border-white/[0.09] flex items-center justify-center text-[13px] font-bold text-[#C8CDD8]"
              >
                ?
              </button>
              {communicationsUrl ? (
                <a
                  href={communicationsUrl}
                  aria-label="Open event chat in Covert OS"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-[#1B1E27] border border-white/[0.09] flex items-center justify-center text-[#C8CDD8]"
                >
                  <span className="text-[11px] font-semibold">OS</span>
                </a>
              ) : null}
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
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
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
            ) : scanResult?.status === "success" ? (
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
                  {scanResult.platform && (
                    <div className="mt-1 flex justify-center">
                      <PlatformBadge platform={scanResult.platform} />
                    </div>
                  )}
                  <p className="text-xl font-bold text-[#F0F1F5] mt-0.5">
                    {scanResult.ticket?.customerName || scanResult.holderName}
                  </p>
                  {scanResult.externalOrderRef && (
                    <p className="text-[12px] text-[#8C92A0] mt-0.5 tabular-nums">
                      Order {scanResult.externalOrderRef}
                    </p>
                  )}
                  <p className="text-[13px] text-[#C8CDD8] mt-0.5">{scanResult.subtitle}</p>
                  {scanResult.ticket?.seatOrTable && (
                    <p className="text-[12px] font-semibold text-[#F5A524] mt-1">
                      {scanResult.ticket.seatOrTable}
                    </p>
                  )}
                </div>
                <Button
                  variant="secondary"
                  className="w-full max-w-xs mx-auto"
                  onClick={() => setScanResult(null)}
                >
                  Scan Next Guest
                </Button>
              </motion.div>
            ) : scanResult?.status === "error" ? (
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
                  {scanResult.platform && scanResult.platform !== "unknown" && (
                    <div className="mt-1 flex justify-center">
                      <PlatformBadge platform={scanResult.platform} />
                    </div>
                  )}
                  {(scanResult.ticket?.customerName || scanResult.holderName) && (
                    <p className="text-[15px] font-bold text-[#F0F1F5] mt-1">
                      {scanResult.ticket?.customerName || scanResult.holderName}
                    </p>
                  )}
                  <p className="text-[13px] text-[#C8CDD8] mt-1">{scanResult.subtitle}</p>
                  {scanResult.externalOrderRef && (
                    <p className="text-[12px] text-[#8C92A0] mt-0.5 tabular-nums">
                      Order {scanResult.externalOrderRef}
                    </p>
                  )}
                </div>
                {scanResult.unknownCode && (
                  <Button
                    variant="primary"
                    className="w-full max-w-xs mx-auto"
                    onClick={() => {
                      setScanResult(null);
                      setSearchQuery("");
                      setDoorSubPage("search");
                    }}
                  >
                    <Search size={15} />
                    Search the guest list
                  </Button>
                )}
                <Button
                  variant="secondary"
                  className="w-full max-w-xs mx-auto"
                  onClick={() => setScanResult(null)}
                >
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
                    {cameraError || "Reads EventLink, Eventbrite and Posh codes"}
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
              Type a ticket code or barcode
            </label>
            <div className="flex gap-2">
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") validateAndCheckInCode(manualCode);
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
                {activeEvent.checkedIn}{" "}
                <span className="text-sm font-normal text-[#676C7A]">
                  / {activeEvent.ticketsSold}
                </span>
              </p>
            </Card>
            <Card>
              <p className="text-[12px] text-[#8C92A0]">VIP / Ringside</p>
              <p className="text-2xl font-bold text-[#F5A524] tabular-nums mt-1">
                {vipTickets.filter((t) => t.checkedIn).length}{" "}
                <span className="text-sm font-normal text-[#676C7A]">/ {vipTickets.length}</span>
              </p>
            </Card>
          </div>

          {/* Door Action Grid */}
          {conflictTickets.length > 0 && (
            <button
              type="button"
              onClick={() => setDoorSubPage("conflicts")}
              className="w-full rounded-xl border border-red-400/25 bg-red-400/[0.07] p-3 text-left flex items-center gap-3"
            >
              <XCircle size={19} className="shrink-0 text-red-400" />
              <span className="flex-1">
                <span className="block text-[13px] font-bold text-red-200">
                  {conflictTickets.length} offline scan conflict
                  {conflictTickets.length === 1 ? "" : "s"}
                </span>
                <span className="block text-[11px] text-[#A0A5B1]">
                  Review before closing the door session.
                </span>
              </span>
            </button>
          )}
          <div className="grid grid-cols-4 gap-2">
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage("search")}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <Search size={17} />
              Lookup
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage("vip")}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <Star size={17} className="text-[#F5A524]" />
              VIP List
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage("walkup")}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <UserPlus size={17} className="text-[#34D399]" />
              Walk-Up
            </Button>
            <Button
              variant="secondary"
              onClick={() => setDoorSubPage("history")}
              className="flex-col py-3 h-auto gap-1 text-[11px] px-2"
            >
              <User size={17} />
              History
            </Button>
          </div>
          {onSignOut ? (
            <Button
              variant="secondary"
              className="w-full gap-2 text-red-200 hover:border-red-400/30 hover:text-red-100"
              onClick={() => {
                stopCamera();
                onSignOut();
              }}
            >
              <LogOut size={16} />
              Sign out of door scanner
            </Button>
          ) : null}

          {/* Tablet / Desktop Live Check-In Feed */}
          <section className="hidden md:block space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-[#8C92A0]">Recent Check-Ins</span>
              <button
                type="button"
                onClick={() => setDoorSubPage("history")}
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
                        {tk.tierName} × {tk.quantity} · {tk.code} · {tk.checkedInAt || "Just now"}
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
