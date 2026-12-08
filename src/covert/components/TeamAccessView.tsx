import React, { useEffect, useState } from "react";
import { CalendarCheck, Check, DoorOpen, ShieldCheck, UserX, Users } from "lucide-react";
import type { Event, StaffAccessChoice, TeamMember } from "../types";
import { getTicketingService } from "../services";
import { MobileHeader, MobileScreen, RevealStack, StickySectionHeader } from "./MobileShell";

const LEVELS: { value: StaffAccessChoice; label: string; detail: string; icon: typeof ShieldCheck }[] = [
  {
    value: "full",
    label: "Full access",
    detail: "Events, orders, refunds, campaigns, reports and the scanner",
    icon: ShieldCheck,
  },
  {
    value: "door",
    label: "Door · every event",
    detail: "Only the door scanner, at every event",
    icon: DoorOpen,
  },
  {
    value: "events",
    label: "Door · chosen events",
    detail: "Only the door scanner, at the events you pick below",
    icon: CalendarCheck,
  },
  { value: "none", label: "No access", detail: "Can't open Covert Tickets", icon: UserX },
];

const LEVEL_LABEL: Record<TeamMember["level"], string> = {
  manager: "Manager · full access",
  full: "Full access",
  door: "Door · every event",
  event_door: "Door · chosen events",
  none: "No access",
};

const CHOICE_LABEL: Record<StaffAccessChoice, string> = {
  full: "full access",
  door: "door scanner at every event",
  events: "door scanner at chosen events",
  none: "no access",
};

/** The choice a member's access maps to; picking "chosen events" with none picked yet stays shown. */
function choiceFor(member: TeamMember, choosing: boolean): StaffAccessChoice {
  if (member.level === "event_door") return "events";
  if (member.level === "full" || member.level === "door") return member.level;
  return choosing ? "events" : "none";
}

/**
 * Managers choose what each staff member can do: full access, the door scanner at every event or
 * only at chosen events, or nothing. Managers themselves always have full access (their role is set
 * in Covert OS); nobody here can see the platform's balance or set fees. Only managers can open
 * this screen, and the database checks it again on every change.
 */
