import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  FileText,
  Link2,
  Printer,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Upload,
  Users,
  X,
} from "lucide-react";
import type {
  Event,
  EventbriteEventSummary,
  EventbriteStatus,
  ExternalTicket,
  OrderEvidence,
  ScanLogEntry,
  WebhookCapture,
} from "../types";
import { getTicketingService } from "../services";
import { Button } from "./MobileShell";
import { PlatformBadge } from "./PlatformBadge";
import { downloadBlob, toCsv, xlsx } from "../exportFiles";
import {
  admissionsLabel,
  filterScanLog,
  RESULT_LABEL,
  scanLogTable,
  type ScanLogFilter,
} from "../scanLog";
import {
  moneyToMinor,
  poshGuestsFromCsv,
  withTicketPrices,
  type PoshImport,
} from "../../../supabase/functions/_shared/externalTickets";
import { formatDateTime } from "../dates";
import { EVENTBRITE_RETURN_KEY } from "../doorOutcome";
import { HelpButton } from "./HelpButton";

const card =
  "overflow-hidden rounded-[22px] border border-white/[0.07] bg-[linear-gradient(145deg,rgba(255,255,255,0.065),rgba(255,255,255,0.025))] p-4 shadow-[0_18px_46px_-32px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl";
const readText = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Couldn't read that file."));
    reader.readAsText(file);
  });
const when = (iso: string) => {
  try {
    return formatDateTime(iso);
  } catch {
    return iso;
  }
};

/**
 * Event › Door. Guests sold on Eventbrite and Posh are imported (read-only) so one EventLink scanner
 * admits everyone, and every scan is kept in EventLink's own log: the record for disputes.
 */
export function EventDoorPanel({
  event,
  showToast,
}: {
  event: Event;
  showToast: (m: string) => void;
}) {
  const service = getTicketingService();
  const [guests, setGuests] = useState<ExternalTicket[]>([]);
  const [log, setLog] = useState<ScanLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<OrderEvidence | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [list, scans] = await Promise.all([
        service.listExternalTickets(event.id),
        service.getScanLog(event.id),
      ]);
      setGuests(list);
      setLog(scans);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't load the door details.");
    }
  }, [service, event.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openEvidence = async (target: { ticketId?: string; externalTicketId?: string }) => {
    try {
      setEvidence(await service.getOrderEvidence(target));
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't open the evidence sheet.");
    }
  };

  const counts = {
    eventbrite: guests.filter((g) => g.platform === "eventbrite").length,
    posh: guests.filter((g) => g.platform === "posh").length,
  };

  return (
    <div className="space-y-5">
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-400/25 bg-red-400/[0.06] p-3 text-[12px] text-red-200"
        >
          {error}
        </p>
      )}
      <section className="overflow-hidden rounded-[26px] bg-[radial-gradient(circle_at_top_right,rgba(86,217,159,0.12),transparent_42%),linear-gradient(145deg,rgba(255,255,255,0.075),rgba(255,255,255,0.025))] p-5 shadow-[0_22px_60px_-38px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="grid size-9 place-items-center rounded-xl bg-white/[0.07] text-white">
                <ScanLine size={18} />
              </span>
              <div>
                <p className="text-[16px] font-semibold text-white">Door operations</p>
                <p className="text-[11px] text-white/40">One entry list across every platform</p>
              </div>
              <HelpButton title="How Door operations works">
                <p>
                  Import outside guest lists here, then use the EventLink scanner for one check-in
                  flow. Imports are read-only and every scan stays in your entry record.
                </p>
              </HelpButton>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#56D99F]/10 px-2.5 py-1 text-[11px] font-semibold text-[#75E5B5]">
            <ShieldCheck size={12} /> Ready
          </span>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-2">
          {[
            { label: "Imported", value: guests.length },
            { label: "Eventbrite", value: counts.eventbrite },
            { label: "Posh", value: counts.posh },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl bg-black/25 px-3 py-3">
              <p className="text-[20px] font-semibold tabular-nums text-white">{item.value}</p>
              <p className="mt-0.5 truncate text-[10px] font-medium uppercase tracking-[0.08em] text-white/35">
                {item.label}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2.5" aria-labelledby="door-sources-heading">
        <div className="flex items-center gap-2 px-1">
          <Users size={14} className="text-white/35" />
          <h2
            id="door-sources-heading"
            className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/35"
          >
            Guest sources
          </h2>
        </div>
        <EventbriteCard event={event} showToast={showToast} onImported={refresh} />
        <PoshCard event={event} showToast={showToast} onImported={refresh} />
      </section>

      {guests.length > 0 && <ImportedGuests guests={guests} onEvidence={openEvidence} />}
      <section className="space-y-2.5" aria-labelledby="door-log-heading">
        <div className="flex items-center gap-2 px-1">
          <ShieldCheck size={14} className="text-white/35" />
          <h2
            id="door-log-heading"
            className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/35"
          >
            Entry record
          </h2>
        </div>
        <ScanLogCard event={event} log={log} onRefresh={refresh} onEvidence={openEvidence} />
      </section>
      {evidence && <EvidenceSheet evidence={evidence} onClose={() => setEvidence(null)} />}
    </div>
  );
}

