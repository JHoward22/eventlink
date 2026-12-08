import React, { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, X } from "lucide-react";

/**
 * Help that stays out of the way: a small "?" button that opens a short explanation. Use it for
 * anything people only need to read once, instead of text that sits on the screen all the time.
 */
export function HelpButton({
  title,
  children,
  label,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  /** Optional text next to the icon ("How it works"). */
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const headingId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-label={`Help: ${title}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full text-white/45 hover:text-white ${
          label ? "min-h-8 px-1.5 text-[12px] font-semibold" : "size-8 justify-center"
        } ${className}`}
      >
        <HelpCircle size={16} />
        {label && <span>{label}</span>}
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={headingId}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-[460px] rounded-t-[20px] border border-white/10 bg-[#141414] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-5"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 id={headingId} className="text-[16px] font-bold text-white">
                  {title}
                </h2>
                <button
                  type="button"
                  aria-label="Close help"
                  autoFocus
                  onClick={() => setOpen(false)}
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/70"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="mt-3 space-y-2 text-[13px] leading-relaxed text-white/70">{children}</div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
