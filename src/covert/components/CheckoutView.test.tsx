import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Event, TicketTier } from "../types";

const service = {
  getLegalDocuments: vi.fn(),
  getFeeConfig: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { CheckoutView } from "./CustomerViews";

const tier: TicketTier = {
  id: "ga",
  name: "GA",
  price: 25,
  quantity: 100,
  sold: 0,
};
const event = {
  id: "event-1",
  name: "Trust Night",
  date: "2030-03-01",
  time: "20:00",
  venue: "The Hall",
  city: "Buffalo",
  image: "",
  status: "Live",
  tiers: [tier],
  promoCodes: [],
  ticketingPolicy: { refund: "Refunds are available until 48 hours before doors." },
} as Event;

beforeEach(() => {
  service.getLegalDocuments.mockReset().mockResolvedValue([
    {
      document: "buyer_terms",
      version: "2026-12-placeholder-v1",
      title: "Buyer Terms",
      publishedAt: "2026-12-01T00:00:00Z",
    },
  ]);
  service.getFeeConfig
    .mockReset()
    .mockResolvedValue({ bps: 1000, fixed: 0.99, paidCheckout: true });
});

describe("buyer checkout trust disclosures", () => {
  it("shows the refund policy, requires an unchecked box, and propagates Buyer Terms", async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(
      <CheckoutView
        event={event}
        tier={tier}
        quantity={1}
        onConfirm={onConfirm}
        onBack={vi.fn()}
        userProfile={{ name: "Fay Fan", email: "fay@example.test", phone: "7165550101" }}
        setUserProfile={vi.fn()}
        dataMode="mock"
      />,
    );
    expect(screen.getByText(event.ticketingPolicy.refund)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buyer Terms" })).toHaveAttribute(
      "href",
      "/legal/buyer-terms",
    );
    const agreement = screen.getByRole("checkbox", {
      name: /accept this event.*refund policy/i,
    });
    expect(agreement).not.toBeChecked();
    const confirm = await screen.findByRole("button", { name: /complete demo checkout/i });
    expect(confirm).toBeDisabled();
    fireEvent.click(agreement);
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0]?.[5]).toBe("2026-12-placeholder-v1");
  });
});
