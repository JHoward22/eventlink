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
const demo = vi.hoisted(() => ({ enabled: false }));
const invites = vi.hoisted(() => ({ list: [] as unknown[], accepted: [] as string[] }));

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

// These tests cover the normal production access-routing contract. Global demo authentication has
// its own focused tests and deliberately changes the root route while the temporary switch is on.
vi.mock("./demo/demoMode", () => ({
  isGlobalDemoMode: () => demo.enabled,
  usesSupabaseAuthentication: (mode: string) => demo.enabled || mode === "supabase",
}));

vi.mock("./services", () => {
  const service = {
    mode: "supabase",
    bootstrap: () =>
      new Promise((resolve, reject) => {
        loads.pending.push({ resolve, reject });
      }),
    subscribeEventSignals: () => () => undefined,
    listMyInvitations: () => Promise.resolve(invites.list),
    acceptInvitation: (organizationId: string) => {
      invites.accepted.push(organizationId);
      return Promise.resolve();
    },
    declineInvitation: () => Promise.resolve(),
    getLegalDocuments: () =>
      Promise.resolve([
        {
          document: "promoter_agreement",
          version: "2026-12-placeholder-v1",
          title: "Promoter Agreement",
          publishedAt: "2026-12-01T00:00:00Z",
        },
        {
          document: "platform_terms",
          version: "2026-12-placeholder-v1",
          title: "Platform Terms",
          publishedAt: "2026-12-01T00:00:00Z",
        },
      ]),
    createOrganization: () => Promise.resolve({ id: "org-new", name: "New", slug: "new" }),
    getPublicOrganization: () =>
      Promise.resolve({
        id: "org-1",
        name: "Alpha Events",
        slug: "alpha-events",
        bio: "",
        links: [],
      }),
    getPublicExternalListings: () => Promise.resolve([]),
    refreshEventData: () => {
      loads.refresh.calls += 1;
      return Promise.resolve(loads.refresh.next ?? { events: [] });
    },
  };
  return { getTicketingService: () => service };
});

import App from "./App";

