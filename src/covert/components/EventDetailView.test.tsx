import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEventDetails } from "../types";

const service = { getPublicEventDetails: vi.fn() };
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { EventDetailView, TicketSelectView, mapQuery } from "./CustomerViews";

const tiers = [
  {
    id: "ga",
    name: "GA",
    price: 20,
    quantity: 100,
    sold: 0,
    description: "General admission, standing room.",
    entitlements: [
      { code: "drink", name: "Welcome drink", kind: "other", quantity: 1, description: "" },
    ],
  },
  { id: "vip", name: "VIP", price: 80, quantity: 10, sold: 0 },
  { id: "rsvp", name: "Free RSVP", price: 0, kind: "rsvp", quantity: 50, sold: 0 },
];
const event = {
  id: "EV-1",
  name: "Spring Clash",
  date: "2026-12-12",
  time: "20:00",
  venue: "Test Hall",
  city: "Atlanta",
  image: "",
  description: "A night of championship wrestling.",
  tiers,
  promoCodes: [],
} as never;

const details: PublicEventDetails = {
  venue: "Test Hall",
  address: "123 Peachtree St NE",
  city: "Atlanta",
  region: "GA",
  country: "US",
  latitude: 33.759,
  longitude: -84.388,
  organizerName: "Fourth Rope",
  contactEmail: "hello@example.test",
};

