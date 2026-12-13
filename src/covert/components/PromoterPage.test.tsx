import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Event, ExternalListing, MyOrganization, PublicOrganization } from "../types";

const service = {
  getPublicOrganization: vi.fn(),
  getPublicExternalListings: vi.fn(),
  getPublicEventDetails: vi.fn(),
  getMyOrganization: vi.fn(),
  updateOrganization: vi.fn(),
  checkSlugAvailable: vi.fn(),
  listExternalListings: vi.fn(),
  saveExternalListing: vi.fn(),
  deleteExternalListing: vi.fn(),
  uploadBrandImage: vi.fn(),
  getEventbriteStatus: vi.fn(),
  listEventbriteEvents: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { CustomerLayout } from "./CustomerViews";
import { PublicPageSettings } from "./PublicPageSettings";

const org: PublicOrganization = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Alpha Events",
  slug: "alpha-events",
  bio: "Wrestling and hip-hop in Buffalo.",
  links: [{ kind: "instagram", url: "https://instagram.com/alpha" }],
};
const future = (days: number) => new Date(Date.now() + days * 86400000);
const listing: ExternalListing = {
  id: "l1",
  platform: "posh",
  title: "Rooftop Day Party",
  startsAt: future(3).toISOString(),
  venue: "The Terrace",
  city: "Buffalo",
  ticketUrl: "https://posh.vip/e/rooftop",
  hidden: false,
};
const eventlinkEvent = {
  id: "ev1",
  name: "Alpha Night",
  date: future(5).toISOString().slice(0, 10),
  time: "20:00",
  venue: "Hall",
  city: "Buffalo",
  status: "Live",
  isPast: false,
  category: "Wrestling",
  image: "",
  tiers: [],
  ticketsSold: 0,
  checkedIn: 0,
} as unknown as Event;

const renderPage = (mode: "supabase" | "demo" = "supabase") =>
  render(
    <CustomerLayout
      events={[eventlinkEvent]}
      tickets={[]}
      onPurchaseComplete={vi.fn()}
      onUnlockEvent={vi.fn()}
      onClaimOrder={vi.fn()}
      onRequestCancellation={vi.fn()}
      onRequestVipTable={vi.fn()}
      userProfile={null}
      setUserProfile={vi.fn()}
      showToast={vi.fn()}
      dataMode={mode}
      authMode={mode}
    />,
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.getPublicEventDetails.mockResolvedValue(null);
  window.history.replaceState(null, "", "/alpha-events");
});
afterEach(() => window.history.replaceState(null, "", "/"));

describe("a promoter's page", () => {
  it("shows the profile, links and both kinds of events by date; other platforms open in a new tab", async () => {
    service.getPublicOrganization.mockResolvedValue(org);
    service.getPublicExternalListings.mockResolvedValue([listing]);
    renderPage();
    expect(await screen.findByRole("heading", { name: "Alpha Events" })).toBeInTheDocument();
    expect(screen.getByText("Wrestling and hip-hop in Buffalo.")).toBeInTheDocument();
    const insta = screen.getByRole("link", { name: /Instagram/ });
    expect(insta).toHaveAttribute("href", "https://instagram.com/alpha");
    expect(insta).toHaveAttribute("rel", expect.stringContaining("noopener"));
    const out = await screen.findByRole("link", { name: /Rooftop Day Party: Tickets on Posh/ });
    expect(out).toHaveAttribute("href", "https://posh.vip/e/rooftop");
    expect(out).toHaveAttribute("target", "_blank");
    expect(out).toHaveAttribute("rel", "noopener noreferrer");
    // The Posh event (3 days out) comes before the EventLink one (5 days out).
    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["Rooftop Day Party", "Alpha Night"]);
    expect(service.getPublicOrganization).toHaveBeenCalledWith("alpha-events");
    await waitFor(() => expect(document.title).toBe("Alpha Events"));
  });

  it("an address nobody has shows that, never another promoter's events", async () => {
    service.getPublicOrganization.mockResolvedValue(null);
    service.getPublicExternalListings.mockResolvedValue([]);
    window.history.replaceState(null, "", "/nobody-here");
    renderPage();
    expect(await screen.findByText("This page doesn't exist")).toBeInTheDocument();
    expect(screen.queryByText("Alpha Night")).toBeNull();
  });

  it("keeps the selling prompt off Home and places it on Profile", async () => {
    window.history.replaceState(null, "", "/");
    renderPage("demo");
    expect(screen.queryByRole("link", { name: "Sell tickets" })).toBeNull();
    const profileButtons = screen.getAllByRole("button", { name: "Profile" });
    fireEvent.click(profileButtons[0]!);
    expect(await screen.findByRole("link", { name: "Sell tickets" })).toHaveAttribute(
      "href",
      "/app",
    );
  });

  it("restores the exact previous fan page from browser history", async () => {
    service.getPublicOrganization.mockResolvedValue(org);
    service.getPublicExternalListings.mockResolvedValue([]);
    renderPage();
    const cardTitle = await screen.findByRole("heading", { name: "Alpha Night" });
    fireEvent.click(cardTitle.closest("button")!);
    expect(
      await screen.findByRole("button", { name: /View location for Hall/ }),
    ).toBeInTheDocument();
    expect(window.history.state.eventlinkUi.view).toMatchObject({
      stage: "event",
      eventId: "ev1",
    });

    window.history.replaceState(
      {
        covertDepth: 0,
        eventlinkUi: {
          scope: "fan",
          view: { fanNav: "home", profilePage: null, stage: "root" },
        },
      },
      "",
      "/alpha-events",
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /View location for Hall/ }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("heading", { name: "Alpha Night" })).toBeInTheDocument();
  });
});

