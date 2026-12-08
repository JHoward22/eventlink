import { act, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in staff member whose data the test releases when it wants.
const auth = vi.hoisted(() => ({
  session: { user: { id: "user-1", email: "staff@example.com" } } as unknown,
  listeners: [] as Array<(event: string, session: unknown) => void>,
}));
const loads = vi.hoisted(() => ({
  pending: [] as Array<{ resolve: (value: unknown) => void; reject: (error: unknown) => void }>,
  refresh: { calls: 0, next: null as unknown },
}));

vi.mock("./integrations/supabase/client", () => {
  const client = {
    auth: {
      getSession: () => Promise.resolve({ data: { session: auth.session } }),
      onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
        auth.listeners.push(listener);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
      signOut: () => Promise.resolve({ error: null }),
    },
  };
  return { hasSupabaseConfig: true, supabase: client, requireSupabase: () => client };
});

vi.mock("./services", () => {
  const service = {
    mode: "supabase",
    bootstrap: () =>
      new Promise((resolve, reject) => {
        loads.pending.push({ resolve, reject });
      }),
    subscribeEventSignals: () => () => undefined,
    refreshEventData: () => {
      loads.refresh.calls += 1;
      return Promise.resolve(loads.refresh.next ?? { events: [] });
    },
  };
  return { getTicketingService: () => service };
});

import App from "./App";

const snapshot = (level: string) => ({
  events: [],
  access: {
    level,
    finance: level !== "door" && level !== "none",
    platformAdmin: false,
    canManageTeam: level === "manager",
    doorOnly: level === "door",
  },
});

// The first full-dashboard render is slow when the whole suite runs in parallel on one machine.
describe("staff access gate", { timeout: 90_000 }, () => {
  beforeEach(() => {
    loads.pending.length = 0;
    loads.refresh.calls = 0;
    loads.refresh.next = null;
    auth.listeners.length = 0;
    window.history.replaceState(null, "", "/");
  });
  afterEach(() => vi.restoreAllMocks());

  it("never says 'no access' while the person's own access is still loading", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1));
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
    expect(screen.getByText("Loading Covert Tickets")).toBeInTheDocument();
    await act(async () => loads.pending[0]!.resolve(snapshot("manager")));
    await waitFor(() =>
      expect(screen.queryByText("Loading Covert Tickets")).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
  });

  it("signing in from the sign-in screen goes to loading, not 'no access'", async () => {
    const signedIn = auth.session;
    auth.session = null;
    try {
      render(<App />);
      expect(await screen.findByText("Staff sign in")).toBeInTheDocument();
      await act(async () => auth.listeners.forEach((listener) => listener("SIGNED_IN", signedIn)));
      await waitFor(() => expect(loads.pending.length).toBeGreaterThan(0));
      expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
      expect(screen.getByText("Loading Covert Tickets")).toBeInTheDocument();
    } finally {
      auth.session = signedIn;
    }
  });

  it("still tells people who really have no access", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1));
    await act(async () => loads.pending[0]!.resolve(snapshot("none")));
    expect(await screen.findByText("You don't have access yet")).toBeInTheDocument();
  });

  it("a failed access check offers a retry instead of 'no access'", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1));
    const failure = Object.assign(new Error("Couldn't check your Covert Tickets access."), {
      accessCheck: true,
    });
    await act(async () => loads.pending[0]!.reject(failure));
    expect(await screen.findByText("Couldn't check your access")).toBeInTheDocument();
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
    await act(async () => screen.getByRole("button", { name: "Try again" }).click());
    await waitFor(() => expect(loads.pending.length).toBe(2));
  });

  it("a sign-in token refresh doesn't reload everything", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1));
    await act(async () => loads.pending[0]!.resolve(snapshot("full")));
    await act(async () =>
      auth.listeners.forEach((listener) =>
        listener("TOKEN_REFRESHED", { user: { id: "user-1", email: "staff@example.com" } }),
      ),
    );
    expect(loads.pending.length).toBe(1);
  });

  it("checks access on every staff address, the bare address included", () => {
    const service = readFileSync(
      join(process.cwd(), "src/covert/services/SupabaseTicketingService.ts"),
      "utf8",
    );
    expect(service).not.toContain(
      'pathname.startsWith("/app") || window.location.pathname.startsWith("/scan")',
    );
    expect(service).toContain('path.startsWith("/events/")');
    expect(service).toContain("throw new AccessCheckError(");
  });

  it("coming back to the app reloads events, so new ones from Covert OS appear", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1));
    await act(async () => loads.pending[0]!.resolve(snapshot("manager")));
    await waitFor(() =>
      expect(screen.queryByText("Loading Covert Tickets")).not.toBeInTheDocument(),
    );
    const before = loads.refresh.calls;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    // The first focus within 10 seconds of loading is skipped; one after that reloads.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11_000);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    vi.useRealTimers();
    expect(loads.refresh.calls).toBeGreaterThan(before);
  });

  it("a ticket setup link for an event that isn't loaded yet fetches it and opens setup", async () => {
    window.history.replaceState(null, "", "/app/events/EV-NEW/setup");
    loads.refresh.next = {
      events: [
        {
          id: "EV-NEW",
          name: "Brand New Show",
          status: "Draft",
          date: "2027-02-01",
          tiers: [],
          promoCodes: [],
          ticketsSold: 0,
          revenue: 0,
          checkedIn: 0,
          isPast: false,
        },
      ],
    };
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1));
    await act(async () => loads.pending[0]!.resolve(snapshot("manager")));
    expect(await screen.findByText("Ticket setup")).toBeInTheDocument();
    expect(screen.getByText("Brand New Show")).toBeInTheDocument();
  });
});
