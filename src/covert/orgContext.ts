/**
 * The organization a staff member is working in. One login can belong to several organizations
 * (a promoter's own team plus another promoter they help at the door); every staff read, write and
 * edge function call is scoped to this one. The database checks access on every call, so this is
 * only a preference: a stale or foreign id falls back to the first organization the person can open.
 */
const STORAGE_KEY = "eventlink-current-org";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OrganizationSummary = {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  role?: string;
  level?: string;
};

let current: string | null = read();
const listeners = new Set<(id: string | null) => void>();

function read(): string | null {
  try {
    const value = globalThis.localStorage?.getItem(STORAGE_KEY) || "";
    return UUID.test(value) ? value.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function getCurrentOrgId(): string | null {
  return current;
}

export function setCurrentOrgId(id: string | null | undefined) {
  const next = id && UUID.test(id) ? id.toLowerCase() : null;
  if (next === current) return;
  current = next;
  try {
    if (next) globalThis.localStorage?.setItem(STORAGE_KEY, next);
    else globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  listeners.forEach((listener) => listener(next));
}

export function onCurrentOrgChange(listener: (id: string | null) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Headers for edge function calls, so the function works in the same organization. */
export function orgHeaders(): Record<string, string> {
  return current ? { "x-eventlink-org": current } : {};
}