describe("Settings › Public page", () => {
  const me: MyOrganization = { ...org, canEditProfile: true, canManageListings: true };

  it("checks a new address and saves the profile", async () => {
    service.getMyOrganization.mockResolvedValue(me);
    service.listExternalListings.mockResolvedValue([]);
    service.checkSlugAvailable.mockResolvedValue(true);
    service.updateOrganization.mockResolvedValue({ ...me, slug: "alpha-live", bio: "New" });
    render(<PublicPageSettings onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Page address"), {
      target: { value: "Alpha-Live!" },
    });
    expect(screen.getByLabelText("Page address")).toHaveValue("alpha-live");
    expect(await screen.findByText(/Available/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Bio/), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() =>
      expect(service.updateOrganization).toHaveBeenCalledWith(
        expect.objectContaining({ slug: "alpha-live", bio: "New" }),
      ),
    );
  });

  it("only https links can be saved", async () => {
    service.getMyOrganization.mockResolvedValue(me);
    service.listExternalListings.mockResolvedValue([]);
    render(<PublicPageSettings onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("Instagram link"), {
      target: { value: "http://insecure" },
    });
    expect(screen.getByText("Links start with https://")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save profile" })).toBeDisabled();
  });

  it("someone who isn't the owner sees the profile but can't change it", async () => {
    service.getMyOrganization.mockResolvedValue({ ...me, canEditProfile: false });
    service.listExternalListings.mockResolvedValue([]);
    render(<PublicPageSettings onBack={vi.fn()} />);
    expect(await screen.findByText(/Only your organization's owner/)).toBeInTheDocument();
    expect(screen.getByLabelText("Page address")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save profile" })).toBeNull();
  });

  it("adds Eventbrite events from the connected account", async () => {
    service.getMyOrganization.mockResolvedValue(me);
    service.listExternalListings.mockResolvedValue([]);
    service.getEventbriteStatus.mockResolvedValue({
      available: true,
      connected: true,
      account: "Alpha",
    });
    service.listEventbriteEvents.mockResolvedValue([
      {
        id: "777",
        name: "Alpha on Eventbrite",
        start: "2030-05-01T20:00:00",
        status: "live",
        url: "https://www.eventbrite.com/e/777",
      },
    ]);
    service.saveExternalListing.mockResolvedValue({});
    render(<PublicPageSettings onBack={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add from Eventbrite" }));
    const row = (await screen.findByText(/Alpha on Eventbrite/)).parentElement!;
    fireEvent.click(within(row).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(service.saveExternalListing).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "eventbrite",
          title: "Alpha on Eventbrite",
          ticketUrl: "https://www.eventbrite.com/e/777",
          externalRef: "777",
        }),
      ),
    );
  });

  it("adds an event by hand", async () => {
    service.getMyOrganization.mockResolvedValue(me);
    service.listExternalListings.mockResolvedValue([]);
    service.saveExternalListing.mockResolvedValue({});
    render(<PublicPageSettings onBack={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add an event/ }));
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Day Party" } });
    fireEvent.change(screen.getByLabelText("Date and time"), {
      target: { value: "2030-06-01T14:00" },
    });
    fireEvent.change(screen.getByLabelText("Ticket link"), {
      target: { value: "https://posh.vip/e/day" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(service.saveExternalListing).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "posh",
          title: "Day Party",
          ticketUrl: "https://posh.vip/e/day",
        }),
      ),
    );
  });
});
