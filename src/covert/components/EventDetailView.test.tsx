import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicEventDetails } from "../types";

const service = { getPublicEventDetails: vi.fn() };
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { EventDetailView, mapQuery } from "./CustomerViews";

const event = {
  id: "EV-1",
  name: "Spring Clash",
  date: "2026-12-12",
  time: "20:00",
  venue: "Test Hall",
  city: "Atlanta",
  image: "",
  description: "",
  tiers: [{ id: "ga", name: "GA", price: 20, quantity: 100, sold: 0 }],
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

const renderPage = () =>
  render(
    <EventDetailView
      event={event}
      onBack={vi.fn()}
      onSelectTier={vi.fn()}
      onRequestVipTable={vi.fn()}
      onUnlockEvent={vi.fn()}
      userProfile={null}
      onQuickRSVP={vi.fn()}
      showToast={vi.fn()}
    />,
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.getPublicEventDetails.mockResolvedValue(details);
});

describe("fan event page", () => {
  it("shows the full date and time, with no calendar or 'View Location' buttons", async () => {
    renderPage();
    expect(screen.getByText("December 12, 2026 · 8:00 PM")).toBeInTheDocument();
    expect(screen.queryByText(/View Location/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Add to calendar/i)).not.toBeInTheDocument();
    await screen.findByText("123 Peachtree St NE, Atlanta, GA");
  });

  it("puts the map under the tickets and opens Google Maps directions", async () => {
    renderPage();
    const map = await screen.findByRole("link", { name: /Open directions to Test Hall in Google Maps/ });
    expect(map).toHaveAttribute(
      "href",
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent("Test Hall, 123 Peachtree St NE, Atlanta, GA")}`,
    );
    expect(map).toHaveAttribute("target", "_blank");
    const tier = screen.getByText("GA");
    // The map comes after the tickets in the page.
    expect(tier.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts a small 'Contact organizer' email link after the map", async () => {
    renderPage();
    const contact = await screen.findByRole("link", { name: /Contact Fourth Rope/ });
    expect(contact.getAttribute("href")).toBe(`mailto:hello@example.test?subject=${encodeURIComponent("Spring Clash")}`);
    const map = screen.getByRole("link", { name: /Open directions/ });
    expect(map.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("hides the contact link when the team hasn't set an email, and still maps venue and city", async () => {
    service.getPublicEventDetails.mockResolvedValue(null);
    renderPage();
    const map = await screen.findByRole("link", { name: /Open directions/ });
    expect(map.getAttribute("href")).toContain(encodeURIComponent("Test Hall, Atlanta"));
    expect(screen.queryByRole("link", { name: /Contact/ })).not.toBeInTheDocument();
  });
});

describe("mapQuery", () => {
  it("prefers the street address, then the map point, then venue and city", () => {
    expect(mapQuery({ venue: "Hall", city: "Atlanta" }, details)).toBe("Test Hall, 123 Peachtree St NE, Atlanta, GA");
    expect(mapQuery({ venue: "Hall", city: "Atlanta" }, { ...details, address: "" })).toBe("33.759,-84.388");
    expect(mapQuery({ venue: "Hall", city: "Atlanta" }, null)).toBe("Hall, Atlanta");
    expect(mapQuery({ venue: "", city: "" }, null)).toBe("");
  });
});
