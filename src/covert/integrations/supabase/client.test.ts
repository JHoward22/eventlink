import { describe, expect, it } from "vitest";
import { isAllowedDemoSupabaseRequest } from "./client";

describe("global demo Supabase request firewall", () => {
  it("allows only Supabase Auth endpoints", () => {
    expect(
      isAllowedDemoSupabaseRequest(
        "https://dmutcdvqcmchoqqvaftg.supabase.co/auth/v1/token?grant_type=password",
      ),
    ).toBe(true);
    expect(
      isAllowedDemoSupabaseRequest(
        new Request("https://dmutcdvqcmchoqqvaftg.supabase.co/auth/v1/logout"),
      ),
    ).toBe(true);

    for (const path of [
      "/rest/v1/profiles",
      "/rpc/ticketing_query_crm",
      "/functions/v1/ticketing-checkout",
      "/realtime/v1/websocket",
      "/storage/v1/object/tickets/demo.png",
    ]) {
      expect(
        isAllowedDemoSupabaseRequest(`https://dmutcdvqcmchoqqvaftg.supabase.co${path}`),
      ).toBe(false);
    }
  });
});
