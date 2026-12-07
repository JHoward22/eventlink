import React, { useEffect, useState } from "react";
import { Check, DoorOpen, ShieldCheck, UserX, Users } from "lucide-react";
import type { TeamMember } from "../types";
import { getTicketingService } from "../services";
import { MobileHeader, MobileScreen, RevealStack } from "./MobileShell";

type StaffLevel = "full" | "door" | "none";

const LEVELS: { value: StaffLevel; label: string; detail: string; icon: typeof ShieldCheck }[] = [
  {
    value: "full",
    label: "Full access",
    detail: "Events, orders, refunds, messages, reports and the scanner",
    icon: ShieldCheck,
  },
  {
    value: "door",
    label: "Door only",
    detail: "Only the door scanner, for every event",
    icon: DoorOpen,
  },
  { value: "none", label: "No access", detail: "Can't open Covert Tickets", icon: UserX },
];

const LEVEL_LABEL: Record<TeamMember["level"], string> = {
  manager: "Manager · full access",
  full: "Full access",
  door: "Door only",
  none: "No access",
};

/**
 * Managers choose what each staff member can do. Managers themselves always have full access
 * (their role is set in Covert OS); nobody here can see the platform's balance or set fees.
 */
export function TeamAccessView({
  onBack,
  bottomNav,
  covertOsBaseUrl,
}: {
  onBack?: (() => void) | undefined;
  bottomNav?: React.ReactNode;
  covertOsBaseUrl?: string | undefined;
}) {
  const service = getTicketingService();
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const change = async (member: TeamMember, level: StaffLevel) => {
    if (member.level === level) return;
    setBusy(member.userId);
    setError(null);
    setNotice(null);
    try {
      setTeam(await service.setStaffAccess(member.userId, level));
      setNotice(`${member.name}: ${LEVEL_LABEL[level].toLowerCase()}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That change didn't save. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const managers = (team || []).filter((m) => m.level === "manager");
  const staff = (team || []).filter((m) => m.level !== "manager");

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
            <span className="font-semibold text-white">Staff</span> get full access or the door
            scanner only. Service fees are set by the platform and can't be changed here.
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
              <p className="text-[13px] font-bold text-[#F5A524]">Managers</p>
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
              <p className="text-[13px] font-bold text-[#F5A524]">Staff</p>
              {staff.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-[#111] p-6 text-center">
                  <Users size={22} className="mx-auto text-white/25" />
                  <p className="mt-2 text-[12px] text-white/40">No staff on this team yet.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {staff.map((m) => (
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
                          <p className="text-[11px] text-white/40">{LEVEL_LABEL[m.level]}</p>
                        </div>
                      </div>
                      <div
                        className="mt-3 grid grid-cols-3 gap-1.5"
                        role="radiogroup"
                        aria-label={`Access for ${m.name}`}
                      >
                        {LEVELS.map(({ value, label, icon: Icon }) => {
                          const on = m.level === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              disabled={busy === m.userId}
                              onClick={() => void change(m, value)}
                              className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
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
                        {LEVELS.find((l) => l.value === m.level)?.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </RevealStack>
        )}
      </RevealStack>
    </MobileScreen>
  );
}
