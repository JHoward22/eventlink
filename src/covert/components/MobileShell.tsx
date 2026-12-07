// @ts-nocheck -- ported prototype code; strict types pending
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { ArrowLeft, Ticket } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { hapticFeedback } from "../haptics";

export { hapticFeedback };

export interface RailNavContextValue {
  tabletRail: React.ReactNode;
  desktopSidebar: React.ReactNode;
  mobileBottomNav: React.ReactNode;
}

export const PromoterRailContext = createContext<RailNavContextValue | null>(null);

export const MOBILE_HEADER_HEIGHT_CLASS = "h-[62px] md:h-[68px]";
export const MOBILE_HEADER_FRAME_CLASS = `safe-top flex ${MOBILE_HEADER_HEIGHT_CLASS} shrink-0 items-center justify-between gap-3 px-3 sm:px-5 lg:px-6`;
const HEADER_SCROLL_DIRECTION_TOLERANCE = 12;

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
    onClick?.(e);
  };

  const variants = {
    primary: "co-button-primary",
    secondary: "co-button-secondary",
    gold: "co-button-gold",
    outline:
      "border border-white/10 text-foreground font-semibold min-h-[48px] px-5 rounded-full hover:bg-white/[0.07] active:scale-[0.97] transition-all flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40",
    ghost:
      "text-white/50 hover:text-foreground hover:bg-white/[0.06] font-semibold min-h-[48px] px-5 rounded-full active:scale-[0.97] transition-all flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-40",
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={handleClick}
      data-haptic={variant === "primary" || variant === "gold" ? "medium" : "light"}
      className={`${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

const REVEAL_SPRING = { type: "spring" as const, damping: 28, stiffness: 260 };

/**
 * The rise-in used across Home: content slides up and fades in, one piece after another. Things
 * below the fold animate as they scroll into view. Off when the person prefers reduced motion.
 */
export function Reveal({
  children,
  index = 0,
  className,
  as = "div",
}: {
  children: React.ReactNode;
  index?: number;
  className?: string;
  as?: "div" | "section";
}) {
  // No animation for reduced motion, or where scroll detection isn't available (old browsers, tests).
  const reduce = useReducedMotion() || typeof IntersectionObserver === "undefined";
  const Tag = as === "section" ? motion.section : motion.div;
  if (reduce) return as === "section" ? <section className={className}>{children}</section> : <div className={className}>{children}</div>;
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.05, margin: "0px 0px -24px 0px" }}
      transition={{ ...REVEAL_SPRING, delay: Math.min(index, 8) * 0.055 }}
    >
      {children}
    </Tag>
  );
}

/** Wraps each child in a Reveal, staggered like the Home tiles. */
export function RevealStack({ children, className }: { children: React.ReactNode; className?: string }) {
  const items = React.Children.toArray(children);
  return (
    <div className={className}>
      {items.map((child, index) => (
        <Reveal key={(child as React.ReactElement).key ?? index} index={index}>
          {child}
        </Reveal>
      ))}
    </div>
  );
}

/**
 * A section label that sticks under the header while its section scrolls, like Home's Overview.
 * It also keeps the screen header from popping back while you read the section.
 */
export function StickySectionHeader({
  label,
  right,
  className = "",
}: {
  label: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-mobile-header-lock
      style={{ top: "var(--sticky-offset, 0px)" }}
      className={`sticky z-20 -mx-3 flex min-h-11 items-center gap-3 border-b border-white/[0.07] bg-background px-3 py-2 sm:-mx-5 sm:px-5 md:static md:mx-0 md:min-h-9 md:border-b-0 md:bg-transparent md:px-0 md:py-0 ${className}`}
    >
      <span className="text-[13px] font-bold text-[#F5A524]">{label}</span>
      <div className="h-px flex-1 bg-[#F5A524]/20" />
      {right}
    </div>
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
  onBack?: (() => void) | undefined;
  rightAction?: React.ReactNode;
  transparent?: boolean;
}) {
  return (
    <header
      className={`${
        transparent ? "bg-transparent border-transparent" : "glass-header"
      } ${MOBILE_HEADER_FRAME_CLASS}`}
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
            className="-ml-1 min-h-[38px] min-w-[38px] shrink-0 rounded-full border border-white/10 bg-white/[0.06] text-white/80 transition-colors hover:bg-white/[0.1] active:opacity-60 flex items-center justify-center"
          >
            <ArrowLeft size={19} />
          </button>
        )}
        <div className="min-w-0">
          {title && (
            <h1 className="truncate text-[17px] font-bold leading-tight tracking-[-0.02em] text-foreground md:text-[19px]">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="mt-0.5 truncate text-[11px] font-medium leading-tight text-muted-foreground md:text-[12px]">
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
  const isPromoterNavBottomBar = Boolean(rail && bottomBar && rail.mobileBottomNav === bottomBar);

  const mainRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const lastScrollY = useRef(0);
  const scrollDirection = useRef<"up" | "down" | null>(null);
  const scrollDirectionStartY = useRef(0);
  const headerHiddenRef = useRef(false);
  const [headerHidden, setHeaderHidden] = useState(false);

  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const onScroll = () => {
      const scrollRange = Math.max(0, main.scrollHeight - main.clientHeight);
      const y = Math.max(0, Math.min(main.scrollTop, scrollRange));
      const previousY = lastScrollY.current;
      const nextDirection = y > previousY ? "down" : y < previousY ? "up" : null;

      if (!nextDirection) return;

      if (nextDirection !== scrollDirection.current) {
        scrollDirection.current = nextDirection;
        scrollDirectionStartY.current = previousY;
      }

      const directionDistance = Math.abs(y - scrollDirectionStartY.current);
      const headerHeight = headerRef.current?.offsetHeight || 62;
      const mainTop = main.getBoundingClientRect().top;
      const sectionIsLocked = Array.from(
        main.querySelectorAll<HTMLElement>("[data-mobile-header-lock]"),
      ).some((section) => {
        const sectionRect = section.getBoundingClientRect();
        return sectionRect.top <= mainTop + 1 && sectionRect.bottom > mainTop + 1;
      });

      if (
        !headerHiddenRef.current &&
        nextDirection === "down" &&
        y >= headerHeight &&
        directionDistance >= HEADER_SCROLL_DIRECTION_TOLERANCE
      ) {
        headerHiddenRef.current = true;
        setHeaderHidden(true);
      } else if (
        headerHiddenRef.current &&
        nextDirection === "up" &&
        !sectionIsLocked &&
        (y === 0 || directionDistance >= HEADER_SCROLL_DIRECTION_TOLERANCE)
      ) {
        headerHiddenRef.current = false;
        setHeaderHidden(false);
      }

      lastScrollY.current = y;
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="w-full flex-1 min-h-0 bg-background flex overflow-hidden relative">
      {/* Desktop Sidebar (>= 1024px) */}
      {rail?.desktopSidebar && (
        <aside className="relative z-10 hidden w-[224px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
          {rail.desktopSidebar}
        </aside>
      )}

      {/* Tablet Icon Rail (768px - 1023px) */}
      {rail?.tabletRail && (
        <aside className="relative z-10 hidden w-[76px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex lg:hidden">
          {rail.tabletRail}
        </aside>
      )}

      {/* Active Viewport Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden relative z-10">
        <main
          ref={mainRef as React.RefObject<HTMLElement>}
          className={`flex-1 min-h-0 ${
            fullHeight ? "flex flex-col overflow-hidden" : "overflow-y-auto no-scrollbar"
          } ${className}`}
        >
          {header && (
            <div
              ref={headerRef}
              className={`sticky top-0 z-30 shrink-0 overflow-hidden ${MOBILE_HEADER_HEIGHT_CLASS} ${
                headerHidden ? "pointer-events-none" : "pointer-events-auto"
              }`}
            >
              <div
                className="transition-transform duration-[220ms] ease-out"
                style={{ transform: headerHidden ? "translateY(-100%)" : "translateY(0)" }}
              >
                {header}
              </div>
            </div>
          )}
          {fullHeight ? (
            <div className={`w-full ${maxWidthClass} mx-auto flex-1 min-h-0 flex flex-col`}>
              {children}
            </div>
          ) : (
            <div
              className={`w-full ${maxWidthClass} mx-auto ${
                noPadding ? "pb-8 md:pb-10" : "px-3 pt-1 pb-8 sm:px-5 sm:pt-2 sm:pb-8 lg:px-6 lg:pt-2 lg:pb-10"
              }`}
            >
              {children}
            </div>
          )}
        </main>

        {bottomBar && (
          <div
            className={`mobile-bottom-shell safe-bottom z-30 shrink-0 px-2 pb-2 pt-1.5 sm:px-4 ${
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
}: React.HTMLAttributes<HTMLDivElement> & {
  children: React.ReactNode;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`co-card p-4 md:p-5 ${
        onClick ? "cursor-pointer hover:border-primary/35 active:scale-[0.99] transition-all" : ""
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
  const [loaded, setLoaded] = useState(false);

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
    <div className={`relative overflow-hidden ${className}`}>
      {/* Shimmer skeleton shown while loading */}
      {!loaded && (
        <div className="absolute inset-0 bg-[#141414]">
          <div className="absolute inset-0 -translate-x-full animate-[shimmer_1.4s_infinite] bg-gradient-to-r from-transparent via-white/[0.04] to-transparent" />
        </div>
      )}
      <motion.img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onLoad={() => setLoaded(true)}
        className="w-full h-full object-cover"
        initial={{ opacity: 0 }}
        animate={{ opacity: loaded ? 1 : 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
      />
    </div>
  );
}
