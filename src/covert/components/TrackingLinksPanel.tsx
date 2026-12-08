import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Archive, Check, Copy, Download, Link2, Pencil, QrCode, RotateCcw, X } from "lucide-react";
import type { Event, EventLink } from "../types";
import { getTicketingService } from "../services";
import { trackingLinkUrl } from "../trackingRef";
import { downloadBlob } from "../exportFiles";
import { hapticFeedback } from "../haptics";
import { HelpButton } from "./HelpButton";

const money = (value: number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value || 0);

/** A link's address, with UTM tags for Google Analytics or Meta when it has them. */
export function linkUrl(event: Event, link: Pick<EventLink, "code" | "utmSource" | "utmMedium" | "utmCampaign">, origin = window.location.origin) {
  const url = new URL(trackingLinkUrl(origin, event, link.code));
  if (link.utmSource) url.searchParams.set("utm_source", link.utmSource);
  if (link.utmMedium) url.searchParams.set("utm_medium", link.utmMedium);
  if (link.utmCampaign) url.searchParams.set("utm_campaign", link.utmCampaign);
  return url.toString();
}

const conversion = (link: EventLink) => (link.visits > 0 ? Math.round((link.orders / link.visits) * 100) : null);

/**
 * Marketing › Tracking links: a link per place you promote the event (Instagram bio, a flyer's QR
 * code, each promoter). Anyone who opens the ticket page through one, and anything they buy, is
 * credited to it, so you can see which promotion actually sells tickets.
 */
