import { beforeEach, describe, expect, test, vi } from "vitest";

const fakes = vi.hoisted(() => ({
  supabaseCreate: vi.fn(),
  mockCreate: vi.fn(),
}));

vi.mock("../integrations/supabase/client", () => ({ hasSupabaseConfig: true }));
vi.mock("./SupabaseTicketingService", () => ({
  SupabaseTicketingService: { create: fakes.supabaseCreate },
}));
vi.mock("./MockTicketingService", () => ({
  MockTicketingService: class {
    mode = "mock" as const;
    constructor() {
      fakes.mockCreate();
    }
  },
}));
vi.mock("./mockStore", () => ({ clearMockSnapshot: vi.fn() }));

describe("global demo service isolation", () => {
  beforeEach(() => {
    fakes.supabaseCreate.mockClear();
    fakes.mockCreate.mockClear();
  });

  test("never constructs the Supabase ticketing adapter", async () => {
    const { getTicketingService } = await import("./index");
    expect(getTicketingService().mode).toBe("mock");
    expect(fakes.mockCreate).toHaveBeenCalledTimes(1);
    expect(fakes.supabaseCreate).not.toHaveBeenCalled();
  });
});
