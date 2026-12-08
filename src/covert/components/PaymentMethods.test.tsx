import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedCardsStatus } from "../types";

const service = { listSavedCards: vi.fn(), removeSavedCard: vi.fn(), addSavedCard: vi.fn() };
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { PaymentMethods } from "./CustomerViews";

const cards: SavedCardsStatus = {
  available: true,
  methods: [
    { id: "pm_1", brand: "visa", last4: "4242", expMonth: 8, expYear: 2028, wallet: null, expired: false },
    { id: "pm_2", brand: "mastercard", last4: "4444", expMonth: 1, expYear: 2024, wallet: "apple_pay", expired: true },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  service.listSavedCards.mockResolvedValue(cards);
  service.removeSavedCard.mockResolvedValue({ available: true, methods: [cards.methods[1]!] });
});

describe("fan profile › payment methods", () => {
  it("lists saved cards with expiry and wallet", async () => {
    render(<PaymentMethods showToast={vi.fn()} />);
    expect(await screen.findByText(/Visa •••• 4242/, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText("Expires 08/28")).toBeInTheDocument();
    expect(screen.getByText("via Apple Pay")).toBeInTheDocument();
    expect(screen.getByText("Expired 01/24")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add card/ })).toBeInTheDocument();
  });

  it("asks before removing a card", async () => {
    const toast = vi.fn();
    render(<PaymentMethods showToast={toast} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove card ending 4242" }));
    expect(service.removeSavedCard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(service.removeSavedCard).toHaveBeenCalledWith("pm_1"));
    await waitFor(() => expect(screen.queryByText(/Visa •••• 4242/)).not.toBeInTheDocument());
    expect(toast).toHaveBeenCalledWith("Card removed.");
  });

  it("explains when card payments aren't set up", async () => {
    service.listSavedCards.mockResolvedValue({ available: false, methods: [] });
    render(<PaymentMethods showToast={vi.fn()} />);
    expect(await screen.findByText(/Card payments aren't set up yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add card/ })).not.toBeInTheDocument();
  });
});