export function TrackingLinksPanel({ event }: { event: Event }) {
  const service = getTicketingService();
  const [links, setLinks] = useState<EventLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [utm, setUtm] = useState({ utmSource: "", utmMedium: "", utmCampaign: "" });
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    let alive = true;
    service
      .listEventLinks(event.id)
      .then((found) => alive && setLinks(found))
      .catch((cause) => alive && setError(cause instanceof Error ? cause.message : "Tracking links couldn't load."));
    return () => {
      alive = false;
    };
  }, [service, event.id]);

  const save = async (task: () => Promise<EventLink[]>, done: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setLinks(await task());
      setNotice(done);
      hapticFeedback("success");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That didn't save. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    const ok = await save(
      () => service.saveEventLink(event.id, { name: name.trim(), ...(code.trim() ? { code: code.trim() } : {}), ...utm }),
      `Link “${name.trim()}” created. Copy it and share it.`,
    );
    if (ok) {
      setName("");
      setCode("");
      setUtm({ utmSource: "", utmMedium: "", utmCampaign: "" });
      setMore(false);
    }
  };

  const active = (links || []).filter((l) => !l.archivedAt);
  const archived = (links || []).filter((l) => l.archivedAt);
  const totals = active.concat(archived).reduce(
    (sum, l) => ({ visits: sum.visits + l.visits, orders: sum.orders + l.orders, sales: sum.sales + l.sales }),
    { visits: 0, orders: 0, sales: 0 },
  );

  return (
    <div className="space-y-4">
      <HelpButton title="Tracking links" label="How tracking links work">
        <p>Make a link for each place you promote this event: your Instagram bio, a flyer’s QR code, each promoter.</p>
        <p>Anyone who opens the ticket page through a link is counted as a visit for it, and anything they buy within 7 days counts as its order and sales.</p>
        <p>The code can’t change after you create the link, so printed QR codes keep working. UTM tags are optional, for Google Analytics or Meta.</p>
        <p>Archive a link to stop it counting new visits; its results stay.</p>
      </HelpButton>

      <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4">
        <p className="text-[14px] font-bold text-white">New tracking link</p>
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-white/50">Name</span>
          <input
            className="co-input"
            name="link-name"
            value={name}
            maxLength={80}
            placeholder="Instagram bio, Flyer QR, Promoter: Mike"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && name.trim() && !busy && void create()}
          />
        </label>
        {more ? (
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-[12px] font-medium text-white/50">Custom code (optional, can't change later)</span>
              <input className="co-input" name="link-code" value={code} maxLength={40} placeholder="mike"
                onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} />
            </label>
            {(["utmSource", "utmMedium", "utmCampaign"] as const).map((field) => (
              <label key={field} className="block space-y-1">
                <span className="text-[12px] font-medium text-white/50">
                  {field === "utmSource" ? "UTM source" : field === "utmMedium" ? "UTM medium" : "UTM campaign"}
                </span>
                <input className="co-input" name={field} value={utm[field]} maxLength={100}
                  placeholder={field === "utmSource" ? "instagram" : field === "utmMedium" ? "social" : "spring-drop"}
                  onChange={(e) => setUtm((u) => ({ ...u, [field]: e.target.value }))} />
              </label>
            ))}
          </div>
        ) : (
          <button type="button" onClick={() => setMore(true)} className="text-[12px] font-semibold text-white/50 hover:text-white">
            + Custom code and UTM tags (optional)
          </button>
        )}
        <button type="button" disabled={busy || !name.trim()} onClick={() => void create()}
          className="flex min-h-10 items-center gap-1.5 rounded-[10px] co-press bg-[#F5A524] px-4 text-[13px] font-bold text-black disabled:opacity-40">
          <Link2 size={15} /> {busy ? "Saving…" : "Create link"}
        </button>
      </div>

      {notice && <p className="flex items-center gap-1.5 text-[12px] text-emerald-300" role="status"><Check size={14} /> {notice}</p>}
      {error && <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">{error}</p>}

      {links === null && !error && <p className="text-[12px] text-white/40">Loading links…</p>}

      {links && links.length > 0 && (
        <p className="text-[12px] text-white/50">
          From links: <span className="font-semibold text-white">{totals.visits}</span> visits ·{" "}
          <span className="font-semibold text-white">{totals.orders}</span> orders ·{" "}
          <span className="font-semibold text-white">{money(totals.sales)}</span> in ticket sales
        </p>
      )}

      {links && active.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-6 text-center text-[12px] text-white/45">
          No links yet. Create one above, then share it or print its QR code.
        </div>
      )}

      {active.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
          {active.map((link) => (
            <LinkRow key={link.id} event={event} link={link} busy={busy}
              onRename={(next) => save(() => service.saveEventLink(event.id, { id: link.id, name: next }), "Renamed.")}
              onArchive={() => save(() => service.saveEventLink(event.id, { id: link.id, name: link.name, archived: true }),
                "Archived. The link stops counting new visits; its results stay.")}
              onCopied={() => setNotice("Link copied.")} />
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <div className="space-y-2">
          <button type="button" onClick={() => setShowArchived((v) => !v)} className="text-[12px] font-semibold text-white/50 hover:text-white">
            {showArchived ? "Hide" : "Show"} archived links · {archived.length}
          </button>
          {showArchived && (
            <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111] opacity-80">
              {archived.map((link) => (
                <LinkRow key={link.id} event={event} link={link} busy={busy} archived
                  onRename={(next) => save(() => service.saveEventLink(event.id, { id: link.id, name: next }), "Renamed.")}
                  onArchive={() => save(() => service.saveEventLink(event.id, { id: link.id, name: link.name, archived: false }), "Restored.")}
                  onCopied={() => setNotice("Link copied.")} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function LinkRow({ event, link, busy, archived = false, onRename, onArchive, onCopied }: {
  event: Event; link: EventLink; busy: boolean; archived?: boolean;
  onRename: (name: string) => Promise<boolean>; onArchive: () => void; onCopied: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(link.name);
  const [qr, setQr] = useState<string | null>(null);
  const url = linkUrl(event, link);
  const rate = conversion(link);

  const showQr = async () => {
    if (qr) {
      setQr(null);
      return;
    }
    setQr(await QRCode.toDataURL(url, { width: 480, margin: 2, color: { dark: "#000000", light: "#FFFFFF" } }));
  };
  const downloadQr = async () => {
    const data = qr || (await QRCode.toDataURL(url, { width: 960, margin: 2 }));
    const blob = await (await fetch(data)).blob();
    downloadBlob(blob, `${event.publicSlug || event.id}-${link.code}-qr.png`);
  };

  return (
    <div className="space-y-2 border-b border-white/[0.05] px-4 py-3 last:border-b-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {editing ? (
            <div className="flex gap-2">
              <input className="co-input min-h-9 py-1.5 text-[13px]" aria-label="Link name" value={draft} maxLength={80}
                onChange={(e) => setDraft(e.target.value)} />
              <button type="button" aria-label="Save name" disabled={busy || !draft.trim()}
                onClick={async () => { if (await onRename(draft.trim())) setEditing(false); }}
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#F5A524] text-black disabled:opacity-40"><Check size={15} /></button>
              <button type="button" aria-label="Cancel" onClick={() => { setEditing(false); setDraft(link.name); }}
                className="grid size-9 shrink-0 place-items-center rounded-xl border border-white/10 text-white/60"><X size={15} /></button>
            </div>
          ) : (
            <p className="truncate text-[14px] font-semibold text-white">{link.name}</p>
          )}
          <p className="truncate font-mono text-[11px] text-white/40">{url.replace(/^https?:\/\//, "")}</p>
        </div>
      </div>
      <p className="text-[12px] tabular-nums text-white/60">
        <span className="font-semibold text-white">{link.visits}</span> visits ·{" "}
        <span className="font-semibold text-white">{link.orders}</span> orders · {link.tickets} tickets ·{" "}
        <span className="font-semibold text-white">{money(link.sales)}</span>
        {rate != null ? ` · ${rate}% bought` : ""}
      </p>
      <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
        <RowButton icon={<Copy size={13} />} onClick={() => { void navigator.clipboard?.writeText(url); onCopied(); hapticFeedback("light"); }}>
          Copy link
        </RowButton>
        <RowButton icon={<QrCode size={13} />} onClick={() => void showQr()}>{qr ? "Hide QR" : "QR code"}</RowButton>
        {!editing && <RowButton icon={<Pencil size={13} />} onClick={() => setEditing(true)}>Rename</RowButton>}
        <RowButton icon={archived ? <RotateCcw size={13} /> : <Archive size={13} />} disabled={busy} onClick={onArchive}>
          {archived ? "Restore" : "Archive"}
        </RowButton>
      </div>
      {qr && (
        <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-3">
          <img src={qr} alt={`QR code for ${link.name}`} width={120} height={120} className="rounded-lg bg-white p-1" />
          <button type="button" onClick={() => void downloadQr()} className="flex items-center gap-1.5 text-[12px] font-semibold text-[#F5A524]">
            <Download size={13} /> Download for print
          </button>
        </div>
      )}
    </div>
  );
}

function RowButton({ children, icon, onClick, disabled }: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className="flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] co-press border border-white/10 px-3.5 text-[12px] font-semibold text-white/85 disabled:opacity-40">
      {icon} {children}
    </button>
  );
}
