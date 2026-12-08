import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventLink } from "../types";

const service = { listEventLinks: vi.fn(), saveEventLink: vi.fn() };
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { TrackingLinksPanel, linkUrl } from "./TrackingLinksPanel";

const event = { id: "EV-1", name: "Spring Clash", publicSlug: "spring-clash", tiers: [] } as never;
const link = (patch: Partial<EventLink> = {}): EventLink => ({
  id: "l1", code: "instagram-bio", name: "Instagram bio", utmSource: "", utmMedium: "", utmCampaign: "",
  createdAt: new Date().toISOString(), archivedAt: null, visits: 40, orders: 6, tickets: 10, sales: 450, ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  service.listEventLinks.mockResolvedValue([link(), link({ id: "l2", code: "old-flyer", name: "Old flyer", archivedAt: new Date().toISOString(), visits: 3, orders: 0, tickets: 0, sales: 0 })]);
});

describe("Tracking links", () => {
  it("shows each link's results and the totals", async () => {
    render(<TrackingLinksPanel event={event} />);
    expect(await screen.findByText("Instagram bio")).toBeInTheDocument();
    expect(screen.getByText(/15% bought/)).toBeInTheDocument();
    expect(screen.getByText(/From links:/)).toHaveTextContent("From links: 43 visits · 6 orders · $450 in ticket sales");
    expect(screen.queryByText("Old flyer")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Show archived links · 1/ }));
    expect(screen.getByText("Old flyer")).toBeInTheDocument();
  });

  it("creates a link with an optional code and UTM tags", async () => {
    service.saveEventLink.mockResolvedValue([link({ id: "l3", code: "mike", name: "Promoter: Mike" })]);
    render(<TrackingLinksPanel event={event} />);
    await screen.findByText("Instagram bio");
    fireEvent.change(screen.getByPlaceholderText(/Instagram bio, Flyer QR/), { target: { value: "Promoter: Mike" } });
    fireEvent.click(screen.getByRole("button", { name: /Custom code and UTM tags/ }));
    fireEvent.change(screen.getByPlaceholderText("mike"), { target: { value: "Mike!" } });
    fireEvent.change(screen.getByPlaceholderText("instagram"), { target: { value: "ig" } });
    fireEvent.click(screen.getByRole("button", { name: /Create link/ }));
    await waitFor(() =>
      expect(service.saveEventLink).toHaveBeenCalledWith("EV-1", {
        name: "Promoter: Mike", code: "mike", utmSource: "ig", utmMedium: "", utmCampaign: "",
      }),
    );
    expect(await screen.findByText(/Link “Promoter: Mike” created/)).toBeInTheDocument();
  });

  it("archives a link and shows why a save failed", async () => {
    service.saveEventLink.mockRejectedValueOnce(new Error("Access denied"));
    render(<TrackingLinksPanel event={event} />);
    await screen.findByText("Instagram bio");
    fireEvent.click(screen.getByRole("button", { name: /^Archive$/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Access denied");
    expect(service.saveEventLink).toHaveBeenCalledWith("EV-1", { id: "l1", name: "Instagram bio", archived: true });
  });

  it("adds UTM tags to the shared address", () => {
    expect(linkUrl(event, { code: "mike", utmSource: "ig", utmMedium: "social", utmCampaign: "" }, "https://tix.example")).toBe(
      "https://tix.example/events/spring-clash?ref=mike&utm_source=ig&utm_medium=social",
    );
  });
});
