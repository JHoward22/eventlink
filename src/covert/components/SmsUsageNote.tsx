import { AlertTriangle, MessageSquare } from "lucide-react";
import type { SmsUsage } from "../types";
import { blastEstimate } from "../smsEstimate";

const nextMonth = (month: string) => {
  const [year, m] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year!, m!, 1));
  return date.toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
};

/**
 * The composer's texting note: this month's blast texts, what this message will use (segments per
 * text × people reachable by text, with the STOP line added) and a warning when it would go past
 * the month's included texts plus bought texts. Texts past that are paused (emails still go) until
 * more texts are bought.
 */
export function SmsUsageNote({
  usage,
  segmentsPerText,
  people,
  onBuy,
}: {
  usage: SmsUsage | null;
  segmentsPerText: number;
  people: number | null;
  /** Opens Buy more texts (only for teams on EventLink's Twilio). */
  onBuy?: () => void;
}) {
  if (!usage) return null;
  const n = (value: number) => value.toLocaleString();
  const credits = usage.credits ?? 0;
  const includedUsed = usage.used - (usage.creditsUsed ?? 0);
  const estimate = people != null ? blastEstimate(usage, segmentsPerText, people) : null;
  return (
    <div
      className="space-y-1.5 rounded-xl border border-white/[0.07] bg-[#0B0C10] p-3 text-[12px]"
      aria-label="Texts this month"
    >
      <p className="flex items-center gap-1.5 text-[#F0F1F5]">
        <MessageSquare size={13} className="text-white/40" />
        {usage.capped
          ? `Texts this month: ${n(includedUsed)} of ${n(usage.included)}${credits ? ` · ${n(credits)} extra texts left` : ""}`
          : `Texts this month: ${n(usage.used)} (your own Twilio, no monthly limit)`}
      </p>
      {estimate && segmentsPerText > 0 && (
        <p className="text-[#8C92A0]">
          This message: {segmentsPerText} segment{segmentsPerText === 1 ? "" : "s"} per text ×{" "}
          {n(people!)} {people === 1 ? "person" : "people"} ≈ {n(estimate.segments)} texts. The
          &ldquo;Reply STOP&rdquo; line is added for you.
        </p>
      )}
      {usage.overCap ? (
        <p className="flex items-start gap-1.5 text-[#F5A524]" role="alert">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          This month&apos;s texts are used up, so texts are paused until {nextMonth(usage.month)} or
          until you buy more. Emails still go.
        </p>
      ) : estimate && estimate.paused > 0 ? (
        <p className="flex items-start gap-1.5 text-[#F5A524]" role="alert">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          This goes past this month&apos;s texts: about {n(estimate.paused)} of {n(people!)}{" "}
          won&apos;t get the text unless you buy more. Emails still go.
        </p>
      ) : null}
      {usage.capped && onBuy && (
        <button type="button" onClick={onBuy} className="text-[12px] font-semibold text-[#F5A524]">
          Buy more texts
        </button>
      )}
    </div>
  );
}
