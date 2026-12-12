/**
 * Fan-facing addresses.
 *   /<promoter>       a promoter's page: only that organization's events
 *   /events/<link>    one event (event link names are unique across EventLink)
 *   /tickets, /passes the signed-in fan's tickets from every promoter
 *   /                 EventLink's own landing page (no cross-promoter event list)
 */

// Kept in step with public.organization_slug_reserved() in the database.
export const RESERVED_SLUGS = new Set([
  "about",
  "account",
  "admin",
  "api",
  "app",
  "apps",
  "assets",
  "auth",
  "billing",
  "blog",
  "checkout",
  "contact",
  "dashboard",
  "docs",
  "e",
  "event",
  "eventlink",
  "events",
  "explore",
  "faq",
  "fan",
  "fans",
  "favicon",
  "help",
  "home",
  "icons",
  "legal",
  "login",
  "logout",
  "manifest",
  "me",
  "new",
  "offline",
  "order",
  "orders",
  "organizer",
  "organizers",
  "pass",
  "passes",
  "pricing",
  "privacy",
  "profile",
  "register",
  "robots",
  "scan",
  "scanner",
  "security",
  "settings",
  "signin",
  "signup",
  "start",
  "static",
  "status",
  "support",
  "sw",
  "team",
  "terms",
  "ticket",
  "tickets",
  "unsubscribe",
  "wallet",
  "www",
]);

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidOrgSlug(slug: string) {
  return SLUG.test(slug) && slug.length >= 3 && slug.length <= 48 && !RESERVED_SLUGS.has(slug);
}

/** The promoter page an address shows (/<promoter>), or null. */
export function storefrontSlug(path: string): string | null {
  const match = /^\/([^/]+)\/?$/.exec(path);
  if (!match) return null;
  let slug = "";
  try {
    slug = decodeURIComponent(match[1] ?? "").toLowerCase();
  } catch {
    return null;
  }
  return isValidOrgSlug(slug) ? slug : null;
}

/** The event link name in /events/<link>, or null. */
export function eventLinkFromPath(path: string): string | null {
  const match = /^\/events\/([^/?#]+)/.exec(path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1] ?? "") || null;
  } catch {
    return null;
  }
}

export function isWalletPath(path: string) {
  return path === "/tickets" || path.startsWith("/passes");
}

export function isLandingPath(path: string) {
  return path === "/" || path === "";
}

/** Any page a fan sees (a manager's preview of it included). */
export function isFanRoute(path: string) {
  return (
    isLandingPath(path) ||
    isWalletPath(path) ||
    eventLinkFromPath(path) !== null ||
    storefrontSlug(path) !== null
  );
}