/** Releases every load started so far (the store starts one before sign-in is known). */
const resolveAll = async (value: unknown) => {
  await act(async () => loads.pending.forEach((load) => load.resolve(value)));
};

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
    invites.list = [];
    invites.accepted = [];
    demo.enabled = false;
    // Staff screens live under /app; the main address is the fan store.
    window.history.replaceState(null, "", "/app");
  });
  afterEach(() => vi.restoreAllMocks());

  it("never says 'no access' while the person's own access is still loading", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
    expect(screen.getByText("Loading Covert Tickets")).toBeInTheDocument();
    await act(async () => loads.pending[0]!.resolve(snapshot("manager")));
    await waitFor(() =>
      expect(screen.queryByText("Loading Covert Tickets")).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
  });

  it("signed out on a staff page: sign in on the store, then back to operations", async () => {
    const signedIn = auth.session;
    auth.session = null;
    window.history.replaceState(null, "", "/app/finances");
    try {
      render(<App />);
      await waitFor(() => expect(window.location.pathname).toBe("/"));
      expect(new URLSearchParams(window.location.search).get("next")).toBe("/app/finances");
      expect(await screen.findByText("Create your account")).toBeInTheDocument();
      await act(async () => auth.listeners.forEach((listener) => listener("SIGNED_IN", signedIn)));
      await waitFor(() => expect(loads.pending.length).toBeGreaterThan(0), { timeout: 5000 });
      await act(async () => loads.pending.at(-1)!.resolve(snapshot("manager")));
      await waitFor(() => expect(window.location.pathname).toBe("/app/finances"));
    } finally {
      auth.session = signedIn;
    }
  });

  it("a promoter's page opens signed out, on the fan side, with no sign-in", async () => {
    const signedIn = auth.session;
    auth.session = null;
    window.history.replaceState(null, "", "/alpha-events");
    try {
      render(<App />);
      await waitFor(() => expect(loads.pending.length).toBeGreaterThan(0), { timeout: 5000 });
      await resolveAll(snapshot("none"));
      expect(await screen.findByRole("heading", { name: "Alpha Events" })).toBeInTheDocument();
      expect(window.location.pathname).toBe("/alpha-events");
      expect(window.location.search).toBe("");
      expect(screen.queryByText("Create your account")).not.toBeInTheDocument();
    } finally {
      auth.session = signedIn;
    }
  });

  it("a signed-in manager on a promoter's page stays on it (no jump to operations)", async () => {
    window.history.replaceState(null, "", "/alpha-events");
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBeGreaterThan(0), { timeout: 5000 });
    await resolveAll(snapshot("manager"));
    expect(await screen.findByRole("heading", { name: "Alpha Events" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/alpha-events");
  });

  it("a signed-in person with no team can create an organization", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
    await act(async () => loads.pending[0]!.resolve(snapshot("none")));
    expect(await screen.findByText("Create your organization")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app");
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
  });

  it("someone invited to a team chooses to join instead of being sent to the store", async () => {
    invites.list = [
      {
        organizationId: "org-beta",
        organizationName: "Beta Nights",
        organizationSlug: "beta",
        logoUrl: null,
        invitedBy: "Bob",
        invitedAt: "2026-12-10T12:00:00Z",
        expiresAt: "2026-12-17T12:00:00Z",
      },
    ];
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
    await act(async () => loads.pending[0]!.resolve(snapshot("none")));
    const join = await screen.findByRole("button", { name: "Join Beta Nights" });
    expect(window.location.pathname).toBe("/app");
    await act(async () => join.click());
    await waitFor(() => expect(invites.accepted).toEqual(["org-beta"]));
    // Accepting reloads their access for the team they joined, without bouncing them to the store.
    await waitFor(() => expect(loads.pending.length).toBe(2), { timeout: 5000 });
    expect(window.location.pathname).toBe("/app");
    await act(async () => loads.pending[1]!.resolve(snapshot("door")));
    await waitFor(() => expect(window.location.pathname).toBe("/scan"));
  });

  it("the main address is the fan store; a signed-in manager is taken to operations", async () => {
    window.history.replaceState(null, "", "/");
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(2), { timeout: 5000 });
    await resolveAll(snapshot("manager"));
    await waitFor(() => expect(window.location.pathname).toBe("/app"));
  });

  it("global demo keeps the staff fan-store preview on the customer experience", async () => {
    demo.enabled = true;
    window.history.replaceState(null, "", "/?preview=staff");
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
    await act(async () => loads.pending[0]!.resolve(snapshot("owner")));
    const profileButtons = await screen.findAllByRole("button", { name: /Profile/ });
    expect(profileButtons.length).toBeGreaterThan(0);
    expect(new URLSearchParams(window.location.search).get("preview")).toBe("staff");
    expect(screen.getByRole("button", { name: "Operations" })).toBeInTheDocument();
    await act(async () => profileButtons[0]!.click());
    expect(await screen.findByRole("heading", { name: "Demo Guest" })).toBeInTheDocument();
  });

  it("door crew signing in on the main address only get the scanner", async () => {
    window.history.replaceState(null, "", "/");
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(2), { timeout: 5000 });
    await resolveAll(snapshot("door"));
    await waitFor(() => expect(window.location.pathname).toBe("/scan"));
  });

  it("a fan signed in on the main address stays on the fan store", async () => {
    window.history.replaceState(null, "", "/");
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(2), { timeout: 5000 });
    await resolveAll(snapshot("none"));
    expect((await screen.findAllByRole("button", { name: /Profile/ })).length).toBeGreaterThan(0);
    expect(window.location.pathname).toBe("/");
    expect(screen.queryByText("Operations")).not.toBeInTheDocument();
  });

  it("a failed access check offers a retry instead of 'no access'", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
    const failure = Object.assign(new Error("Couldn't check your Covert Tickets access."), {
      accessCheck: true,
    });
    await act(async () => loads.pending[0]!.reject(failure));
    expect(await screen.findByText("Couldn't check your access")).toBeInTheDocument();
    expect(screen.queryByText("You don't have access yet")).not.toBeInTheDocument();
    await act(async () => screen.getByRole("button", { name: "Try again" }).click());
    await waitFor(() => expect(loads.pending.length).toBe(2), { timeout: 5000 });
  });

  it("a sign-in token refresh doesn't reload everything", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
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
    expect(service).toContain("return isFanRoute(path);");
    expect(service).toContain("throw new AccessCheckError(");
  });

  it("coming back to the app reloads events, so new ones from Covert OS appear", async () => {
    render(<App />);
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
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

  it("a ticket setup link for an event that isn't loaded yet fetches it and opens its Tickets tab", async () => {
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
    await waitFor(() => expect(loads.pending.length).toBe(1), { timeout: 5000 });
    await act(async () => loads.pending[0]!.resolve(snapshot("manager")));
    expect(await screen.findByText("Edit Event")).toBeInTheDocument();
    expect(screen.getByText("Brand New Show")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Tickets" })).toHaveAttribute("aria-selected", "true");
  });
});
