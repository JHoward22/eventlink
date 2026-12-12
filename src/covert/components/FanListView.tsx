import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  ChevronRight,
  Download,
  MessageSquare,
  Save,
  Search,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { FanFilter, FanRow, FanSegment, FanSort } from "../types";
import { getTicketingService } from "../services";
import { Button, MobileHeader, MobileScreen } from "./MobileShell";
import { PlatformBadge } from "./PlatformBadge";
import {
  CONSENT_LABEL,
  fanExportTable,
  filterLabel,
  isEmailable,
  isTextable,
  SOURCE_LABEL,
  STAGE_LABEL,
  totalSpentMinor,
} from "../fanFilter";
import { downloadBlob, toCsv, xlsx } from "../exportFiles";
import { hapticFeedback } from "../haptics";

const PAGE = 100;
const money = (minor: number) =>
  `$${(minor / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

type Chip = { id: string; label: string; filter: FanFilter };

/** Ready-made segments (the brief's examples), then the organization's saved ones. */
const PRESETS: Chip[] = [
  { id: "all", label: "All", filter: {} },
  { id: "repeat", label: "3+ events", filter: { min_events: 3 } },
  { id: "noshow", label: "No-shows", filter: { no_show: true } },
  { id: "spent", label: "Spent over $X", filter: { min_spent_minor: 10000 } },
  { id: "eventlink", label: "EventLink", filter: { platforms: ["eventlink"] } },
  { id: "eventbrite", label: "Eventbrite", filter: { platforms: ["eventbrite"] } },
  { id: "posh", label: "Posh", filter: { platforms: ["posh"] } },
  { id: "textable", label: "Textable", filter: { textable: true } },
  { id: "emailable", label: "Emailable", filter: { emailable: true } },
  { id: "unsubscribed", label: "Unsubscribed", filter: { unsubscribed: true } },
];

function ConsentPill({ label, on }: { label: string; on: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        on ? "bg-[#34D399]/12 text-[#34D399]" : "bg-white/[0.05] text-white/40"
      }`}
    >
      {label}
    </span>
  );
}

/**
 * Fans: one person per organization across EventLink, the door, Eventbrite and Posh. Filters run on
 * the server, so segments, messaging and exports cover every fan, not just the ones on screen.
 */