export function TeamAccessView({
  onBack,
  bottomNav,
  covertOsBaseUrl,
  events = [],
}: {
  onBack?: (() => void) | undefined;
  bottomNav?: React.ReactNode;
  covertOsBaseUrl?: string | undefined;
  events?: Event[];
}) {
  const service = getTicketingService();
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** People switched to "chosen events" who haven't been given an event yet. */
  const [choosing, setChoosing] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    service
      .listTeam()
      .then((members) => alive && setTeam(members))
      .catch(
        (cause) =>
          alive && setError(cause instanceof Error ? cause.message : "Couldn't load your team."),
      );
    return () => {
      alive = false;
    };
  }, [service]);

  const change = async (member: TeamMember, level: StaffAccessChoice) => {
    if (choiceFor(member, choosing.has(member.userId)) === level) return;
    setBusy(member.userId);
    setError(null);
    setNotice(null);
    try {
      setTeam(await service.setStaffAccess(member.userId, level));
      setChoosing((prev) => {
        const next = new Set(prev);
        if (level === "events") next.add(member.userId);
        else next.delete(member.userId);
        return next;
      });
      setNotice(
        level === "events"
          ? `${member.name}: pick the events they can scan.`
          : `${member.name}: ${CHOICE_LABEL[level]}.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That change didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const toggleEvent = async (member: TeamMember, event: Event, on: boolean) => {
    setBusy(member.userId);
    setError(null);
    setNotice(null);
    try {
      await service.setScannerAssignment({ eventId: event.id, userId: member.userId, active: on });
      setTeam(await service.listTeam());
      setNotice(`${member.name} ${on ? "can now scan" : "no longer scans"} ${event.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That change didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const managers = (team || []).filter((m) => m.level === "manager");
  const staff = (team || []).filter((m) => m.level !== "manager");
  // Upcoming events first, then past ones (a past event can still need its door for late scans).
  const pickableEvents = [...events].sort(
    (a, b) => Number(Boolean(a.isPast)) - Number(Boolean(b.isPast)) || (a.date || "").localeCompare(b.date || ""),
  );

  return (
    <MobileScreen
      header={<MobileHeader title="Team & access" onBack={onBack} />}
      bottomBar={bottomNav}
    >
      <RevealStack className="mx-auto max-w-[680px] space-y-5">
        <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4 text-[12px] leading-relaxed text-white/55">
          <p>
            <span className="font-semibold text-white">Managers</span> have full access, including
            your Stripe balance, withdrawals and refunds.{" "}
            <span className="font-semibold text-white">Staff</span> get full access, the door
            scanner at every event, the door scanner at the events you choose, or nothing. Only
            managers can give door access. Service fees are set by the platform and can't be changed
            here.
          </p>
          <p className="mt-2 text-white/40">
            People sign in with their Covert OS account. Add someone to the team in Covert OS first
            {covertOsBaseUrl ? (
              <>
                {" "}
                (
                <a
                  className="text-[#F5A524] underline"
                  href={covertOsBaseUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  open Covert OS
                </a>
                )
              </>
            ) : null}
            , then choose their access here.
          </p>
        </div>

        {notice && (
          <div
            className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-3 py-2 text-[12px] text-emerald-300"
            role="status"
          >
            <Check size={15} /> {notice}
          </div>
        )}
        {error && (
          <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
            {error}
          </p>
        )}

        {!team && !error && (
          <div className="flex justify-center py-10">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#F5A524]/25 border-t-[#F5A524]" />
          </div>
        )}

        {team && (
          <RevealStack className="space-y-5">
            <section className="space-y-2">
              <StickySectionHeader label="Managers" />
              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                {managers.length === 0 && (
                  <p className="px-4 py-3 text-[12px] text-white/40">No managers yet.</p>
                )}
                {managers.map((m) => (
                  <div key={m.userId} className="flex items-center gap-3 px-4 py-3">
                    <div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#F5A524]/15 text-[13px] font-bold text-[#F5A524]">
                      {m.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold text-white">
                        {m.name}
                        {m.isSelf ? " (you)" : ""}
                      </p>
                      <p className="text-[11px] text-white/40">{LEVEL_LABEL.manager}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <StickySectionHeader label="Staff" />
              {staff.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-6 text-center">
                  <Users size={22} className="mx-auto text-white/25" />
                  <p className="mt-2 text-[12px] text-white/40">No staff on this team yet.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {staff.map((m) => {
                    const current = choiceFor(m, choosing.has(m.userId));
                    const doorEvents = new Set(m.doorEventIds || []);
                    return (
                      <div
                        key={m.userId}
                        className="rounded-2xl border border-white/[0.07] bg-[#111] p-4"
                      >
                        <div className="flex items-center gap-3">
                          <div className="grid size-9 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[13px] font-bold text-white/70">
                            {m.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-semibold text-white">{m.name}</p>
                            <p className="text-[11px] text-white/40">
                              {LEVEL_LABEL[m.level]}
                              {m.level === "event_door"
                                ? ` · ${doorEvents.size} event${doorEvents.size === 1 ? "" : "s"}`
                                : ""}
                            </p>
                          </div>
                        </div>
                        <div
                          className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-0.5"
                          role="radiogroup"
                          aria-label={`Access for ${m.name}`}
                        >
                          {LEVELS.map(({ value, label, icon: Icon }) => {
                            const on = current === value;
                            return (
                              <button
                                key={value}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                disabled={busy === m.userId}
                                onClick={() => void change(m, value)}
                                className={`flex min-h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                                  on
                                    ? "border-[#F5A524]/50 bg-[#F5A524]/10 text-[#F5A524]"
                                    : "border-white/[0.08] text-white/60 hover:text-white"
                                }`}
                              >
                                <Icon size={14} /> {label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="mt-2 text-[11px] text-white/30">
                          {LEVELS.find((l) => l.value === current)?.detail}
                        </p>
                        {current === "events" && (
                          <div className="mt-3 space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
                              Door at these events
                            </p>
                            {pickableEvents.length === 0 ? (
                              <p className="text-[12px] text-white/35">No events yet.</p>
                            ) : (
                              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.07]">
                                {pickableEvents.map((event) => {
                                  const on = doorEvents.has(event.id);
                                  return (
                                    <label
                                      key={event.id}
                                      className="flex cursor-pointer items-center gap-3 px-3 py-2.5"
                                    >
                                      <input
                                        type="checkbox"
                                        name={`door-${m.userId}-${event.id}`}
                                        checked={on}
                                        disabled={busy === m.userId}
                                        onChange={(e) => void toggleEvent(m, event, e.target.checked)}
                                        className="size-4 accent-[#F5A524]"
                                      />
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[13px] font-semibold text-white">
                                          {event.name}
                                        </span>
                                        <span className="block truncate text-[11px] text-white/40">
                                          {[event.date || "Date TBC", event.venue, event.isPast ? "Past" : ""]
                                            .filter(Boolean)
                                            .join(" · ")}
                                        </span>
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </RevealStack>
        )}
      </RevealStack>
    </MobileScreen>
  );
}
