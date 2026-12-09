import { Database, RotateCcw, LogOut } from "lucide-react";

export function DemoBanner({
  onReset,
  onSignOut,
}: {
  onReset: () => void;
  onSignOut: () => void;
}) {
  return (
    <div className="z-[80] flex min-h-10 shrink-0 items-center gap-2 border-b border-[#F5A524]/25 bg-[#241806] px-3 text-[#F8D48A] sm:px-5">
      <Database size={14} className="shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate text-[11px] font-semibold sm:text-[12px]">
        Demo data <span className="text-[#F8D48A]/55">· Stored only in this browser</span>
      </p>
      <button type="button" onClick={onReset} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-bold hover:bg-white/[0.06]">
        <RotateCcw size={13} /> Reset
      </button>
      <button type="button" onClick={onSignOut} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-bold hover:bg-white/[0.06]">
        <LogOut size={13} /> Sign out
      </button>
    </div>
  );
}