export function FanListView({
  onSelectFan,
  onMessageFans,
  onMessageSegment,
  showToast,
  bottomNav,
  onBack,
}: {
  onSelectFan: (fanId: string) => void;
  /** Opens Campaigns › New to exactly these people. */
  onMessageFans: (fanIds: string[], label: string) => void;
  /** Opens Campaigns › New to everyone matching the segment (resolved when it sends). */
  onMessageSegment: (filter: FanFilter, label: string) => void;
  showToast: (message: string) => void;
  bottomNav?: React.ReactNode;
  onBack?: (() => void) | undefined;
}) {
  const service = getTicketingService();
  const [chipId, setChipId] = useState("all");
  const [filter, setFilter] = useState<FanFilter>({});
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<FanSort>("spent");
  const [rows, setRows] = useState<FanRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [segments, setSegments] = useState<FanSegment[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [tagInput, setTagInput] = useState<string | null>(null);
  const [saveName, setSaveName] = useState<string | null>(null);

  const effective = useMemo<FanFilter>(() => {
    const q = search.trim();
    return q ? { ...filter, search: q } : filter;
  }, [filter, search]);
  const key = JSON.stringify(effective) + sort;

  const load = useCallback(
    async (offset = 0) => {
      setLoading(true);
      try {
        const page = await service.queryFans(effective, { sort, limit: PAGE, offset });
        setRows((current) => (offset ? [...current, ...page.rows] : page.rows));
        setTotal(page.total);
        setError(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Couldn't load your fans.");
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [service, key],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void load(0), search ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  useEffect(() => {
    service
      .listSegments()
      .then(setSegments)
      .catch(() => setSegments([]));
  }, [service]);

  const chips: Chip[] = [
    ...PRESETS,
    ...segments.map((s) => ({ id: `segment:${s.id}`, label: s.name, filter: s.filter })),
  ];
  const savedSegment = chipId.startsWith("segment:")
    ? segments.find((s) => `segment:${s.id}` === chipId)
    : undefined;
  const label = savedSegment?.name || filterLabel(effective);

  const pick = (chip: Chip) => {
    hapticFeedback("light");
    setChipId(chip.id);
    setFilter(chip.filter);
    setSelected([]);
  };

  const exportAll = async (format: "csv" | "xlsx") => {
    setBusy(true);
    try {
      const all = await service.exportFans(effective, sort);
      const table = fanExportTable(all);
      const name = `fans-${new Date().toISOString().slice(0, 10)}`;
      if (format === "csv")
        downloadBlob(new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
      else downloadBlob(xlsx([{ name: "Fans", rows: table }]), `${name}.xlsx`);
      showToast(`Exported ${all.length} ${all.length === 1 ? "fan" : "fans"}.`);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't export.");
    } finally {
      setBusy(false);
    }
  };

  const saveSegment = async () => {
    if (!saveName?.trim()) return;
    setBusy(true);
    try {
      const saved = await service.saveSegment(saveName.trim(), effective);
      setSegments((list) => [saved, ...list.filter((s) => s.id !== saved.id)]);
      setChipId(`segment:${saved.id}`);
      setFilter(saved.filter);
      setSearch("");
      setSaveName(null);
      showToast(`Saved "${saved.name}". It's in Campaigns › Fan segment too.`);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't save the segment.");
    } finally {
      setBusy(false);
    }
  };

  const deleteSegment = async (segment: FanSegment) => {
    setBusy(true);
    try {
      await service.deleteSegment(segment.id);
      setSegments((list) => list.filter((s) => s.id !== segment.id));
      pick(PRESETS[0]!);
      showToast(`Deleted "${segment.name}".`);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't delete the segment.");
    } finally {
      setBusy(false);
    }
  };

  const tagSelected = async () => {
    const tag = tagInput?.trim();
    if (!tag || !selected.length) return;
    setBusy(true);
    let done = 0;
    try {
      for (const row of rows.filter((r) => selected.includes(r.id))) {
        if (row.tags.includes(tag)) continue;
        await service.saveFanDetails({
          id: row.id,
          version: row.version,
          stage: row.stage,
          tags: [...row.tags, tag],
          notes: row.notes,
          ...(row.tableNumber ? { tableNumber: row.tableNumber } : {}),
        });
        done += 1;
      }
      showToast(`Tagged ${done} ${done === 1 ? "fan" : "fans"} "${tag}".`);
      setTagInput(null);
      setSelected([]);
      await load(0);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't tag everyone.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) =>
    setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Fans"
          subtitle={`${total.toLocaleString()} ${total === 1 ? "person" : "people"} · every platform`}
          onBack={onBack}
          rightAction={
            <button
              type="button"
              onClick={() => {
                setSelectMode(!selectMode);
                setSelected([]);
              }}
              className={`min-h-[38px] rounded-lg border px-2.5 text-[11px] font-semibold ${
                selectMode
                  ? "border-[#F5A524]/60 bg-[#F5A524]/15 text-[#F5A524]"
                  : "border-white/[0.08] bg-[#171921] text-[#9499A6]"
              }`}
            >
              {selectMode ? "Done" : "Select"}
            </button>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <div className="space-y-4">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#676C7A]"
              size={16}
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone, city..."
              className="co-input py-2.5 pl-9 text-[13px]"
            />
          </div>
          <select
            aria-label="Sort fans"
            value={sort}
            onChange={(e) => setSort(e.target.value as FanSort)}
            className="co-input w-[128px] shrink-0 px-2.5 py-2.5 text-[12px]"
          >
            <option value="spent">Top spend</option>
            <option value="events">Most events</option>
            <option value="recent">Recent event</option>
            <option value="newest">Newest</option>
            <option value="name">A – Z</option>
          </select>
        </div>

        {/* Segments: one sideways row, never wrapping. */}
        <div className="posh-tab-bar posh-tab-bar-sub" role="tablist" aria-label="Segments">
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={chipId === chip.id}
              onClick={() => pick(chip)}
              className={chipId === chip.id ? "is-active" : ""}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {chipId === "spent" && (
          <label className="flex items-center gap-2 text-[12px] text-[#C8CDD8]">
            Spent over $
            <input
              aria-label="Spent over"
              inputMode="numeric"
              value={filter.min_spent_minor ? String(filter.min_spent_minor / 100) : ""}
              onChange={(e) => {
                const dollars = Number(e.target.value.replace(/[^0-9.]/g, ""));
                setFilter({ min_spent_minor: dollars > 0 ? Math.round(dollars * 100) : 1 });
              }}
              className="co-input w-28 py-1.5 text-[13px]"
            />
            <span className="text-[#676C7A]">across EventLink, Eventbrite and Posh</span>
          </label>
        )}

        <div className="flex gap-2 overflow-x-auto no-scrollbar">
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            disabled={!total}
            onClick={() => onMessageSegment(effective, label)}
          >
            <MessageSquare size={14} /> Message{" "}
            {chipId === "all" && !search ? "everyone" : "this segment"}
          </Button>
          {savedSegment ? (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0"
              disabled={busy}
              onClick={() => void deleteSegment(savedSegment)}
            >
              <Trash2 size={14} /> Delete segment
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0"
              onClick={() => setSaveName(filterLabel(effective))}
            >
              <Save size={14} /> Save as segment
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            disabled={busy || !total}
            onClick={() => void exportAll("csv")}
          >
            <Download size={14} /> CSV
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            disabled={busy || !total}
            onClick={() => void exportAll("xlsx")}
          >
            <Download size={14} /> Excel
          </Button>
        </div>

        {saveName !== null && (
          <div className="flex gap-2 rounded-xl border border-white/[0.08] bg-[#13151B] p-2.5">
            <input
              autoFocus
              aria-label="Segment name"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              className="co-input flex-1 py-2 text-[13px]"
            />
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !saveName.trim()}
              onClick={() => void saveSegment()}
            >
              Save
            </Button>
            <button
              type="button"
              aria-label="Cancel"
              onClick={() => setSaveName(null)}
              className="px-1 text-white/50"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {selectMode && (
          <div className="space-y-2 rounded-2xl border border-[#F5A524]/40 bg-[#191C26] p-3">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold tabular-nums text-[#F5A524]">
                {selected.length} selected
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelected(selected.length === rows.length ? [] : rows.map((r) => r.id))
                }
                className="font-medium text-[#B7BCC9]"
              >
                {selected.length === rows.length ? "Clear" : "Select all shown"}
              </button>
            </div>
            {tagInput !== null ? (
              <div className="flex gap-2">
                <input
                  autoFocus
                  aria-label="Tag"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="Tag name"
                  className="co-input flex-1 py-2 text-[12px]"
                />
                <Button
                  variant="gold"
                  size="sm"
                  disabled={busy || !tagInput.trim()}
                  onClick={() => void tagSelected()}
                >
                  Apply
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!selected.length}
                  onClick={() =>
                    onMessageFans(
                      selected,
                      `${selected.length} selected ${selected.length === 1 ? "fan" : "fans"}`,
                    )
                  }
                >
                  <MessageSquare size={14} /> Message
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!selected.length}
                  onClick={() => setTagInput("")}
                >
                  + Tag
                </Button>
              </div>
            )}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-400/25 bg-red-400/[0.06] p-3 text-[12px] text-red-200"
          >
            {error}
          </p>
        )}

        <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#13151B]">
          {rows.map((row) => {
            const checked = selected.includes(row.id);
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => (selectMode ? toggle(row.id) : onSelectFan(row.id))}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#181B23]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {selectMode && (
                    <span className={checked ? "text-[#F5A524]" : "text-[#676C7A]"}>
                      {checked ? <CheckSquare size={18} /> : <Square size={18} />}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <p className="truncate text-[14px] font-semibold text-[#F0F1F5]">
                        {row.name || row.email || row.phone || "Guest"}
                      </p>
                      {row.platforms.map((p) => (
                        <PlatformBadge key={p} platform={p} />
                      ))}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-[#8C92A0] tabular-nums">
                      {[row.email, row.phone].filter(Boolean).join(" · ") || "No contact details"}
                    </p>
                    <div className="mt-1 flex gap-1 overflow-x-auto no-scrollbar">
                      <ConsentPill
                        label={`Email: ${CONSENT_LABEL[row.emailState]}`}
                        on={isEmailable(row)}
                      />
                      <ConsentPill
                        label={`Texts: ${CONSENT_LABEL[row.smsState]}`}
                        on={isTextable(row)}
                      />
                      {row.firstSource && (
                        <span className="shrink-0 text-[10px] text-white/35">
                          From {SOURCE_LABEL[row.firstSource]}
                          {row.firstLinkName ? ` · ${row.firstLinkName}` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="text-right">
                    <p className="text-[14px] font-bold tabular-nums text-[#F5A524]">
                      {money(totalSpentMinor(row))}
                    </p>
                    <p className="text-[11px] tabular-nums text-[#8C92A0]">
                      {row.eventsCount} {row.eventsCount === 1 ? "event" : "events"}
                      {row.noShowCount ? ` · ${row.noShowCount} no-show` : ""}
                    </p>
                    <p className="text-[10px] text-[#676C7A]">{STAGE_LABEL[row.stage]}</p>
                  </div>
                  {!selectMode && <ChevronRight size={16} className="text-[#676C7A]" />}
                </div>
              </button>
            );
          })}
          {!loading && rows.length === 0 && (
            <div className="space-y-2 px-4 py-12 text-center">
              <Users size={30} className="mx-auto text-[#676C7A]" />
              <p className="text-sm text-[#8C92A0]">Nobody matches {label}.</p>
            </div>
          )}
          {loading && rows.length === 0 && (
            <p className="py-10 text-center text-[13px] text-[#8C92A0]">Loading fans…</p>
          )}
        </div>

        {rows.length < total && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void load(rows.length)}
            className="w-full py-3 text-[13px] font-semibold text-[#F5A524] disabled:opacity-50"
          >
            {loading ? "Loading…" : `Show more (${(total - rows.length).toLocaleString()} left)`}
          </button>
        )}
      </div>
    </MobileScreen>
  );
}
