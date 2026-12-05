import React, { createContext, useContext, useState } from "react";
import { ArrowLeft, Ticket } from "lucide-react";

export interface RailNavContextValue {
  tabletRail: React.ReactNode;
  desktopSidebar: React.ReactNode;
  mobileBottomNav: React.ReactNode;
}

export const PromoterRailContext = createContext<RailNavContextValue | null>(null);

export const hapticFeedback = (
  type: "light" | "medium" | "heavy" | "success" | "warning" | "error" = "light",
) => {
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    const pattern =
      type === "heavy" || type === "error" ? 25 : type === "success" ? [12, 30, 12] : 8;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore vibration permission errors in desktop browsers
    }
  }
};

export function Button({
  children,
  onClick,
  className = "",
  variant = "primary",
  disabled = false,
  type = "button",
}: {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  variant?: "primary" | "secondary" | "gold" | "outline" | "ghost";
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    hapticFeedback(variant === "primary" || variant === "gold" ? "medium" : "light");
    onClick?.(e);
  };

  const variants = {
    primary: "co-button-primary",
    secondary: "co-button-secondary",
    gold: "co-button-gold",
    outline:
      "border border-white/[0.14] text-[#F6F1E7] font-bold min-h-[48px] px-5 rounded-full hover:bg-white/[0.07] active:scale-[0.98] transition-all flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40",
    ghost:
      "text-[#9D9B96] hover:text-[#F6F1E7] hover:bg-white/[0.05] font-bold min-h-[44px] px-4 rounded-full active:scale-[0.98] transition-all flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40",
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={handleClick}
      className={`${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function MobileHeader({
  title,
  subtitle,
  onBack,
  rightAction,
  transparent = false,
}: {
  title?: string;
  subtitle?: string;
  onBack?: () => void;
  rightAction?: React.ReactNode;
  transparent?: boolean;
}) {
  return (
    <header
      className={`${
        transparent ? "bg-transparent border-transparent" : "glass-header"
      } safe-top px-4 md:px-7 lg:px-10 h-[64px] md:h-[72px] flex items-center justify-between gap-3 shrink-0`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {onBack && (
          <button
            type="button"
            onClick={() => {
              hapticFeedback("light");
              onBack();
            }}
            aria-label="Go back"
            className="min-w-[42px] min-h-[42px] -ml-1.5 rounded-full border border-white/10 flex items-center justify-center text-[#F6F1E7] hover:bg-white/[0.08] active:opacity-60 transition-all shrink-0"
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <div className="min-w-0">
          {title && (
            <h1 className="text-[17px] md:text-[20px] font-extrabold tracking-[-0.03em] text-[#F6F1E7] truncate leading-tight">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="text-[11px] md:text-[12px] font-semibold text-[#8E8B85] truncate leading-tight mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {rightAction && <div className="flex items-center gap-2 shrink-0">{rightAction}</div>}
    </header>
  );
}

export function MobileScreen({
  children,
  header,
  bottomBar,
  className = "",
  noPadding = false,
  fullHeight = false,
  contentWidth = "wide",
}: {
  children: React.ReactNode;
  header?: React.ReactNode;
  bottomBar?: React.ReactNode;
  className?: string;
  noPadding?: boolean;
  fullHeight?: boolean;
  contentWidth?: "wide" | "narrow";
}) {
  const rail = useContext(PromoterRailContext);
  const maxWidthClass = contentWidth === "narrow" ? "max-w-[980px]" : "max-w-[1320px]";

  // When inside PromoterLayout, bottomBar is typically the 5-tab mobile nav.
  // On md+ screens, tabletRail / desktopSidebar handle primary nav; if a page passes an action bottomBar (like CreateEventFlow CTA), show it cleanly.
  const isPromoterNavBottomBar = Boolean(rail && bottomBar && rail.mobileBottomNav === bottomBar);

  return (
    <div className="w-full flex-1 min-h-0 bg-[#080808] flex overflow-hidden relative">
      <div className="co-ambient-grid pointer-events-none absolute inset-0 opacity-70" />
      {/* Desktop Sidebar (>= 1024px) */}
      {rail?.desktopSidebar && (
        <aside className="hidden lg:flex w-[268px] shrink-0 bg-[#0A0A0A]/95 border-r border-white/[0.08] flex-col relative z-10">
          {rail.desktopSidebar}
        </aside>
      )}

      {/* Tablet Icon Rail (768px - 1023px) */}
      {rail?.tabletRail && (
        <aside className="hidden md:flex lg:hidden w-[88px] shrink-0 bg-[#0A0A0A]/95 border-r border-white/[0.08] flex-col relative z-10">
          {rail.tabletRail}
        </aside>
      )}

      {/* Active Viewport Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden relative z-10">
        {header}
        <main
          className={`flex-1 min-h-0 ${
            fullHeight ? "flex flex-col overflow-hidden" : "overflow-y-auto no-scrollbar"
          } ${className}`}
        >
          {fullHeight ? (
            <div className={`w-full ${maxWidthClass} mx-auto flex-1 min-h-0 flex flex-col`}>
              {children}
            </div>
          ) : (
            <div
              className={`w-full ${maxWidthClass} mx-auto ${
                noPadding ? "pb-8 md:pb-10" : "px-4 py-5 pb-10 md:px-7 md:py-7 lg:px-10 lg:py-9"
              }`}
            >
              {children}
            </div>
          )}
        </main>

        {bottomBar && (
          <div
            className={`shrink-0 px-4 pt-2.5 pb-3 md:px-7 lg:px-10 bg-[#0A0A0A]/88 backdrop-blur-2xl border-t border-white/[0.08] safe-bottom z-30 ${
              isPromoterNavBottomBar ? "md:hidden" : ""
            }`}
          >
            <div className={`w-full ${maxWidthClass} mx-auto`}>{bottomBar}</div>
          </div>
        )}
      </div>
    </div>
  );
}

export function Card({
  children,
  className = "",
  onClick,
  ...props
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  [key: string]: any;
}) {
  return (
    <div
      onClick={onClick}
      className={`co-card p-5 md:p-6 ${
        onClick ? "cursor-pointer hover:border-white/[0.18] active:scale-[0.99] transition-all" : ""
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function EventImage({
  src,
  alt,
  className = "",
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`bg-gradient-to-br from-[#242018] via-[#151515] to-[#080808] flex flex-col items-center justify-center text-[#9D9B96] ${className}`}
      >
        <Ticket size={24} className="text-[#F4B942]/70 mb-1" />
        <span className="text-[11px] font-medium text-[#9D9B96] px-2 text-center truncate max-w-full">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
