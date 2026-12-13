// @ts-nocheck -- ported prototype code; strict types pending
import React, { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flashlight,
  History,
  Keyboard,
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
import { AnimatePresence, motion } from "motion/react";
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
import {
  backOrReplaceUiHistory,
  pushUiHistory,
  replaceUiHistory,
  uiHistoryEntry,
} from "../uiHistory";

type DoorSubPage =
  "search" | "vip" | "history" | "conflicts" | "switcher" | "walkup" | "guide" | null;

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
  const [doorSubPage, setDoorSubPage] = useState<DoorSubPage>(
    () => uiHistoryEntry<DoorSubPage>("door") ?? null,
  );

  const openDoorPage = (page: Exclude<DoorSubPage, null>) => {
    pushUiHistory("door", page);
    setDoorSubPage(page);
  };

  const closeDoorPage = () => backOrReplaceUiHistory("door", null, setDoorSubPage);

  useEffect(() => {
    if (uiHistoryEntry<DoorSubPage>("door") === null) replaceUiHistory("door", null);
    const restore = () => setDoorSubPage(uiHistoryEntry<DoorSubPage>("door") ?? null);
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const [manualCode, setManualCode] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isScanning, setIsScanning] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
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
    setTorchOn(false);
    setTorchSupported(false);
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

  // A door scanner is camera-first. Start after the full-screen surface mounts, while keeping the
  // manual controls available when permission is denied or a desktop has no rear camera.
  useEffect(() => {
    if (!activeEvent || !navigator.mediaDevices?.getUserMedia) return;
    const timer = window.setTimeout(() => void startLiveCameraScan(), 180);
    return () => window.clearTimeout(timer);
    // The selected event is the lifecycle boundary for a scan session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent?.id]);

  const externalAdmissions = externalGuests.reduce((sum, guest) => sum + guest.admissions, 0);
  const externalAdmitted = externalGuests.reduce((sum, guest) => sum + guest.admitted, 0);
  const ticketAdmissions = eventTickets.reduce(
    (sum, ticket) => sum + Math.max(1, ticket.quantity),
    0,
  );
  const checkedInTicketAdmissions = eventTickets.reduce(
    (sum, ticket) => sum + (ticket.checkedIn ? Math.max(1, ticket.quantity) : 0),
    0,
  );
  const totalAdmissions = Math.max(
    activeEvent?.ticketsSold || 0,
    ticketAdmissions + externalAdmissions,
  );
  const checkedInAdmissions = Math.max(
    activeEvent?.checkedIn || 0,
    checkedInTicketAdmissions + externalAdmitted,
  );
  const scanProgress = totalAdmissions
    ? Math.min(100, (checkedInAdmissions / totalAdmissions) * 100)
    : 0;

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
      const videoTrack = stream.getVideoTracks()[0];
      const capabilities = videoTrack?.getCapabilities?.() as MediaTrackCapabilities & {
        torch?: boolean;
      };
      setTorchSupported(Boolean(capabilities?.torch));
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

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) {
      setCameraError("Flashlight is not available on this camera.");
      hapticFeedback("error");
      return;
    }
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
      hapticFeedback("light");
    } catch {
      setCameraError("This browser could not control the flashlight.");
      setTorchSupported(false);
      setTorchOn(false);
      hapticFeedback("error");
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
      <GuideView access={access ?? DOOR_ONLY_ACCESS} onBack={closeDoorPage} bottomNav={null} />
    );
  }

  if (doorSubPage === "switcher") {
    return (
      <MobileScreen
        contentWidth="narrow"
        header={<MobileHeader title="Select Active Show" onBack={closeDoorPage} />}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {liveEvents.map((event) => (
            <Card
              key={event.id}
              onClick={() => {
                stopCamera();
                setActiveEventId(event.id);
                setScanResult(null);
                closeDoorPage();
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
            onBack={closeDoorPage}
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
                closeDoorPage();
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
            onBack={closeDoorPage}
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
            onBack={closeDoorPage}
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
          <MobileHeader title="Guest Lookup" subtitle={activeEvent.name} onBack={closeDoorPage} />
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
            onBack={closeDoorPage}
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
    <MobileScreen fullHeight noPadding className="bg-black">
      <div className="relative flex min-h-0 flex-1 overflow-hidden bg-black text-white">
        <canvas ref={canvasRef} className="hidden" />
        <div className="absolute inset-0 overflow-hidden bg-[#080808]">
          <EventImage
            src={resolveEventImage(activeEvent.image)}
            alt=""
            className={
              "absolute inset-[-8%] h-[116%] w-[116%] scale-110 transition-opacity duration-500 " +
              (cameraActive ? "opacity-0" : "opacity-35 blur-3xl")
            }
          />
          <video
            ref={videoRef}
            playsInline
            muted
            className={
              "absolute inset-0 h-full w-full object-cover transition-opacity duration-300 " +
              (cameraActive ? "opacity-100" : "opacity-0")
            }
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,.72)_0%,rgba(0,0,0,.08)_28%,rgba(0,0,0,.04)_62%,rgba(0,0,0,.62)_100%)]" />
        </div>

        <div className="safe-top absolute inset-x-0 top-0 z-30 flex min-h-[72px] items-center justify-between gap-3 px-4 pt-2 sm:px-6">
          {onExitDoorMode ? (
            <button
              type="button"
              aria-label="Go back"
              onClick={() => {
                stopCamera();
                onExitDoorMode();
              }}
              className="co-glass-control grid size-11 shrink-0 place-items-center rounded-full"
            >
              <ArrowLeft size={20} />
            </button>
          ) : (
            <span className="size-11" aria-hidden />
          )}
          <button
            type="button"
            onClick={() => {
              stopCamera();
              openDoorPage("switcher");
            }}
            className="co-glass-control min-w-0 max-w-[68%] rounded-2xl px-4 py-2 text-center"
          >
            <span className="block text-[15px] font-bold leading-tight">Scan tickets</span>
            <span className="mt-0.5 flex items-center justify-center gap-1 truncate text-[11px] text-white/55">
              <span className="truncate">{activeEvent.name}</span>
              <ChevronDown size={12} className="shrink-0" />
            </span>
          </button>
          <button
            type="button"
            aria-label="Open scanner guide"
            onClick={() => {
              stopCamera();
              openDoorPage("guide");
            }}
            className="co-glass-control grid size-11 shrink-0 place-items-center rounded-full text-[15px] font-bold"
          >
            ?
          </button>
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-[20%] z-10 flex justify-center px-8 sm:top-[18%]">
          <div className="relative aspect-square w-[min(54vw,280px)]">
            <span className="absolute left-0 top-0 h-[30%] w-[30%] rounded-tl-[34px] border-l-[5px] border-t-[5px] border-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,.55)]" />
            <span className="absolute right-0 top-0 h-[30%] w-[30%] rounded-tr-[34px] border-r-[5px] border-t-[5px] border-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,.55)]" />
            <span className="absolute bottom-0 left-0 h-[30%] w-[30%] rounded-bl-[34px] border-b-[5px] border-l-[5px] border-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,.55)]" />
            <span className="absolute bottom-0 right-0 h-[30%] w-[30%] rounded-br-[34px] border-b-[5px] border-r-[5px] border-white/95 drop-shadow-[0_2px_10px_rgba(0,0,0,.55)]" />
            {isScanning && (
              <span className="animate-scan-line absolute inset-x-4 top-3 h-0.5 rounded-full bg-[#F5A524] shadow-[0_0_18px_rgba(245,165,36,.95)]" />
            )}
          </div>
        </div>

        {!cameraActive && !scanResult && !isScanning && (
          <div className="absolute inset-x-0 top-[53%] z-20 flex -translate-y-1/2 justify-center px-6">
            <button
              type="button"
              onClick={startLiveCameraScan}
              className="co-glass-panel co-press flex max-w-xs items-center gap-3 rounded-2xl px-4 py-3 text-left"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-black">
                <Camera size={21} />
              </span>
              <span>
                <span className="block text-[14px] font-bold">Start camera</span>
                <span className="block text-[11px] text-white/50">
                  EventLink, Eventbrite and Posh QR codes
                </span>
              </span>
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          {scanResult && (
            <motion.div
              key={scanResult.status + scanResult.title}
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-x-4 top-[17%] z-30 mx-auto max-w-sm"
            >
              <div
                role="status"
                className={
                  "co-glass-panel rounded-[28px] border p-5 text-center shadow-2xl " +
                  (scanResult.status === "success" ? "border-emerald-300/25" : "border-red-300/25")
                }
              >
                <div
                  className={
                    "mx-auto grid size-16 place-items-center rounded-full " +
                    (scanResult.status === "success"
                      ? "bg-emerald-400 text-black"
                      : "bg-red-500 text-white")
                  }
                >
                  {scanResult.status === "success" ? (
                    <CheckCircle2 size={34} />
                  ) : (
                    <XCircle size={34} />
                  )}
                </div>
                <p
                  className={
                    "mt-3 text-[12px] font-extrabold uppercase tracking-[0.12em] " +
                    (scanResult.status === "success" ? "text-emerald-300" : "text-red-300")
                  }
                >
                  {scanResult.title}
                </p>
                {(scanResult.ticket?.customerName || scanResult.holderName) && (
                  <p className="mt-1 text-[21px] font-bold tracking-tight">
                    {scanResult.ticket?.customerName || scanResult.holderName}
                  </p>
                )}
                {scanResult.platform && scanResult.platform !== "unknown" && (
                  <div className="mt-2 flex justify-center">
                    <PlatformBadge platform={scanResult.platform} />
                  </div>
                )}
                <p className="mt-2 text-[13px] leading-relaxed text-white/65">
                  {scanResult.subtitle}
                </p>
                <div className="mt-4 grid gap-2">
                  {scanResult.unknownCode && (
                    <Button
                      variant="primary"
                      className="w-full"
                      onClick={() => {
                        setScanResult(null);
                        setSearchQuery("");
                        openDoorPage("search");
                      }}
                    >
                      <Search size={15} /> Search the guest list
                    </Button>
                  )}
                  <Button
                    variant={scanResult.status === "success" ? "primary" : "secondary"}
                    className="w-full"
                    onClick={() => {
                      setScanResult(null);
                      void startLiveCameraScan();
                    }}
                  >
                    Scan next ticket
                  </Button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {cameraError && !scanResult && (
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            role="alert"
            className="co-glass-panel absolute inset-x-4 bottom-[228px] z-20 mx-auto max-w-md rounded-xl px-3 py-2 text-center text-[11px] text-amber-100"
          >
            {cameraError}
          </motion.p>
        )}

        <motion.div
          animate={{ opacity: sheetExpanded ? 0 : 1, y: sheetExpanded ? 12 : 0 }}
          className={
            "absolute bottom-[154px] right-4 z-20 flex gap-2 transition-[visibility] sm:right-6 " +
            (sheetExpanded ? "invisible" : "visible")
          }
        >
          <button
            type="button"
            aria-label={torchOn ? "Turn flashlight off" : "Turn flashlight on"}
            aria-pressed={torchOn}
            disabled={!cameraActive || !torchSupported}
            onClick={() => void toggleTorch()}
            className={
              "co-glass-control grid size-14 place-items-center rounded-2xl disabled:cursor-not-allowed disabled:opacity-35 " +
              (torchOn ? "bg-white !text-black" : "")
            }
          >
            <Flashlight size={21} fill={torchOn ? "currentColor" : "none"} />
          </button>
        </motion.div>

        <motion.section
          aria-label="Door controls"
          initial={false}
          animate={{ height: sheetExpanded ? "min(68vh, 620px)" : "138px" }}
          transition={{ type: "spring", stiffness: 360, damping: 38 }}
          className="co-scan-sheet safe-bottom absolute inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden rounded-t-[32px]"
        >
          <motion.button
            type="button"
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={0.16}
            onDragEnd={(_, info) => {
              if (info.offset.y < -28) setSheetExpanded(true);
              if (info.offset.y > 28) setSheetExpanded(false);
            }}
            onClick={() => setSheetExpanded((expanded) => !expanded)}
            aria-label={sheetExpanded ? "Collapse door controls" : "Expand door controls"}
            aria-expanded={sheetExpanded}
            className="flex shrink-0 flex-col items-center px-5 pb-2 pt-3"
          >
            <span className="h-1.5 w-20 rounded-full bg-white/35" />
            <span className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-white/45">
              {sheetExpanded ? "Swipe down to scan" : "Swipe up for door tools"}
              {sheetExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            </span>
          </motion.button>

          <div className="shrink-0 px-5 pb-3 sm:px-7">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
              <motion.div
                className="h-full rounded-full bg-white"
                initial={false}
                animate={{ width: scanProgress + "%" }}
                transition={{ duration: 0.35, ease: "easeOut" }}
              />
            </div>
            <div className="mt-2 flex items-end justify-between gap-3">
              <p className="text-[15px] font-semibold tabular-nums">
                {checkedInAdmissions} ticket{checkedInAdmissions === 1 ? "" : "s"} scanned
              </p>
              <p className="text-[13px] text-white/45 tabular-nums">
                of {totalAdmissions} ({Math.max(0, totalAdmissions - checkedInAdmissions)} left)
              </p>
            </div>
          </div>

          <div
            aria-hidden={!sheetExpanded}
            inert={!sheetExpanded}
            className={
              "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-6 " +
              (sheetExpanded ? "opacity-100" : "pointer-events-none opacity-0")
            }
          >
            {conflictTickets.length > 0 && (
              <button
                type="button"
                onClick={() => openDoorPage("conflicts")}
                className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-red-300/20 bg-red-400/10 px-4 py-3 text-left"
              >
                <XCircle size={18} className="shrink-0 text-red-300" />
                <span className="flex-1 text-[13px] font-semibold text-red-100">
                  Review {conflictTickets.length} offline scan conflict
                  {conflictTickets.length === 1 ? "" : "s"}
                </span>
                <ChevronDown size={15} className="-rotate-90 text-red-200/50" />
              </button>
            )}

            <div className="grid grid-cols-4 gap-2">
              {[
                { label: "Lookup", icon: Search, page: "search" },
                { label: "VIP List", icon: Star, page: "vip" },
                { label: "Walk-Up", icon: UserPlus, page: "walkup" },
                { label: "History", icon: History, page: "history" },
              ].map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => {
                      stopCamera();
                      openDoorPage(action.page);
                    }}
                    className="co-glass-list-row co-press flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl px-2 text-[11px] font-semibold"
                  >
                    <Icon size={19} /> {action.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 co-glass-list">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  openDoorPage("switcher");
                }}
                className="co-glass-list-row"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.06]">
                  <ChevronDown size={17} />
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block text-[14px] font-semibold">Switch event</span>
                  <span className="block truncate text-[11px] text-white/40">
                    {activeEvent.name}
                  </span>
                </span>
                <ChevronDown size={15} className="-rotate-90 text-white/35" />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  openDoorPage("guide");
                }}
                className="co-glass-list-row"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-[14px] font-bold">
                  ?
                </span>
                <span className="flex-1 text-left text-[14px] font-semibold">Scanner guide</span>
                <ChevronDown size={15} className="-rotate-90 text-white/35" />
              </button>
            </div>

            <div className="mt-3 rounded-2xl border border-white/[0.08] bg-black/25 p-3">
              <label className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-white/55">
                <Keyboard size={14} /> Enter a ticket code
              </label>
              <div className="flex gap-2">
                <input
                  value={manualCode}
                  onChange={(event) => setManualCode(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void validateAndCheckInCode(manualCode);
                  }}
                  placeholder="e.g. CO-4R-8821"
                  className="co-input min-w-0 flex-1 font-mono !text-sm"
                />
                <Button
                  variant="primary"
                  disabled={!manualCode.trim() || isScanning}
                  onClick={() => void validateAndCheckInCode(manualCode)}
                >
                  Verify
                </Button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => void handleDemoQuickScan()}
              >
                <QrCode size={15} /> Quick test
              </Button>
              {cameraActive ? (
                <Button variant="secondary" className="w-full" onClick={stopCamera}>
                  <X size={15} /> Close camera
                </Button>
              ) : (
                <Button variant="secondary" className="w-full" onClick={startLiveCameraScan}>
                  <Camera size={15} /> Start camera
                </Button>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3">
                <p className="text-[11px] text-white/40">Checked in</p>
                <p className="mt-1 text-xl font-bold tabular-nums">
                  {checkedInAdmissions}
                  <span className="text-[12px] font-normal text-white/35">
                    {" "}
                    / {totalAdmissions}
                  </span>
                </p>
              </div>
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.035] p-3">
                <p className="text-[11px] text-white/40">VIP / Ringside</p>
                <p className="mt-1 text-xl font-bold text-[#F5A524] tabular-nums">
                  {vipTickets.filter((ticket) => ticket.checkedIn).length}
                  <span className="text-[12px] font-normal text-white/35">
                    {" "}
                    / {vipTickets.length}
                  </span>
                </p>
              </div>
            </div>

            {onSignOut && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onSignOut();
                }}
                className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-red-300/15 bg-red-400/[0.07] text-[13px] font-semibold text-red-200"
              >
                <LogOut size={16} /> Sign out of door scanner
              </button>
            )}
          </div>
        </motion.section>
      </div>
    </MobileScreen>
  );
}