const renderPage = (onChooseTickets = vi.fn()) =>
  render(
    <EventDetailView
      event={event}
      onBack={vi.fn()}
      onChooseTickets={onChooseTickets}
      showToast={vi.fn()}
    />,
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.getPublicEventDetails.mockResolvedValue(details);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

describe("fan event page", () => {
  it("shows the date and time, the description, then the map, then Contact organizer", async () => {
    renderPage();
    expect(screen.getByText("December 12, 2026 · 8:00 PM")).toBeInTheDocument();
    const about = screen.getByText("A night of championship wrestling.");
    const map = await screen.findByRole("button", { name: /View location for Test Hall/ });
    const contact = await screen.findByRole("link", { name: /Contact Fourth Rope/ });
    expect(about.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(map.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(contact.getAttribute("href")).toBe(
      `mailto:hello@example.test?subject=${encodeURIComponent("Spring Clash")}`,
    );
    fireEvent.click(map);
    expect(screen.queryByRole("button", { name: "Close location" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Swipe down to close location" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Swipe down to close location" })).toHaveClass(
      "w-[calc(100%+2rem)]",
      "min-h-16",
    );
    expect(
      screen
        .getAllByTitle("Map of Test Hall")
        .some((mapFrame) => mapFrame.classList.contains("co-dark-google-map")),
    ).toBe(true);
    expect(screen.getAllByTitle("Map of Test Hall")[0]).toHaveAttribute(
      "src",
      `https://maps.google.com/maps?q=${encodeURIComponent("Test Hall, 123 Peachtree St NE, Atlanta, GA")}&z=15&output=embed`,
    );
    const googleMaps = await screen.findByRole("link", { name: "Open in Google Maps" });
    expect(googleMaps).toHaveAttribute(
      "href",
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent("Test Hall, 123 Peachtree St NE, Atlanta, GA")}`,
    );
    expect(screen.getByRole("link", { name: "Open in Apple Maps" })).toHaveAttribute(
      "href",
      `https://maps.apple.com/?daddr=${encodeURIComponent("Test Hall, 123 Peachtree St NE, Atlanta, GA")}&dirflg=d`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy address" }));
    await waitFor(() =>
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        "123 Peachtree St NE, Atlanta, GA, US",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Swipe down to close location" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Location for Test Hall" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("has no tickets on the page itself, just one button to the ticket screen", async () => {
    const choose = vi.fn();
    renderPage(choose);
    expect(screen.queryByText("GA")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/promo or presale code/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/View Location|Add to calendar/i)).not.toBeInTheDocument();
    const getTickets = screen.getByRole("button", { name: /Get tickets · from \$20\.00/ });
    expect(getTickets).toHaveClass("co-fan-ticket-cta");
    expect(getTickets).not.toHaveClass("w-full");
    fireEvent.click(getTickets);
    expect(choose).toHaveBeenCalled();
    await screen.findByRole("button", { name: /View location/ });
  });

  it("uses the working no-key Google Maps embed for the preview and location sheet", async () => {
    renderPage();
    const location = await screen.findByRole("button", { name: /View location for Test Hall/ });
    expect(location.querySelector("iframe")).toHaveAttribute(
      "src",
      expect.stringContaining("output=embed"),
    );
    expect(location.querySelector("iframe")?.getAttribute("src")).not.toContain("key=");
    fireEvent.click(location);
    expect(screen.getAllByTitle("Map of Test Hall")).toHaveLength(2);
    expect(screen.getAllByTitle("Map of Test Hall")[1]).toHaveClass("co-dark-google-map");
  });

  it("past events say they've ended instead of selling", async () => {
    render(
      <EventDetailView
        event={{ ...(event as object), isPast: true, status: "Ended", tiers: [] } as never}
        onBack={vi.fn()}
        onChooseTickets={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    expect(screen.getByText("This event has ended.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Get tickets|RSVP/ })).not.toBeInTheDocument();
    await waitFor(() => expect(service.getPublicEventDetails).toHaveBeenCalled());
  });

  it("hides Contact organizer when the team hasn't set an email", async () => {
    service.getPublicEventDetails.mockResolvedValue(null);
    renderPage();
    const map = await screen.findByRole("button", { name: /View location/ });
    fireEvent.click(map);
    expect(await screen.findByRole("link", { name: "Open in Google Maps" })).toHaveAttribute(
      "href",
      expect.stringContaining(encodeURIComponent("Test Hall, Atlanta")),
    );
    expect(screen.queryByRole("link", { name: /Contact/ })).not.toBeInTheDocument();
  });
});

describe("ticket screen", () => {
  const renderTickets = (overrides: Record<string, unknown> = {}) => {
    const props = {
      event,
      onBack: vi.fn(),
      onContinue: vi.fn(),
      onUnlockEvent: vi.fn().mockRejectedValue(new Error("Access code is invalid or unavailable.")),
      onRequestVipTable: vi.fn(),
      userProfile: null,
      showToast: vi.fn(),
      ...overrides,
    };
    render(<TicketSelectView {...(props as never)} />);
    return props;
  };

  it("lists each ticket with its description and perks, with the code box on top", () => {
    renderTickets();
    const code = screen.getByLabelText("Password, promo or presale code");
    const ga = screen.getByText("GA");
    expect(ga.closest(".co-ticket-glass-tile")).not.toBeNull();
    expect(code.compareDocumentPosition(ga) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("General admission, standing room.")).toBeInTheDocument();
    expect(screen.getByText("Welcome drink")).toBeInTheDocument();
    expect(screen.getByText(/\$80\.00/)).toBeInTheDocument();
    expect(screen.getByText("Free")).toBeInTheDocument();
  });

  it("shows Continue to checkout only once tickets are picked", () => {
    const props = renderTickets();
    expect(screen.queryByRole("button", { name: /Continue/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Increase GA" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase GA" }));
    fireEvent.click(screen.getByRole("button", { name: /Continue to checkout · \$40\.00/ }));
    expect(props.onContinue).toHaveBeenCalledWith(expect.objectContaining({ id: "ga" }), 2, {});
    fireEvent.click(screen.getByRole("button", { name: "Decrease GA" }));
    fireEvent.click(screen.getByRole("button", { name: "Decrease GA" }));
    expect(screen.queryByRole("button", { name: /Continue/ })).not.toBeInTheDocument();
  });

  it("a free ticket continues without a price", () => {
    renderTickets();
    fireEvent.click(screen.getByRole("button", { name: "Increase Free RSVP" }));
    expect(screen.getByRole("button", { name: "Continue · 1 spot · Free" })).toBeInTheDocument();
  });

  it("a presale code unlocks hidden tickets and travels to checkout", async () => {
    const props = renderTickets({ onUnlockEvent: vi.fn().mockResolvedValue(undefined) });
    fireEvent.change(screen.getByLabelText("Password, promo or presale code"), {
      target: { value: "vip24" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Tickets unlocked.")).toBeInTheDocument();
    expect(props.onUnlockEvent).toHaveBeenCalledWith("EV-1", "VIP24");
    fireEvent.click(screen.getByRole("button", { name: "Increase VIP" }));
    fireEvent.click(screen.getByRole("button", { name: /Continue to checkout/ }));
    expect(props.onContinue).toHaveBeenCalledWith(expect.objectContaining({ id: "vip" }), 1, {
      accessCode: "VIP24",
    });
  });
});

describe("password-protected tickets", () => {
  const locked = {
    ...(event as object),
    tiers: [
      {
        id: "vip",
        name: "VIP",
        price: 80,
        quantity: 10,
        sold: 0,
        visibility: "code",
        accessCode: "VIP24",
      },
    ],
  } as never;

  it("hides code-only tickets on the event page and offers the password", () => {
    const onChooseTickets = vi.fn();
    render(
      <EventDetailView
        event={locked}
        onBack={vi.fn()}
        onChooseTickets={onChooseTickets}
        showToast={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Have a password? Enter it" }));
    expect(onChooseTickets).toHaveBeenCalled();
  });

  it("shows them once the password unlocks them", async () => {
    const props = {
      event: locked,
      dataMode: "mock",
      userProfile: null,
      showToast: vi.fn(),
      onBack: vi.fn(),
      onContinue: vi.fn(),
      onUnlockEvent: vi.fn().mockResolvedValue(undefined),
      onRequestVipTable: vi.fn(),
    };
    render(<TicketSelectView {...(props as never)} />);
    expect(screen.queryByRole("button", { name: "Increase VIP" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Password, promo or presale code"), {
      target: { value: "vip24" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Tickets unlocked.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Increase VIP" })).toBeInTheDocument();
  });
});

describe("mapQuery", () => {
  it("prefers the street address, then the map point, then venue and city", () => {
    expect(mapQuery({ venue: "Hall", city: "Atlanta" }, details)).toBe(
      "Test Hall, 123 Peachtree St NE, Atlanta, GA",
    );
    expect(mapQuery({ venue: "Hall", city: "Atlanta" }, { ...details, address: "" })).toBe(
      "33.759,-84.388",
    );
    expect(mapQuery({ venue: "Hall", city: "Atlanta" }, null)).toBe("Hall, Atlanta");
    expect(mapQuery({ venue: "", city: "" }, null)).toBe("");
  });
});
