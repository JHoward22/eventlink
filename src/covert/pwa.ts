import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Covert Tickets as an installed app ("PWA"), the same way Covert OS does it
 * (intel-nexus/src/lib/pwa.ts). Chrome, Edge, Samsung Internet and other Chromium browsers offer a
 * one-tap install prompt; Safari (iPhone, iPad, Mac) and Firefox on Android install from their own
 * menus, so Settings › Install app shows the steps instead.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallPlatform =
  "ios" | "mac-safari" | "android-firefox" | "chromium" | "desktop-firefox" | "other";

let deferred: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

if (typeof window !== "undefined") {
  // The browser may offer the prompt before React renders: keep it for the Install button.
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    notify();
  });
}

/** Which install steps apply to this browser, from its user agent. */
export function detectInstallPlatform(userAgent: string, maxTouchPoints = 0): InstallPlatform {
  const ua = userAgent.toLowerCase();
  // iPadOS reports itself as a Mac; touch support tells them apart.
  const ios = /iphone|ipad|ipod/.test(ua) || (ua.includes("macintosh") && maxTouchPoints > 1);
  if (ios) return "ios";
  const android = ua.includes("android");
  const firefox = ua.includes("firefox") || ua.includes("fxios");
  if (firefox) return android ? "android-firefox" : "desktop-firefox";
  if (/chrome|chromium|crios|edg\/|samsungbrowser|opr\//.test(ua)) return "chromium";
  if (ua.includes("macintosh") && ua.includes("safari")) return "mac-safari";
  return "other";
}

/** True when the app runs as an installed app rather than a browser tab. */
export function isRunningInstalled() {
  if (typeof window === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return (
    standalone ||
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: minimal-ui)").matches ||
    false
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useInstallApp() {
  const canPrompt = useSyncExternalStore(
    subscribe,
    () => deferred !== null,
    () => false,
  );
  const justInstalled = useSyncExternalStore(
    subscribe,
    () => installedNow,
    () => false,
  );
  const [state, setState] = useState<{ installed: boolean; platform: InstallPlatform }>({
    installed: false,
    platform: "other",
  });
  useEffect(() => {
    setState({
      installed: isRunningInstalled(),
      platform: detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints),
    });
  }, []);

  const install = async () => {
    const event = deferred;
    if (!event) return "unavailable" as const;
    await event.prompt();
    const { outcome } = await event.userChoice;
    deferred = null;
    notify();
    return outcome;
  };

  return {
    installed: state.installed || justInstalled,
    platform: state.platform,
    canPrompt,
    install,
  };
}

/** The code files this page has loaded so far, for the service worker to keep. */
export function loadedAssetUrls(): string[] {
  if (typeof performance === "undefined") return [];
  const urls = performance
    .getEntriesByType("resource")
    .map((entry) => entry.name)
    .filter((name) => {
      try {
        const url = new URL(name);
        return url.origin === window.location.origin && url.pathname.startsWith("/assets/");
      } catch {
        return false;
      }
    });
  return [...new Set(urls)];
}

/**
 * Registers the service worker (sw.js) for the whole site, so the app can be installed and opens
 * without a signal, then hands it the code files already loaded. Skipped in local development and
 * Lovable's editor preview so it never interferes with live reload.
 */
export function registerServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (import.meta.env.DEV) return;
  void navigator.serviceWorker
    .register("/sw.js", { scope: "/" })
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      registration.active?.postMessage({ type: "covert:cache-assets", urls: loadedAssetUrls() });
    })
    .catch((error: unknown) => console.warn("Service worker registration failed", error));
}

const RELOAD_KEY = "covert-tickets-chunk-reload-at";
/** One automatic reload per this window, so a broken release can't cause a reload loop. */
const RELOAD_GUARD_MS = 60_000;

export function mayReloadForUpdate(lastReloadAt: number | null, now = Date.now()) {
  return lastReloadAt === null || now - lastReloadAt > RELOAD_GUARD_MS;
}

/**
 * A page opened before a release can ask for code files the new release no longer has: reload
 * once to pick up the new ones. Returns a cleanup function.
 */
export function startReleaseReload(): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onPreloadError = (event: Event) => {
    event.preventDefault();
    try {
      const last = Number(window.sessionStorage.getItem(RELOAD_KEY)) || null;
      if (!mayReloadForUpdate(last)) return;
      window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
      // Storage unavailable: still reload once.
    }
    window.location.reload();
  };
  window.addEventListener("vite:preloadError", onPreloadError);
  return () => window.removeEventListener("vite:preloadError", onPreloadError);
}
