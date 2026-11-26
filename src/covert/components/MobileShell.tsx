// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import React, { createContext, useContext, useState } from 'react';
import { ArrowLeft, Ticket } from 'lucide-react';

export interface RailNavContextValue {
  tabletRail: React.ReactNode;
  desktopSidebar: React.ReactNode;
  mobileBottomNav: React.ReactNode;
}

export const PromoterRailContext = createContext<RailNavContextValue | null>(null);

let audioCtx: AudioContext | null = null;
const playScanTone = (type: 'success' | 'error' | 'warning') => {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    const ctx = audioCtx!;
    const notes = type === 'success' ? [880, 1320] : type === 'warning' ? [520, 520] : [180, 140];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type === 'success' ? 'sine' : 'square';
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.13;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    });
  } catch {
    // Audio unavailable; ignore.
  }
};

export const hapticFeedback = (
  type: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' = 'light'
) => {
  if (type === 'success' || type === 'error' || type === 'warning') playScanTone(type);
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    const pattern = type === 'heavy' || type === 'error' ? 25 : type === 'success' ? [12, 30, 12] : 8;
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
  className = '',
  variant = 'primary',
  disabled = false,
  type = 'button'
}: {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  variant?: 'primary' | 'secondary' | 'gold' | 'outline' | 'ghost';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    hapticFeedback(variant === 'primary' || variant === 'gold' ? 'medium' : 'light');
    onClick?.(e);
  };

  const variants = {
    primary: 'co-button-primary',
    secondary: 'co-button-secondary',
    gold: 'co-button-gold',
    outline:
      'border border-white/[0.12] text-[#F0F1F5] font-semibold min-h-[46px] px-5 rounded-xl hover:bg-white/[0.04] active:scale-[0.98] transition-all flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40',
    ghost:
      'text-[#9499A6] hover:text-[#F0F1F5] font-semibold min-h-[44px] px-3 rounded-xl active:scale-[0.98] transition-all flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40'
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
  transparent = false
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
        transparent ? 'bg-transparent border-transparent' : 'glass-header'
      } safe-top px-4 md:px-6 lg:px-8 h-[52px] md:h-[60px] flex items-center justify-between gap-3 shrink-0`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {onBack && (
          <button
            type="button"
            onClick={() => {
              hapticFeedback('light');
              onBack();
            }}
            aria-label="Go back"
            className="min-w-[40px] min-h-[40px] -ml-1.5 rounded-lg flex items-center justify-center text-[#F0F1F5] hover:bg-white/[0.05] active:opacity-60 transition-all shrink-0"
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <div className="min-w-0">
          {title && (
            <h1 className="text-[16px] md:text-[18px] font-bold tracking-tight text-[#F0F1F5] truncate leading-tight">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="text-[11px] md:text-[12px] font-medium text-[#8C92A0] truncate leading-tight mt-0.5">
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
  className = '',
  noPadding = false,
  fullHeight = false,
  contentWidth = 'wide'
}: {
  children: React.ReactNode;
  header?: React.ReactNode;
  bottomBar?: React.ReactNode;
  className?: string;
  noPadding?: boolean;
  fullHeight?: boolean;
  contentWidth?: 'wide' | 'narrow';
}) {
  const rail = useContext(PromoterRailContext);
  const maxWidthClass = contentWidth === 'narrow' ? 'max-w-[980px]' : 'max-w-[1320px]';

  // When inside PromoterLayout, bottomBar is typically the 5-tab mobile nav.
  // On md+ screens, tabletRail / desktopSidebar handle primary nav; if a page passes an action bottomBar (like CreateEventFlow CTA), show it cleanly.
  const isPromoterNavBottomBar = Boolean(rail && bottomBar && rail.mobileBottomNav === bottomBar);

  return (
    <div className="w-full flex-1 min-h-0 bg-[#0B0C10] flex overflow-hidden relative">
      {/* Desktop Sidebar (>= 1024px) */}
      {rail?.desktopSidebar && (
        <aside className="hidden lg:flex w-[248px] shrink-0 bg-[#0E1015] border-r border-white/[0.07] flex-col">
          {rail.desktopSidebar}
        </aside>
      )}

      {/* Tablet Icon Rail (768px - 1023px) */}
      {rail?.tabletRail && (
        <aside className="hidden md:flex lg:hidden w-[84px] shrink-0 bg-[#0E1015] border-r border-white/[0.07] flex-col">
          {rail.tabletRail}
        </aside>
      )}

      {/* Active Viewport Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
        {header}
        <main
          className={`flex-1 min-h-0 ${
            fullHeight ? 'flex flex-col overflow-hidden' : 'overflow-y-auto no-scrollbar'
          } ${className}`}
        >
          {fullHeight ? (
            <div className={`w-full ${maxWidthClass} mx-auto flex-1 min-h-0 flex flex-col`}>
              {children}
            </div>
          ) : (
            <div
              className={`w-full ${maxWidthClass} mx-auto ${
                noPadding ? 'pb-6 md:pb-8' : 'px-4 py-4 pb-8 md:px-6 md:py-6 lg:px-8 lg:py-7'
              }`}
            >
              {children}
            </div>
          )}
        </main>

        {bottomBar && (
          <div
            className={`shrink-0 px-4 pt-2.5 pb-3 md:px-6 lg:px-8 bg-[#0E1015]/95 backdrop-blur-xl border-t border-white/[0.07] safe-bottom z-30 ${
              isPromoterNavBottomBar ? 'md:hidden' : ''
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
  className = '',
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
      className={`co-card p-4 md:p-5 ${
        onClick ? 'cursor-pointer hover:border-white/[0.14] active:scale-[0.99] transition-all' : ''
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
  className = ''
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`bg-gradient-to-br from-[#1C1F2A] via-[#13151B] to-[#0B0C10] flex flex-col items-center justify-center text-[#8C92A0] ${className}`}
      >
        <Ticket size={24} className="text-[#F5A524]/70 mb-1" />
        <span className="text-[11px] font-medium text-[#9499A6] px-2 text-center truncate max-w-full">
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
