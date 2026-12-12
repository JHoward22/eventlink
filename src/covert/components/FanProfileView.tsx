import React, { useCallback, useEffect, useState } from "react";
import { Check, GitMerge, MessageSquare, X } from "lucide-react";
import type { FanProfile, FanStage } from "../types";
import { getTicketingService } from "../services";
import { Button, Card, MobileHeader, MobileScreen } from "./MobileShell";
import { PlatformBadge } from "./PlatformBadge";
import {
  CONSENT_LABEL,
  isEmailable,
  isTextable,
  SOURCE_LABEL,
  STAGE_LABEL,
  totalSpentMinor,
} from "../fanFilter";
import { formatDateTime, formatEventDate } from "../dates";
import { hapticFeedback } from "../haptics";

const money = (minor: number) =>
  `$${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const SOURCE_TEXT: Record<string, string> = {
  checkout: "at checkout",
  sms_start: "by replying START",
  sms_stop: "by replying STOP",
  unsubscribe_link: "with the unsubscribe link",
  staff: "by your team",
};

function consentHistory(entry: FanProfile["consents"][number]) {
  const what =
    entry.state === "granted" ? "Opted in" : entry.state === "denied" ? "Said no" : "Turned off";
  return `${entry.channel === "sms" ? "Texts" : "Email"}: ${what} ${SOURCE_TEXT[entry.source] || ""}`.trim();
}

function Switch({
  on,
  label,
  disabled,
  onChange,
}: {
  on: boolean;
  label: string;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`h-5 w-10 shrink-0 rounded-full p-0.5 transition-colors disabled:opacity-40 ${on ? "bg-[#34D399]" : "bg-[#2B2F3C]"}`}
    >
      <div
        className={`h-4 w-4 rounded-full bg-[#0B0C10] transition-transform ${on ? "translate-x-5" : "translate-x-0"}`}
      />
    </button>
  );
}

