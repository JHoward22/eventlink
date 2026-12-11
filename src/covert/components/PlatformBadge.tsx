import type { DoorPlatform } from "../types";
import { PLATFORM_LABEL } from "../doorOutcome";

const STYLE: Record<DoorPlatform, string> = {
  eventlink: "bg-[#F5A524]/12 text-[#F5A524] border-[#F5A524]/25",
  eventbrite: "bg-[#F05537]/12 text-[#FF8A70] border-[#F05537]/25",
  posh: "bg-[#A78BFA]/12 text-[#C4B5FD] border-[#A78BFA]/25",
  unknown: "bg-white/[0.06] text-white/60 border-white/[0.12]",
};

/** Where a ticket was sold: shown on every door result, guest row and scan log line. */
export function PlatformBadge({
  platform,
  className = "",
}: {
  platform: DoorPlatform;
  className?: string;
}) {
  return (
    <span
      data-platform={platform}
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${STYLE[platform] || STYLE.unknown} ${className}`}
    >
      {PLATFORM_LABEL[platform] || platform}
    </span>
  );
}
