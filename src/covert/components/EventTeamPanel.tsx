import React, { useEffect, useState } from "react";
import { DoorOpen, Plus, ScanLine, Search, ShieldCheck, Users, X } from "lucide-react";
import type { Event, TeamMember, TicketRecord } from "../types";
import { getTicketingService } from "../services";
import { hapticFeedback } from "../haptics";
import { HelpButton } from "./HelpButton";

type Sub = "door" | "checkins" | "full";

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "?";
const time = (value: string) =>
  new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * An event's Team tab, about this event only. Door scanners: who can scan tickets at this event,
 * with Add and Remove (managers), like Posh's event team. Check-ins: how the door is going. Full
 * access: who can run this event (set once per person in Team & access).
 */
export function EventTeamPanel({
  event,
  tickets,
  onManageTeam,
  showToast,
}: {
  event: Event;
  tickets: TicketRecord[];
  /** Present for managers: they can give and take door access and open Team & access. */
  onManageTeam?: (() => void) | undefined;
  showToast?: (message: string) => void;
  covertOsBaseUrl?: string | undefined;
}) {
  const service = getTicketingService();
  const [sub, setSub] = useState<Sub>("door");
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const canAssign = Boolean(onManageTeam);

  useEffect(() => {
    let alive = true;
    service
      .listTeam()
      .then((members) => alive && setTeam(members))
      .catch((cause) => alive && setLoadError(cause instanceof Error ? cause.message : "The team couldn't load."));
    return () => {
      alive = false;
    };
  }, [service]);

  const members = team || [];
  const doorHere = (m: TeamMember) => m.level === "event_door" && (m.doorEventIds || []).includes(event.id);
  const thisEvent = members.filter(doorHere);
  const everyEvent = members.filter((m) => m.level === "door");
  const fullAccess = members.filter((m) => m.level === "manager" || m.level === "full");
  // Staff without organization-wide access can be given the door at this event.
  const addable = members
    .filter((m) => (m.level === "none" || m.level === "event_door") && !doorHere(m))
    .filter((m) => !query.trim() || m.name.toLowerCase().includes(query.trim().toLowerCase()));

  const setDoor = async (member: TeamMember, active: boolean) => {
    setBusy(member.userId);
    setError(null);
    try {
      await service.setScannerAssignment({ eventId: event.id, userId: member.userId, active });
      setTeam(await service.listTeam());
      hapticFeedback("success");
      showToast?.(active ? `${member.name} can scan ${event.name}.` : `${member.name} no longer scans ${event.name}.`);
      if (active) setQuery("");
    } catch (cause) {
      hapticFeedback("error");
      setError(cause instanceof Error ? cause.message : "That change didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  // Check-ins (this event's tickets only).
  const valid = tickets.filter((t) => !t.status || t.status === "valid");
  const checkedIn = valid.filter((t) => t.checkedIn);
  const pct = valid.length ? Math.round((checkedIn.length / valid.length) * 100) : 0;
  const byType = [...new Set(valid.map((t) => t.tierName))].map((tier) => {
    const ofTier = valid.filter((t) => t.tierName === tier);
    return { tier, total: ofTier.length, in: ofTier.filter((t) => t.checkedIn).length };
  });
  const recent = [...checkedIn]
    .filter((t) => t.checkedInAt)
    .sort((a, b) => String(b.checkedInAt).localeCompare(String(a.checkedInAt)))
    .slice(0, 15);

  const subs: { id: Sub; label: string }[] = [
    { id: "door", label: `Door scanners${team ? ` · ${thisEvent.length + everyEvent.length}` : ""}` },
    { id: "checkins", label: `Check-ins · ${checkedIn.length}/${valid.length}` },
    { id: "full", label: `Full access${team ? ` · ${fullAccess.length}` : ""}` },
  ];

  return (
    <div className="space-y-4">
      <div className="posh-tab-bar posh-tab-bar-sub" role="tablist" aria-label="Team">
        {subs.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={sub === s.id}
            onClick={() => setSub(s.id)} className={sub === s.id ? "is-active" : ""}>
            {s.label}
          </button>
        ))}
      </div>

      {loadError && sub !== "checkins" && (
        <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">{loadError}</p>
      )}
      {!team && !loadError && sub !== "checkins" && (
        <div className="flex justify-center py-6">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
        </div>
      )}

      {sub === "door" && team && (
        <div className="space-y-4">
          {error && <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">{error}</p>}

          <div className="flex flex-wrap items-center gap-2">
          {canAssign && !adding && (
            <button type="button" onClick={() => setAdding(true)}
              className="flex min-h-10 items-center gap-1.5 rounded-full bg-[#F5A524] px-4 text-[13px] font-bold text-black">
              <Plus size={15} /> Add door scanner
            </button>
          )}
          <HelpButton title="Door scanners" label="How door access works">
            <p>Door scanners open Covert Tickets straight to the scanner and can only check people in.</p>
            <p><strong className="text-white">This event only:</strong> people a manager added here. Remove takes their door access for this event away.</p>
            <p><strong className="text-white">Every event:</strong> staff set to “Door · every event” in Settings › Team &amp; access. Change that there.</p>
            <p>Someone new? An Owner/Admin adds them in Settings › Team &amp; access › Add team member, then you can add them here.</p>
          </HelpButton>
          </div>

          {canAssign && adding && (
              <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-[#111] p-3">
                <div className="flex items-center gap-2">
                  <label className="relative min-w-0 flex-1">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35" />
                    <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your team"
                      aria-label="Search your team" className="co-input min-h-10 py-2 pl-9 text-[13px]" />
                  </label>
                  <button type="button" aria-label="Close" onClick={() => { setAdding(false); setQuery(""); }}
                    className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 text-white/60"><X size={15} /></button>
                </div>
                {addable.length === 0 ? (
                  <p className="px-1 py-2 text-[12px] text-white/40">
                    {query.trim() ? "Nobody matches." : "Everyone on your team can already scan this event."}
                  </p>
                ) : (
                  <div className="divide-y divide-white/[0.05]">
                    {addable.map((m) => (
                      <div key={m.userId} className="flex items-center gap-3 py-2.5">
                        <Avatar name={m.name} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-white">{m.name}</span>
                          <span className="block text-[11px] text-white/35">
                            {m.level === "event_door"
                              ? `Door at ${(m.doorEventIds || []).length} other event${(m.doorEventIds || []).length === 1 ? "" : "s"}`
                              : "No ticketing access yet"}
                          </span>
                        </span>
                        <button type="button" disabled={busy === m.userId} onClick={() => void setDoor(m, true)}
                          className="flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-[#F5A524] px-3.5 text-[12px] font-bold text-black disabled:opacity-50">
                          <Plus size={13} /> Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {onManageTeam && (
                  <button type="button" onClick={onManageTeam} className="px-1 text-left text-[12px] font-semibold text-[#F5A524]">
                    Someone new? Add them in Team &amp; access
                  </button>
                )}
              </div>
          )}

          <Group title="This event only" icon={<DoorOpen size={14} />} empty="Nobody yet.">
            {thisEvent.map((m) => (
              <MemberRow key={m.userId} member={m} role="Door · this event">
                {canAssign && (
                  <button type="button" disabled={busy === m.userId} onClick={() => void setDoor(m, false)}
                    className="min-h-8 shrink-0 rounded-full border border-white/10 px-3 text-[11px] font-semibold text-white/60 hover:text-red-300 disabled:opacity-50">
                    Remove
                  </button>
                )}
              </MemberRow>
            ))}
          </Group>

          <Group title="Every event" icon={<ScanLine size={14} />} empty="Nobody has the door at every event.">
            {everyEvent.map((m) => (
              <MemberRow key={m.userId} member={m} role="Door · every event" />
            ))}
          </Group>
        </div>
      )}

      {sub === "checkins" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
            <div className="flex items-baseline justify-between">
              <p className="text-[13px] font-semibold text-white">Checked in</p>
              <p className="text-[22px] font-bold tabular-nums text-white">
                {checkedIn.length}<span className="text-[13px] text-white/40"> / {valid.length}</span>
              </p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Checked in">
              <div className="h-full rounded-full bg-[#56D99F]" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 text-[11px] text-white/40">{pct}% of valid tickets · {valid.length - checkedIn.length} still to arrive</p>
          </div>
          {byType.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
              {byType.map((row) => (
                <div key={row.tier} className="flex items-center justify-between gap-3 border-b border-white/[0.05] px-4 py-2.5 text-[13px] last:border-b-0">
                  <span className="min-w-0 truncate text-white">{row.tier}</span>
                  <span className="shrink-0 tabular-nums text-white/70">{row.in} / {row.total}</span>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">Latest check-ins</p>
            {recent.length === 0 ? (
              <p className="text-[12px] text-white/40">Nobody has checked in yet.</p>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                {recent.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3 border-b border-white/[0.05] px-4 py-2.5 last:border-b-0">
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-white">{t.customerName}</span>
                      <span className="block text-[11px] text-white/40">{t.tierName}{t.admissionNumber ? ` · #${t.admissionNumber}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-emerald-300">{time(String(t.checkedInAt))}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {sub === "full" && team && (
        <div className="space-y-4">
          <HelpButton title="Full access" label="Who is this?">
            <p>Managers and full-access staff can run every event, this one included: tickets, orders, refunds, campaigns and the scanner.</p>
            <p>Full access is set once per person in Settings › Team &amp; access. Manager roles are set in Covert OS.</p>
          </HelpButton>
          <Group title="Can run this event" icon={<ShieldCheck size={14} />} empty="Nobody yet.">
            {fullAccess.map((m) => (
              <MemberRow key={m.userId} member={m} role={m.level === "manager" ? "Manager" : "Full access"} />
            ))}
          </Group>
          {onManageTeam && (
            <button type="button" onClick={onManageTeam}
              className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full border border-white/10 text-[13px] font-semibold text-white/85">
              <Users size={15} /> Manage team access
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#F5A524]/15 text-[12px] font-bold text-[#F5A524]">
      {initial(name)}
    </span>
  );
}

function Group({ title, icon, empty, children }: { title: string; icon: React.ReactNode; empty: string; children: React.ReactNode }) {
  const items = React.Children.toArray(children);
  return (
    <section className="space-y-2">
      <p className="flex items-center gap-1.5 text-[13px] font-bold text-[#F5A524]">
        {icon} {title} · {items.length}
      </p>
      {items.length === 0 ? (
        <p className="text-[12px] text-white/35">{empty}</p>
      ) : (
        <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">{items}</div>
      )}
    </section>
  );
}

function MemberRow({ member, role, children }: { member: TeamMember; role: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <Avatar name={member.name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-white">{member.name}{member.isSelf ? " (you)" : ""}</span>
        <span className="block text-[11px] text-white/40">{role}</span>
      </span>
      {children}
    </div>
  );
}