/** One fan, across EventLink, the door, Eventbrite and Posh. */
export function FanProfileView({
  fanId,
  onBack,
  onMessage,
  onMerged,
  showToast,
}: {
  fanId: string;
  onBack: () => void;
  /** Opens Campaigns › New to this fan. */
  onMessage: (fanId: string, name: string) => void;
  /** After a merge the merged record is gone; the list should reload. */
  onMerged?: () => void;
  showToast: (message: string) => void;
}) {
  const service = getTicketingService();
  const [fan, setFan] = useState<FanProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"events" | "orders" | "imported" | "details">("events");
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState<FanProfile["suggestions"][number] | null>(null);
  const [stage, setStage] = useState<FanStage>("ticket_buyer");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [notes, setNotes] = useState("");
  const [table, setTable] = useState("");

  const show = useCallback((profile: FanProfile) => {
    setFan(profile);
    setStage(profile.stage);
    setTags(profile.tags);
    setNotes(profile.notes);
    setTable(profile.tableNumber || "");
  }, []);

  useEffect(() => {
    let active = true;
    setFan(null);
    service
      .getFanProfile(fanId)
      .then((profile) => active && show(profile))
      .catch(
        (cause) =>
          active && setError(cause instanceof Error ? cause.message : "Couldn't open this fan."),
      );
    return () => {
      active = false;
    };
  }, [service, fanId, show]);

  const run = async (work: () => Promise<FanProfile>, done: string) => {
    setBusy(true);
    try {
      show(await work());
      hapticFeedback("success");
      showToast(done);
    } catch (cause) {
      hapticFeedback("error");
      showToast(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (!fan) {
    return (
      <MobileScreen header={<MobileHeader title="Fan" onBack={onBack} />}>
        <p
          className={`py-12 text-center text-[13px] ${error ? "text-red-200" : "text-[#8C92A0]"}`}
          role={error ? "alert" : undefined}
        >
          {error || "Loading…"}
        </p>
      </MobileScreen>
    );
  }

  const name = fan.name || fan.email || fan.phone || "Guest";
  const dirty =
    stage !== fan.stage ||
    notes !== fan.notes ||
    table !== (fan.tableNumber || "") ||
    tags.join("\u0000") !== fan.tags.join("\u0000");

  return (
    <MobileScreen
      header={
        <MobileHeader
          title={name}
          subtitle={`${STAGE_LABEL[fan.stage]}${fan.firstSource ? ` · first from ${SOURCE_LABEL[fan.firstSource]}` : ""}`}
          onBack={onBack}
        />
      }
    >
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="flex flex-wrap gap-1.5">
            {fan.platforms.map((p) => (
              <PlatformBadge key={p} platform={p} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.07]">
            {[
              { label: "Total spent", value: money(totalSpentMinor(fan)), gold: true },
              { label: "Events", value: String(fan.eventsCount) },
              { label: "Came", value: String(fan.attendedCount) },
              { label: "No-shows", value: String(fan.noShowCount) },
            ].map((tile) => (
              <div key={tile.label} className="bg-[#13151B] p-3.5">
                <p className="text-[11px] text-[#8C92A0]">{tile.label}</p>
                <p
                  className={`mt-0.5 text-xl font-bold tabular-nums ${tile.gold ? "text-[#F5A524]" : "text-[#F0F1F5]"}`}
                >
                  {tile.value}
                </p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-[#8C92A0]">
            EventLink {money(fan.eventLinkSpentMinor)} · Eventbrite and Posh{" "}
            {money(fan.otherSpentMinor)}
            {fan.firstLinkName ? ` · came through the "${fan.firstLinkName}" link` : ""}
          </p>

          <Button variant="primary" className="w-full" onClick={() => onMessage(fan.id, name)}>
            <MessageSquare size={16} /> Message {name.split(" ")[0]}
          </Button>

          <Card className="space-y-3 text-[13px]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8C92A0]">
              Contact
            </p>
            {fan.identifiers.length === 0 && (
              <p className="text-[#8C92A0]">No email or phone on file.</p>
            )}
            {fan.identifiers.map((id) => (
              <div key={`${id.kind}:${id.value}`} className="flex justify-between gap-3">
                <span className="text-[#8C92A0]">{id.kind === "email" ? "Email" : "Phone"}</span>
                <span className="truncate tabular-nums text-[#F0F1F5]">{id.value}</span>
              </div>
            ))}
          </Card>

          <Card className="space-y-3 text-[13px]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8C92A0]">
              Marketing
            </p>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[#F0F1F5]">Email</p>
                <p className="text-[11px] text-[#8C92A0]">{CONSENT_LABEL[fan.emailState]}</p>
              </div>
              <Switch
                label="Marketing email"
                on={isEmailable(fan)}
                disabled={busy || !fan.email}
                onChange={(next) =>
                  void run(
                    () => service.setFanConsent(fan.id, "email", next ? "granted" : "revoked"),
                    next ? "Marketing email turned on." : "Marketing email turned off.",
                  )
                }
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[#F0F1F5]">Texts</p>
                <p className="text-[11px] text-[#8C92A0]">
                  {isTextable(fan)
                    ? CONSENT_LABEL[fan.smsState]
                    : `${CONSENT_LABEL[fan.smsState]}. Only the fan can opt in: "Text me" at checkout or reply START.`}
                </p>
              </div>
              <Switch
                label="Marketing texts"
                on={isTextable(fan)}
                disabled={busy || !isTextable(fan)}
                onChange={() =>
                  void run(
                    () => service.setFanConsent(fan.id, "sms", "revoked"),
                    "Texts turned off.",
                  )
                }
              />
            </div>
            {fan.consents.length > 0 && (
              <ul className="space-y-1 border-t border-white/[0.06] pt-2 text-[11px] text-[#8C92A0]">
                {fan.consents.slice(0, 5).map((entry, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span>{consentHistory(entry)}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatDateTime(entry.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {fan.suggestions.length > 0 && (
            <Card className="space-y-2 border-[#F5A524]/25">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F5A524]">
                Possibly the same person
              </p>
              {fan.suggestions.map((s) => (
                <div key={s.fanId} className="flex items-center justify-between gap-3 text-[12px]">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#F0F1F5]">{s.name || "Guest"}</p>
                    <p className="truncate text-[#8C92A0]">
                      {s.reason === "same_phone" ? "Same phone" : "Same name"} ·{" "}
                      {[s.email, s.phone].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => setMerging(s)}
                  >
                    <GitMerge size={14} /> Merge
                  </Button>
                </div>
              ))}
            </Card>
          )}
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="posh-tab-bar" role="tablist" aria-label="Fan record">
            {(
              [
                { id: "events", label: `Events (${fan.events.length})` },
                { id: "orders", label: `EventLink orders (${fan.orders.length})` },
                { id: "imported", label: `Eventbrite & Posh (${fan.imported.length})` },
                { id: "details", label: "Tags & notes" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={tab === t.id ? "is-active" : ""}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "events" && (
            <div className="space-y-2">
              {fan.events.length === 0 && (
                <Card className="py-8 text-center text-sm text-[#8C92A0]">No events yet.</Card>
              )}
              {fan.events.map((e) => (
                <Card key={e.eventId} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-[14px] font-bold text-[#F0F1F5]">
                        {e.name || "Event"}
                      </p>
                      {e.platforms.map((p) => (
                        <PlatformBadge key={p} platform={p} />
                      ))}
                    </div>
                    <p className="mt-0.5 text-[12px] tabular-nums text-[#8C92A0]">
                      {e.date ? formatEventDate(e.date) : ""} · {e.tickets}{" "}
                      {e.tickets === 1 ? "ticket" : "tickets"} ·{" "}
                      {e.attended ? "Came" : "Not scanned in"}
                    </p>
                  </div>
                  <p className="shrink-0 text-[14px] font-bold tabular-nums text-[#F5A524]">
                    {money(e.spentMinor)}
                  </p>
                </Card>
              ))}
            </div>
          )}

          {tab === "orders" && (
            <div className="space-y-2">
              {fan.orders.length === 0 && (
                <Card className="py-8 text-center text-sm text-[#8C92A0]">
                  No EventLink orders.
                </Card>
              )}
              {fan.orders.map((o) => (
                <Card key={o.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-[#F0F1F5]">
                      {o.eventName || "Event"}
                    </p>
                    <p className="mt-0.5 text-[12px] text-[#8C92A0]">
                      {formatDateTime(o.createdAt)} ·{" "}
                      {o.channel === "online" ? "Online" : o.channel === "comp" ? "Comp" : "Door"} ·{" "}
                      {o.status.replace(/_/g, " ")}
                      {o.linkName ? ` · via ${o.linkName}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-[14px] font-bold tabular-nums text-[#F5A524]">
                    {money(o.totalMinor - o.refundedMinor)}
                  </p>
                </Card>
              ))}
            </div>
          )}

          {tab === "imported" && (
            <div className="space-y-2">
              {fan.imported.length === 0 && (
                <Card className="py-8 text-center text-sm text-[#8C92A0]">
                  Nothing imported from Eventbrite or Posh.
                </Card>
              )}
              {fan.imported.map((x) => (
                <Card key={x.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <PlatformBadge platform={x.platform} />
                      <p className="truncate text-[14px] font-semibold text-[#F0F1F5]">
                        {x.eventName || "Event"}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#8C92A0]">
                      Order {x.orderRef || "—"} · {x.admitted} of {x.admissions} let in
                      {x.status !== "valid" ? ` · ${x.status}` : ""}
                    </p>
                  </div>
                  <p className="shrink-0 text-[14px] font-bold tabular-nums text-[#F5A524]">
                    {x.amountMinor !== undefined ? money(x.amountMinor) : "—"}
                  </p>
                </Card>
              ))}
            </div>
          )}

          {tab === "details" && (
            <Card className="space-y-3">
              <label className="block text-[11px] font-semibold text-[#8C92A0]">
                Stage
                <select
                  value={stage}
                  onChange={(e) => setStage(e.target.value as FanStage)}
                  className="co-input mt-1 py-2.5 text-[13px]"
                >
                  {(Object.keys(STAGE_LABEL) as FanStage[]).map((s) => (
                    <option key={s} value={s}>
                      {STAGE_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <p className="text-[11px] font-semibold text-[#8C92A0]">Tags</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="flex items-center gap-1 rounded-lg border border-[#F5A524]/40 bg-[#F5A524]/12 px-2 py-1 text-[12px] text-[#F5A524]"
                    >
                      <Check size={12} /> {tag}
                      <button
                        type="button"
                        aria-label={`Remove ${tag}`}
                        onClick={() => setTags(tags.filter((t) => t !== tag))}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && tagInput.trim()) {
                        setTags([...new Set([...tags, tagInput.trim()])]);
                        setTagInput("");
                      }
                    }}
                    placeholder="Add a tag"
                    aria-label="Add a tag"
                    className="co-input flex-1 py-2 text-[13px]"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!tagInput.trim()}
                    onClick={() => {
                      setTags([...new Set([...tags, tagInput.trim()])]);
                      setTagInput("");
                    }}
                  >
                    Add
                  </Button>
                </div>
              </div>
              <input
                value={table}
                onChange={(e) => setTable(e.target.value)}
                placeholder="Table or seat (optional)"
                aria-label="Table or seat"
                className="co-input py-2.5 text-[13px]"
              />
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Notes for your team"
                aria-label="Notes"
                className="co-input resize-none text-[13px]"
              />
              <Button
                variant="primary"
                disabled={busy || !dirty}
                onClick={() =>
                  void run(
                    () =>
                      service.saveFanDetails({
                        id: fan.id,
                        version: fan.version,
                        stage,
                        tags,
                        notes,
                        ...(table.trim() ? { tableNumber: table.trim() } : {}),
                      }),
                    "Saved.",
                  )
                }
              >
                Save
              </Button>
            </Card>
          )}
        </div>
      </div>

      {merging && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Merge fans"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 md:items-center md:p-4"
        >
          <div className="w-full max-w-md space-y-3 rounded-t-3xl border border-white/[0.1] bg-[#13151B] p-6 md:rounded-2xl">
            <h3 className="text-[16px] font-bold text-[#F0F1F5]">Merge into {name}?</h3>
            <p className="text-[13px] leading-5 text-[#C8CDD8]">
              {merging.name || "The other record"}'s orders, tickets, imported guests, emails,
              phones, consent and tags move to {name}, and the other record is removed. This can't
              be undone.
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setMerging(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={busy}
                onClick={() => {
                  const other = merging;
                  setMerging(null);
                  void run(() => service.mergeFans(fan.id, other.fanId), "Merged.").then(() =>
                    onMerged?.(),
                  );
                }}
              >
                Merge
              </Button>
            </div>
          </div>
        </div>
      )}
    </MobileScreen>
  );
}
