import React, { useEffect, useState } from "react";
import {
  CalendarCheck,
  Check,
  DoorOpen,
  Search,
  ShieldCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from "lucide-react";
import type { Event, StaffAccessChoice, TeamMember } from "../types";
import { getTicketingService } from "../services";
import { MobileHeader, MobileScreen, RevealStack } from "./MobileShell";
import { HelpButton } from "./HelpButton";

const LEVELS: {
  value: StaffAccessChoice;
  label: string;
  detail: string;
  icon: typeof ShieldCheck;
}[] = [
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
    detail: "Only the door scanner, at the events you pick",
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

type Tab = "staff" | "managers" | "pending";
type Filter = "all" | "full" | "door" | "event_door" | "none";

/** The choice a member's access maps to; picking "chosen events" with none picked yet stays shown. */
function choiceFor(member: TeamMember, choosing: boolean): StaffAccessChoice {
  if (member.level === "event_door") return "events";
  if (member.level === "full" || member.level === "door") return member.level;
  return choosing ? "events" : "none";
}

/**
 * Settings › Team & access (managers). Tabs for staff, managers and people who haven't signed in
 * yet; staff can be searched and filtered by access. Owner/Admins add new team members here with a
 * temporary password (no need to open Covert OS). Managers always have full access (their role is
 * set in Covert OS); nobody here can see the platform's balance or set fees.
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
  const [choosing, setChoosing] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>("staff");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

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

  const isOwner = (team || []).some((m) => m.isSelf && m.orgRole === "owner_admin");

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
  const pending = (team || []).filter((m) => m.pending && m.level !== "manager");
  const staff = (team || []).filter((m) => m.level !== "manager" && !m.pending);
  const q = query.trim().toLowerCase();
  const searchedStaff = staff.filter((m) => !q || m.name.toLowerCase().includes(q));
  const count = (f: Filter) => searchedStaff.filter((m) => f === "all" || m.level === f).length;
  const shownStaff = searchedStaff.filter((m) => filter === "all" || m.level === filter);
  // Upcoming events first, then past ones (a past event can still need its door for late scans).
  const pickableEvents = [...events].sort(
    (a, b) =>
      Number(Boolean(a.isPast)) - Number(Boolean(b.isPast)) ||
      (a.date || "").localeCompare(b.date || ""),
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: "staff", label: `Staff · ${staff.length}` },
    { id: "managers", label: `Managers · ${managers.length}` },
    ...(pending.length ? [{ id: "pending" as Tab, label: `Invited · ${pending.length}` }] : []),
  ];
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: `All · ${count("all")}` },
    { id: "full", label: `Full · ${count("full")}` },
    { id: "door", label: `Door · every event · ${count("door")}` },
    { id: "event_door", label: `Door · chosen events · ${count("event_door")}` },
    { id: "none", label: `No access · ${count("none")}` },
  ];

  return (
    <MobileScreen
      header={<MobileHeader title="Team & access" onBack={onBack} />}
      bottomBar={bottomNav}
    >
      <RevealStack className="max-w-[720px] space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {isOwner && !adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex min-h-10 items-center gap-1.5 rounded-[10px] co-press bg-[#F5A524] px-4 text-[13px] font-bold text-black"
            >
              <UserPlus size={15} /> Invite team member
            </button>
          )}
          <HelpButton title="Team & access" label="How access works">
            <p>
              <strong className="text-white">Managers</strong> (Owner/Admin and Manager in Covert
              OS) always have full access, including your Stripe balance, withdrawals and refunds.
            </p>
            <p>
              <strong className="text-white">Staff</strong> get one of:
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong className="text-white">Full access:</strong> events, orders, refunds,
                campaigns, reports and the scanner.
              </li>
              <li>
                <strong className="text-white">Door · every event:</strong> only the door scanner,
                at every event.
              </li>
              <li>
                <strong className="text-white">Door · chosen events:</strong> only the door scanner,
                at the events you tick.
              </li>
              <li>
                <strong className="text-white">No access:</strong> can't open Covert Tickets.
              </li>
            </ul>
            <p>
              Only managers can change access. Service fees are set by the platform and can't be
              changed here.
            </p>
            <p>
              Owner/Admins can add a new team member here. Changing someone's role (Manager, Staff)
              is done in Covert OS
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
              .
            </p>
          </HelpButton>
        </div>

        {adding && (
          <AddMemberForm
            events={pickableEvents}
            onCancel={() => setAdding(false)}
            onAdded={(next, name) => {
              setTeam(next);
              setNotice(`Invitation sent to ${name}. Their access starts once they accept.`);
            }}
          />
        )}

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
          <>
            <div className="posh-tab-bar" role="tablist" aria-label="Team">
              {tabs.map((t) => (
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

            {tab === "staff" && (
              <div className="space-y-3">
                <label className="relative block">
                  <span className="sr-only">Search staff</span>
                  <Search
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
                  />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search staff"
                    className="co-input pl-10"
                  />
                </label>
                <div
                  className="posh-tab-bar posh-tab-bar-sub"
                  role="group"
                  aria-label="Filter by access"
                >
                  {filters.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={filter === f.id}
                      onClick={() => setFilter(f.id)}
                      className={filter === f.id ? "is-active" : ""}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {shownStaff.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-6 text-center">
                    <Users size={22} className="mx-auto text-white/25" />
                    <p className="mt-2 text-[12px] text-white/40">
                      {staff.length === 0 ? "No staff on this team yet." : "Nobody matches."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {shownStaff.map((m) => (
                      <StaffCard
                        key={m.userId}
                        member={m}
                        current={choiceFor(m, choosing.has(m.userId))}
                        busy={busy === m.userId}
                        events={pickableEvents}
                        onChange={(level) => void change(m, level)}
                        onToggleEvent={(event, on) => void toggleEvent(m, event, on)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "managers" && (
              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                {managers.length === 0 && (
                  <p className="px-4 py-3 text-[12px] text-white/40">No managers yet.</p>
                )}
                {managers.map((m) => (
                  <div key={m.userId} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={m.name} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold text-white">
                        {m.name}
                        {m.isSelf ? " (you)" : ""}
                      </p>
                      <p className="text-[11px] text-white/40">
                        {m.orgRole === "owner_admin" ? "Owner/Admin" : "Manager"} · full access
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === "pending" && (
              <div className="space-y-2">
                <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                  {pending.map((m) => (
                    <div key={m.userId} className="flex items-center gap-3 px-4 py-3">
                      <Avatar name={m.name} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold text-white">{m.name}</p>
                        <p className="text-[11px] text-white/40">
                          Will have: {LEVEL_LABEL[m.level]}
                          {m.level === "event_door"
                            ? ` (${(m.doorEventIds || []).length} event${(m.doorEventIds || []).length === 1 ? "" : "s"})`
                            : ""}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-[#F5A524]">
                        Invited
                      </span>
                    </div>
                  ))}
                </div>
                <HelpButton title="Invited" label="What happens next?">
                  <p>
                    These people were emailed an invitation. New people set up their own login from
                    the link; people who already use EventLink see the invitation when they sign in.
                    Nobody joins until they accept.
                  </p>
                  <p>Once they accept they move to Staff, where you can change their access.</p>
                </HelpButton>
              </div>
            )}
          </>
        )}
      </RevealStack>
    </MobileScreen>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#F5A524]/15 text-[13px] font-bold text-[#F5A524]">
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function StaffCard({
  member,
  current,
  busy,
  events,
  onChange,
  onToggleEvent,
}: {
  member: TeamMember;
  current: StaffAccessChoice;
  busy: boolean;
  events: Event[];
  onChange: (level: StaffAccessChoice) => void;
  onToggleEvent: (event: Event, on: boolean) => void;
}) {
  const doorEvents = new Set(member.doorEventIds || []);
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#111] p-4">
      <div className="flex items-center gap-3">
        <Avatar name={member.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-white">{member.name}</p>
          <p className="text-[11px] text-white/40">
            {LEVEL_LABEL[member.level]}
            {member.level === "event_door"
              ? ` · ${doorEvents.size} event${doorEvents.size === 1 ? "" : "s"}`
              : ""}
          </p>
        </div>
      </div>
      <div
        className="no-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-0.5"
        role="radiogroup"
        aria-label={`Access for ${member.name}`}
      >
        {LEVELS.map(({ value, label, icon: Icon }) => {
          const on = current === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy}
              onClick={() => onChange(value)}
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
      {current === "events" && (
        <div className="mt-3 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40">
            Door at these events
          </p>
          <EventChecklist
            events={events}
            checked={doorEvents}
            disabled={busy}
            name={member.userId}
            onToggle={(event, on) => onToggleEvent(event, on)}
          />
        </div>
      )}
    </div>
  );
}

function EventChecklist({
  events,
  checked,
  disabled,
  name,
  onToggle,
}: {
  events: Event[];
  checked: Set<string>;
  disabled?: boolean;
  name: string;
  onToggle: (event: Event, on: boolean) => void;
}) {
  if (events.length === 0) return <p className="text-[12px] text-white/35">No events yet.</p>;
  return (
    <div className="max-h-64 divide-y divide-white/[0.05] overflow-y-auto rounded-xl border border-white/[0.07]">
      {events.map((event) => (
        <label key={event.id} className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
          <input
            type="checkbox"
            name={`door-${name}-${event.id}`}
            checked={checked.has(event.id)}
            disabled={disabled}
            onChange={(e) => onToggle(event, e.target.checked)}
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
      ))}
    </div>
  );
}

/** Owner/Admin: invites someone by email with the EventLink access they'll get once they accept. */
function AddMemberForm({
  events,
  onCancel,
  onAdded,
}: {
  events: Event[];
  onCancel: () => void;
  onAdded: (team: TeamMember[], name: string) => void;
}) {
  const service = getTicketingService();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [level, setLevel] = useState<StaffAccessChoice>("door");
  const [eventIds, setEventIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ name: string; email: string } | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await service.addTeamMember({
        displayName: name.trim(),
        email: email.trim(),
        level,
        eventIds: level === "events" ? [...eventIds] : [],
      });
      setDone({ name: name.trim(), email: email.trim() });
      onAdded(next, name.trim());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The invitation couldn't be sent. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="space-y-3 rounded-2xl border border-emerald-400/20 bg-emerald-400/[0.06] p-4">
        <p className="text-[14px] font-bold text-white">Invitation sent to {done.email}</p>
        <p className="text-[12px] text-white/60">
          {done.name} gets an email to join your team. Their access starts once they accept, and the
          invitation is open for 7 days.
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-10 rounded-[10px] co-press border border-white/10 px-4 text-[13px] font-semibold text-white/80"
        >
          Done
        </button>
      </div>
    );
  }

  const ready =
    name.trim() &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    (level !== "events" || eventIds.size > 0);
  return (
    <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#111] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[14px] font-bold text-white">Invite a team member</p>
        <button
          type="button"
          aria-label="Close"
          onClick={onCancel}
          className="grid size-8 place-items-center rounded-full text-white/50 hover:text-white"
        >
          <X size={16} />
        </button>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-white/50">Name</span>
          <input
            className="co-input"
            name="member-name"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-white/50">Email</span>
          <input
            className="co-input"
            name="member-email"
            type="email"
            value={email}
            maxLength={255}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
      </div>
      <div className="space-y-1.5">
        <span className="text-[12px] font-medium text-white/50">EventLink access</span>
        <div
          className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5"
          role="radiogroup"
          aria-label="Access for the new member"
        >
          {LEVELS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={level === value}
              onClick={() => setLevel(value)}
              className={`flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-[12px] font-semibold ${
                level === value
                  ? "border-[#F5A524]/50 bg-[#F5A524]/10 text-[#F5A524]"
                  : "border-white/[0.08] text-white/60"
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-white/35">{LEVELS.find((l) => l.value === level)?.detail}</p>
      </div>
      {level === "events" && (
        <EventChecklist
          events={events}
          checked={eventIds}
          name="new-member"
          onToggle={(event, on) =>
            setEventIds((prev) => {
              const next = new Set(prev);
              if (on) next.add(event.id);
              else next.delete(event.id);
              return next;
            })
          }
        />
      )}
      {error && (
        <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={!ready || busy}
        onClick={() => void submit()}
        className="flex min-h-10 items-center gap-1.5 rounded-[10px] co-press bg-[#F5A524] px-4 text-[13px] font-bold text-black disabled:opacity-40"
      >
        <UserPlus size={15} /> {busy ? "Sending…" : "Send invitation"}
      </button>
    </div>
  );
}