function EventbriteCard({
  event,
  showToast,
  onImported,
}: {
  event: Event;
  showToast: (m: string) => void;
  onImported: () => Promise<void>;
}) {
  const service = getTicketingService();
  const [status, setStatus] = useState<EventbriteStatus | null>(null);
  const [events, setEvents] = useState<EventbriteEventSummary[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    service
      .getEventbriteStatus()
      .then(setStatus)
      .catch(() => setStatus({ available: false, connected: false, account: "" }));
  }, [service]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      const url = new URL(window.location.href);
      url.search = "";
      url.hash = "";
      sessionStorage.setItem(EVENTBRITE_RETURN_KEY, event.id);
      const { url: authorize } = await service.connectEventbrite(url.toString());
      window.location.assign(authorize);
    });

  const loadEvents = () =>
    run(async () => {
      const list = await service.listEventbriteEvents();
      setEvents(list);
      const first = list[0];
      if (first) setChosen((current) => current || first.id);
    });

  const importNow = () =>
    run(async () => {
      if (!chosen) return;
      const summary = await service.importEventbriteEvent(event.id, chosen);
      showToast(
        `Eventbrite: ${summary.added} added, ${summary.updated} updated${
          summary.complete === false ? ". Large event: run Import again for the rest." : "."
        }`,
      );
      await onImported();
    });

  const disconnect = () =>
    run(async () => {
      setStatus(await service.disconnectEventbrite());
      setEvents(null);
    });

  return (
    <div className={card}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <PlatformBadge platform="eventbrite" />
            <p className="text-[14px] font-bold text-white">Eventbrite</p>
            <HelpButton title="Importing from Eventbrite">
              <p>
                Connect your Eventbrite account, choose the matching event, then import attendees
                with their barcodes. Import again whenever you need to refresh the list.
              </p>
            </HelpButton>
          </div>
          <p className="mt-1 text-[12px] text-white/45">
            {status?.connected
              ? `Connected${status.account ? ` as ${status.account}` : ""}`
              : status && !status.available
                ? "Eventbrite isn't switched on for this platform yet."
                : "Not connected"}
          </p>
        </div>
        {status?.connected ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={disconnect}>
            Disconnect
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || !status?.available}
            onClick={connect}
          >
            <Link2 size={14} /> Connect
          </Button>
        )}
      </div>
      {status?.connected && (
        <div className="mt-3 space-y-2">
          {events === null ? (
            <Button variant="secondary" size="sm" disabled={busy} onClick={loadEvents}>
              Choose an Eventbrite event
            </Button>
          ) : events.length === 0 ? (
            <p className="text-[12px] text-white/45">No Eventbrite events found on this account.</p>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                aria-label="Eventbrite event"
                value={chosen}
                onChange={(e) => setChosen(e.target.value)}
                className="co-input flex-1 text-[13px]"
              >
                {events.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.start ? ` · ${item.start.slice(0, 10)}` : ""}
                  </option>
                ))}
              </select>
              <Button variant="primary" size="sm" disabled={busy || !chosen} onClick={importNow}>
                <RefreshCw size={14} /> Import attendees
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PoshCard({
  event,
  showToast,
  onImported,
}: {
  event: Event;
  showToast: (m: string) => void;
  onImported: () => Promise<void>;
}) {
  const service = getTicketingService();
  const [preview, setPreview] = useState<(PoshImport & { fileName: string }) | null>(null);
  // Price per ticket of each type, as typed (dollars): what each guest paid = price × tickets.
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<{ url: string; captures: WebhookCapture[] } | null>(null);
  const [showPayload, setShowPayload] = useState(false);

  const readFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      showToast("That file is over 10 MB. Export just this event's guest list from Posh.");
      return;
    }
    const parsed = poshGuestsFromCsv(await readText(file), `posh:${file.name}`);
    setPreview({ ...parsed, fileName: file.name });
    setPrices(
      Object.fromEntries(
        parsed.ticketTypes.map((t) => [
          t.name,
          t.priceMinor !== undefined ? (t.priceMinor / 100).toFixed(2) : "",
        ]),
      ),
    );
  };

  const save = async () => {
    if (!preview?.rows.length) return;
    setBusy(true);
    try {
      const priceMinor = Object.fromEntries(
        Object.entries(prices).map(([type, dollars]) => [
          type,
          dollars.trim() ? (moneyToMinor(dollars) ?? undefined) : undefined,
        ]),
      );
      const summary = await service.importExternalTickets(
        event.id,
        "posh",
        withTicketPrices(preview.rows, priceMinor),
        `posh:${preview.fileName}`,
      );
      showToast(
        `Posh: ${summary.added} added, ${summary.updated} updated, ${summary.unchanged} unchanged.`,
      );
      setPreview(null);
      await onImported();
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't save the guest list.");
    } finally {
      setBusy(false);
    }
  };

  const loadCapture = async () => {
    try {
      setCapture(await service.getPoshCapture());
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't load the capture address.");
    }
  };

  const people = preview?.rows.reduce((sum, row) => sum + row.admissions, 0) ?? 0;

  return (
    <div className={card}>
      <div className="flex items-center gap-2">
        <PlatformBadge platform="posh" />
        <p className="text-[14px] font-bold text-white">Posh guest list</p>
        <HelpButton title="Importing a Posh guest list">
          <p>
            Export the event's guest list from Posh as CSV and upload it here. Posh exports do not
            include ticket codes, so door staff find guests by name, email or order number.
          </p>
          <p>Uploading the latest file again updates existing guests without duplicating them.</p>
        </HelpButton>
      </div>
      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-[#1B1E27] px-3 py-2 text-[12px] font-semibold text-white">
        <Upload size={14} /> Upload Posh CSV
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void readFile(file);
          }}
        />
      </label>
      {preview && (
        <div className="mt-3 space-y-2 rounded-xl border border-white/[0.08] bg-black/40 p-3">
          {preview.missing.length > 0 ? (
            <p role="alert" className="text-[12px] text-red-200">
              This file is missing {preview.missing.join(", ")}. Export the guest list (not the
              sales report) from Posh.
            </p>
          ) : (
            <>
              <p className="text-[12px] text-white">
                {preview.rows.length} orders · {people} people from {preview.fileName}
              </p>
              <div className="max-h-48 overflow-y-auto divide-y divide-white/[0.06] text-[12px]">
                {preview.rows.slice(0, 50).map((row) => (
                  <div key={row.externalAttendeeRef} className="flex justify-between gap-3 py-1.5">
                    <span className="truncate text-white/80">{row.holderName}</span>
                    <span className="shrink-0 text-white/45">
                      {row.externalOrderRef} · {row.admissions}{" "}
                      {row.admissions === 1 ? "ticket" : "tickets"}
                      {row.status !== "valid" ? ` · ${row.status}` : ""}
                    </span>
                  </div>
                ))}
              </div>
              {preview.rows.length > 50 && (
                <p className="text-[11px] text-white/35">…and {preview.rows.length - 50} more.</p>
              )}
              {preview.ticketTypes.length > 0 && (
                <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                  <div className="flex items-center gap-1">
                    <p className="text-[12px] font-semibold text-white/80">Price per ticket</p>
                    <HelpButton title="Why add ticket prices">
                      <p>
                        EventLink calculates each guest's spend as the ticket type price multiplied
                        by their ticket count. Orders that already include a total keep that total.
                      </p>
                    </HelpButton>
                  </div>
                  {preview.ticketTypes.map((t) => (
                    <label
                      key={t.name}
                      className="flex items-center justify-between gap-3 text-[12px]"
                    >
                      <span className="truncate text-white/80">
                        {t.name || "No ticket type"}{" "}
                        <span className="text-white/40">
                          · {t.tickets} {t.tickets === 1 ? "ticket" : "tickets"}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-white/60">
                        $
                        <input
                          aria-label={`Price for ${t.name || "no ticket type"}`}
                          inputMode="decimal"
                          value={prices[t.name] ?? ""}
                          onChange={(e) => setPrices({ ...prices, [t.name]: e.target.value })}
                          placeholder="0.00"
                          className="co-input w-24 py-1.5 text-[12px]"
                        />
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
          {preview.warnings.slice(0, 5).map((warning) => (
            <p key={warning} className="text-[11px] text-amber-200/80">
              {warning}
            </p>
          ))}
          <div className="flex gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !preview.rows.length}
              onClick={save}
            >
              Save guest list
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <div className="mt-4 border-t border-white/[0.06] pt-3">
        <div className="flex items-center gap-1">
          <p className="text-[12px] font-semibold text-white/70">Posh webhook (optional)</p>
          <HelpButton title="Setting up the Posh webhook">
            <p>
              Paste the capture address into Posh › Settings › Webhooks and turn on “New order.”
              EventLink records only the payload Posh sends so you can verify whether ticket codes
              are included.
            </p>
          </HelpButton>
        </div>
        {capture ? (
          <div className="mt-2 space-y-2">
            <input
              readOnly
              value={capture.url}
              aria-label="Posh capture address"
              className="co-input font-mono text-[11px]"
              onFocus={(e) => e.target.select()}
            />
            <p className="text-[11px] text-white/45">
              {capture.captures[0]
                ? `Last received ${when(capture.captures[0].receivedAt)}.`
                : "Nothing received yet."}
            </p>
            {capture.captures[0] && (
              <>
                <Button variant="ghost" size="sm" onClick={() => setShowPayload((v) => !v)}>
                  {showPayload ? "Hide" : "View"} last payload
                </Button>
                {showPayload && (
                  <pre className="max-h-60 overflow-auto rounded-lg bg-black/60 p-2 text-[10px] text-white/70">
                    {JSON.stringify(capture.captures[0].payload, null, 2)}
                  </pre>
                )}
              </>
            )}
          </div>
        ) : (
          <Button variant="ghost" size="sm" className="mt-2" onClick={loadCapture}>
            Show capture address
          </Button>
        )}
      </div>
    </div>
  );
}

function ImportedGuests({
  guests,
  onEvidence,
}: {
  guests: ExternalTicket[];
  onEvidence: (target: { externalTicketId: string }) => void;
}) {
  const [query, setQuery] = useState("");
  const shown = guests.filter((g) =>
    [g.holderName, g.email, g.orderRef].some((value) =>
      value.toLowerCase().includes(query.toLowerCase()),
    ),
  );
  return (
    <div className={card}>
      <p className="text-[14px] font-bold text-white">Imported guests ({guests.length})</p>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search name, email or order…"
        className="co-input mt-2 text-[13px]"
      />
      <div className="mt-2 max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
        {shown.slice(0, 200).map((g) => (
          <div key={g.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <PlatformBadge platform={g.platform} />
                <p className="truncate text-[13px] font-semibold text-white">{g.holderName}</p>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-white/40">
                {g.orderRef} ·{" "}
                {g.status === "valid" ? admissionsLabel(g.admitted, g.admissions) : g.status}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onEvidence({ externalTicketId: g.id })}
              className="shrink-0 text-[11px] font-semibold text-[#F5A524]"
            >
              Evidence
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScanLogCard({
  event,
  log,
  onRefresh,
  onEvidence,
}: {
  event: Event;
  log: ScanLogEntry[];
  onRefresh: () => Promise<void>;
  onEvidence: (target: { ticketId?: string; externalTicketId?: string }) => void;
}) {
  const [filter, setFilter] = useState<ScanLogFilter>({ platform: "all", result: "all" });
  const shown = useMemo(() => filterScanLog(log, filter), [log, filter]);
  const fileBase = `scan-log-${(event.name || "event")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)}`;

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[14px] font-bold text-white">Scan log</p>
        <div className="flex flex-wrap gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void onRefresh()}
            aria-label="Refresh scan log"
          >
            <RefreshCw size={14} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!shown.length}
            onClick={() =>
              downloadBlob(
                new Blob([toCsv(scanLogTable(shown))], { type: "text/csv;charset=utf-8" }),
                `${fileBase}.csv`,
              )
            }
          >
            <Download size={14} /> CSV
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!shown.length}
            onClick={() =>
              downloadBlob(
                xlsx([{ name: "Scan log", rows: scanLogTable(shown) }]),
                `${fileBase}.xlsx`,
              )
            }
          >
            <Download size={14} /> Excel
          </Button>
        </div>
      </div>
      <div className="posh-tab-bar mt-2">
        {(["all", "eventlink", "eventbrite", "posh", "unknown"] as const).map((platform) => (
          <button
            key={platform}
            type="button"
            onClick={() => setFilter((f) => ({ ...f, platform }))}
            className={filter.platform === platform ? "is-active" : ""}
          >
            {platform === "all"
              ? "All"
              : platform === "unknown"
                ? "Unknown codes"
                : platform === "eventlink"
                  ? "EventLink"
                  : platform === "eventbrite"
                    ? "Eventbrite"
                    : "Posh"}
          </button>
        ))}
      </div>
      <div className="posh-tab-bar mt-1">
        {(["all", "admitted", "refused"] as const).map((result) => (
          <button
            key={result}
            type="button"
            onClick={() => setFilter((f) => ({ ...f, result }))}
            className={filter.result === result ? "is-active" : ""}
          >
            {result === "all" ? "Every scan" : result === "admitted" ? "Admitted" : "Refused"}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-[12px] text-white/35">No scans yet.</p>
      ) : (
        <div className="mt-2 max-h-96 overflow-auto">
          <table className="w-full min-w-[640px] text-left text-[12px]">
            <thead className="text-white/40">
              <tr>
                <th className="py-1.5 pr-3 font-semibold">Time</th>
                <th className="py-1.5 pr-3 font-semibold">Platform</th>
                <th className="py-1.5 pr-3 font-semibold">Result</th>
                <th className="py-1.5 pr-3 font-semibold">Guest / code</th>
                <th className="py-1.5 pr-3 font-semibold">Order</th>
                <th className="py-1.5 pr-3 font-semibold">Staff · device</th>
                <th className="py-1.5 font-semibold" />
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-white/80">
              {shown.map((entry) => (
                <tr key={entry.id}>
                  <td className="whitespace-nowrap py-1.5 pr-3 tabular-nums">
                    {when(entry.occurredAt)}
                  </td>
                  <td className="py-1.5 pr-3">
                    <PlatformBadge platform={entry.platform} />
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-3">
                    {entry.action === "reversal" ? "Undone" : RESULT_LABEL[entry.result]}
                    {entry.method === "manual" ? " · by name" : ""}
                    {entry.offline ? " · offline" : ""}
                  </td>
                  <td
                    className="max-w-[180px] truncate py-1.5 pr-3"
                    title={entry.code || entry.holderName}
                  >
                    {entry.holderName || entry.code || "—"}
                  </td>
                  <td className="max-w-[120px] truncate py-1.5 pr-3">{entry.orderRef || "—"}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-white/50">
                    {entry.staff}
                    {entry.device ? ` · ${entry.device}` : ""}
                  </td>
                  <td className="py-1.5 text-right">
                    {(entry.ticketId || entry.externalTicketId) && (
                      <button
                        type="button"
                        aria-label="Evidence sheet"
                        title="Evidence sheet"
                        onClick={() =>
                          onEvidence(
                            entry.externalTicketId
                              ? { externalTicketId: entry.externalTicketId }
                              : { ticketId: entry.ticketId! },
                          )
                        }
                        className="text-[#F5A524]"
                      >
                        <FileText size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** A one-page record of a ticket or order and every scan of it, to print or save as PDF. */
export function EvidenceSheet({
  evidence,
  onClose,
}: {
  evidence: OrderEvidence;
  onClose: () => void;
}) {
  const money = (cents?: number) =>
    cents === undefined
      ? ""
      : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Evidence sheet"
      className="evidence-sheet fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 print:static print:bg-white print:p-0"
    >
      <div className="mx-auto max-w-2xl rounded-2xl bg-white p-6 text-[13px] text-black print:max-w-none print:rounded-none">
        <div className="flex items-start justify-between gap-3 print:hidden">
          <Button variant="primary" size="sm" onClick={() => window.print()}>
            <Printer size={14} /> Print / Save as PDF
          </Button>
          <button type="button" aria-label="Close" onClick={onClose} className="text-black/60">
            <X size={18} />
          </button>
        </div>
        <h2 className="mt-4 text-[18px] font-bold">Admission record</h2>
        <p className="text-black/60">
          {evidence.event?.name}
          {evidence.event?.date ? ` · ${evidence.event.date}` : ""}
          {evidence.event?.venue ? ` · ${evidence.event.venue}` : ""}
        </p>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-black/50">Sold on</dt>
          <dd>
            {
              {
                eventlink: "EventLink",
                eventbrite: "Eventbrite",
                posh: "Posh",
                unknown: "Unknown",
              }[evidence.platform]
            }
          </dd>
          <dt className="text-black/50">Order number</dt>
          <dd className="break-all">{evidence.orderRef || "—"}</dd>
          <dt className="text-black/50">Name</dt>
          <dd>{evidence.holderName || "—"}</dd>
          <dt className="text-black/50">Email</dt>
          <dd className="break-all">{evidence.email || "—"}</dd>
          {evidence.ticketType && (
            <>
              <dt className="text-black/50">Ticket type</dt>
              <dd>{evidence.ticketType}</dd>
            </>
          )}
          <dt className="text-black/50">Admits</dt>
          <dd>{evidence.admissions}</dd>
          <dt className="text-black/50">Status</dt>
          <dd>{evidence.status}</dd>
          {evidence.purchasedAt && (
            <>
              <dt className="text-black/50">Purchased</dt>
              <dd>{when(evidence.purchasedAt)}</dd>
            </>
          )}
          {evidence.totalMinor !== undefined && (
            <>
              <dt className="text-black/50">Order total</dt>
              <dd>{money(evidence.totalMinor)}</dd>
            </>
          )}
        </dl>
        <h3 className="mt-5 font-bold">Door scans</h3>
        {evidence.scans.length === 0 ? (
          <p className="text-black/60">Never scanned.</p>
        ) : (
          <table className="mt-1 w-full text-left">
            <thead className="text-black/50">
              <tr>
                <th className="py-1 pr-2 font-semibold">Time</th>
                <th className="py-1 pr-2 font-semibold">Result</th>
                <th className="py-1 pr-2 font-semibold">How</th>
                <th className="py-1 pr-2 font-semibold">Staff</th>
                <th className="py-1 font-semibold">Device</th>
              </tr>
            </thead>
            <tbody>
              {evidence.scans.map((scan, index) => (
                <tr key={index} className="border-t border-black/10">
                  <td className="py-1 pr-2 tabular-nums">{when(scan.occurredAt)}</td>
                  <td className="py-1 pr-2">
                    {scan.action === "reversal" ? "Undone" : RESULT_LABEL[scan.result]}
                  </td>
                  <td className="py-1 pr-2">
                    {scan.method === "manual" ? "By name" : "Scanned"}
                    {scan.offline ? " (offline)" : ""}
                  </td>
                  <td className="py-1 pr-2">{scan.staff}</td>
                  <td className="py-1">{scan.device}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-5 text-[11px] text-black/50">
          From EventLink's scan log. Times are when each scan happened on the door device.
        </p>
      </div>
    </div>,
    document.body,
  );
}
