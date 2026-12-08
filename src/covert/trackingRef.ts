/**
 * Tracking links (?ref=<code> on an event's ticket page). The code is remembered for that event on
 * this device for 7 days, so a fan who arrives through a promoter's link and buys later is still
 * credited to it. Only the visit and the checkout send it; nothing else about the fan is stored.
 */
const PREFIX = "covert-ref:";
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const CODE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

const keyFor = (target: string) => `${PREFIX}${target.trim().toLowerCase()}`;

/** Reads ?ref= from an /events/<id-or-slug> address and remembers it for that event. */
export function captureTrackingRef(location: { pathname: string; search: string } = window.location) {
  try {
    if (!location.pathname.startsWith("/events/")) return null;
    const target = decodeURIComponent(location.pathname.slice("/events/".length)).split("/")[0] || "";
    const ref = (new URLSearchParams(location.search).get("ref") || "").trim().toLowerCase();
    if (!target || !CODE.test(ref)) return null;
    localStorage.setItem(keyFor(target), JSON.stringify({ ref, at: Date.now() }));
    return ref;
  } catch {
    return null;
  }
}

/** The tracking code remembered for this event (by its public link or id), if still fresh. */
export function trackingRefFor(event: { id: string; publicSlug?: string | undefined } | undefined): string | undefined {
  if (!event) return undefined;
  try {
    for (const target of [event.publicSlug, event.id]) {
      if (!target) continue;
      const raw = localStorage.getItem(keyFor(target));
      if (!raw) continue;
      const saved = JSON.parse(raw) as { ref?: string; at?: number };
      if (saved.ref && CODE.test(saved.ref) && Date.now() - Number(saved.at || 0) < KEEP_MS) return saved.ref;
      localStorage.removeItem(keyFor(target));
    }
  } catch {
    // Storage unavailable: no attribution.
  }
  return undefined;
}

/** The public address of a tracking link. */
export function trackingLinkUrl(origin: string, event: { id: string; publicSlug?: string | undefined }, code: string) {
  return `${origin.replace(/\/$/, "")}/events/${encodeURIComponent(event.publicSlug || event.id)}?ref=${encodeURIComponent(code)}`;
}
