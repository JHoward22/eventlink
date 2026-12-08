/**
 * Haptic feedback for phones.
 *
 * Android browsers support navigator.vibrate. iPhones don't, but Safari (iOS 18+, including the
 * installed app) plays the system "tick" when a switch-style checkbox is toggled, so we toggle a
 * hidden one. Both only work inside a tap, which is when we call this.
 *
 * Taps everywhere get a light tick (see installTapHaptics); scans and money actions use the
 * stronger success / warning / error patterns. People can turn it off in Settings.
 *
 * Covert OS runs the same module (intel-nexus/src/lib/haptics.ts) so both apps feel the same in
 * the hand. Keep them in step.
 */
export type HapticType =
  "light" | "medium" | "heavy" | "selection" | "success" | "warning" | "error";

const STORAGE_KEY = "covert-haptics";
const PATTERNS: Record<HapticType, number | number[]> = {
  selection: 5,
  light: 8,
  medium: 14,
  heavy: 24,
  success: [12, 40, 12],
  warning: [20, 60, 20],
  error: [30, 50, 30, 50, 30],
};
/** How many iOS ticks to play for each type (iOS has one fixed tick). */
const IOS_TICKS: Record<HapticType, number> = {
  selection: 1,
  light: 1,
  medium: 1,
  heavy: 1,
  success: 2,
  warning: 2,
  error: 3,
};
const SEMANTIC = new Set<HapticType>(["success", "warning", "error"]);

let lastAt = 0;
let iosSwitch: HTMLLabelElement | null = null;

export function hapticsEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setHapticsEnabled(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // storage unavailable: the choice lasts for this visit only
  }
}

const isIos = () =>
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

function iosTick() {
  if (typeof document === "undefined") return;
  if (!iosSwitch) {
    // Never rendered (display: none, in <head>): toggling it plays the system tick, but it can't
    // take focus. A rendered switch stole focus from whatever was being typed in, so a tap on a
    // dropdown option closed the list before the tap landed (iPhone only).
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.display = "none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    // Named so Chrome doesn't flag a form field with neither an id nor a name.
    input.name = "covert-haptic-switch";
    input.tabIndex = -1;
    label.appendChild(input);
    document.head.appendChild(label);
    iosSwitch = label;
  }
  // Belt and braces: whatever had focus keeps it.
  const focused = document.activeElement;
  iosSwitch.click();
  if (focused instanceof HTMLElement && document.activeElement !== focused) {
    focused.focus({ preventScroll: true });
  }
}

export function hapticFeedback(type: HapticType = "light") {
  if (typeof window === "undefined" || !hapticsEnabled()) return;
  const now = Date.now();
  // One tap often triggers a global tick and a handler's own call; only results get through twice.
  if (!SEMANTIC.has(type) && now - lastAt < 60) return;
  lastAt = now;
  try {
    if ("vibrate" in navigator && typeof navigator.vibrate === "function" && !isIos()) {
      navigator.vibrate(PATTERNS[type]);
      return;
    }
    if (isIos()) {
      const ticks = IOS_TICKS[type];
      iosTick();
      for (let i = 1; i < ticks; i += 1) window.setTimeout(iosTick, i * 90);
    }
  } catch {
    // Some desktop browsers refuse vibration; nothing to do.
  }
}

const TAPPABLE =
  'button, a[href], [role="button"], [role="switch"], [role="radio"], [role="tab"], [role="checkbox"], [role="menuitem"], input[type="checkbox"], input[type="radio"], select, summary, label[for]';

/**
 * One light tick for every tap on a control, on touch screens only. Elements can ask for a
 * different strength with data-haptic="medium" (or "none" to stay silent).
 */
export function installTapHaptics() {
  if (typeof window === "undefined") return () => undefined;
  const coarse = window.matchMedia?.("(pointer: coarse)");
  const onClick = (event: MouseEvent) => {
    if (!coarse?.matches) return;
    const target = (event.target as Element | null)?.closest?.(TAPPABLE) as HTMLElement | null;
    if (!target || target === iosSwitch || iosSwitch?.contains(target)) return;
    if (target.matches(":disabled, [aria-disabled='true']")) return;
    const requested = target.closest<HTMLElement>("[data-haptic]")?.dataset["haptic"];
    if (requested === "none") return;
    const type: HapticType =
      requested && requested in PATTERNS
        ? (requested as HapticType)
        : target.matches('[role="switch"], [role="radio"], [role="tab"], input, select')
          ? "selection"
          : "light";
    hapticFeedback(type);
  };
  document.addEventListener("click", onClick, { capture: true });
  return () => document.removeEventListener("click", onClick, { capture: true });
}
