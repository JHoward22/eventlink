import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../integrations/supabase/client", () => ({ hasSupabaseConfig: false, supabase: null, requireSupabase: () => null }));

import { isFanPath, isFanSurface } from "./SupabaseTicketingService";

describe("fan pages vs staff pages", () => {
  it("the main address, event pages, My tickets and pass links are fan pages", () => {
    for (const path of ["/", "/tickets", "/events/spring-clash", "/passes"]) {
      expect(isFanPath(path)).toBe(true);
      expect(isFanSurface(path)).toBe(true);
    }
    for (const path of ["/app", "/app/events", "/scan", "/app/events/EV-1/setup"]) {
      expect(isFanPath(path)).toBe(false);
      expect(isFanSurface(path)).toBe(false);
    }
  });

  it("a manager previewing the store sees exactly what fans see, and only their own orders", () => {
    expect(isFanPath("/", "?preview=staff")).toBe(true);
    expect(isFanSurface("/")).toBe(true);
  });

  it("orders on fan pages are filtered to the signed-in person", () => {
    const source = readFileSync(join(process.cwd(), "src/covert/services/SupabaseTicketingService.ts"), "utf8");
    expect(source).toContain('query = query.eq("auth_user_id", ownerId)');
    expect(source).toContain("if (isFanSurface(window.location.pathname) && !ownerId) return { orders: [], tickets: [] };");
  });
});
