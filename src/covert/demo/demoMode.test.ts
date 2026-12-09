import { describe, expect, test } from "vitest";
import {
  GLOBAL_DEMO_ENABLED,
  isGlobalDemoMode,
  resolveTicketingDataMode,
  usesSupabaseAuthentication,
} from "./demoMode";

describe("global demo mode", () => {
  test("forces mock ticketing while retaining Supabase authentication", () => {
    expect(GLOBAL_DEMO_ENABLED).toBe(true);
    expect(isGlobalDemoMode()).toBe(true);
    expect(resolveTicketingDataMode(true)).toBe("mock");
    expect(resolveTicketingDataMode(false)).toBe("mock");
    expect(usesSupabaseAuthentication("mock")).toBe(true);
  });
});
