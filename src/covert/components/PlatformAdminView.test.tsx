import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformOverview } from "../types";

const service = {
  getPlatformOverview: vi.fn(),
  updatePlatformFees: vi.fn(),
  setOrganizationFeeOverride: vi.fn(),
  requestPlatformPayout: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { PlatformAdminView } from "./PlatformAdminView";

// The shipped defaults: 10% + $0.99, no cap; EventLink keeps 60% after a 2.9% + 30¢ estimate.
const overview: PlatformOverview = {
  settings: {
    bps: 1000,
    fixed: 0.99,
    currency: "USD",
    stripeMode: "test",
    version: 3,
    shareBps: 6000,
    stripeBps: 290,
    stripeFixed: 0.3,
    instantBps: 100,
    instantMin: 0.5,
    instantPassThrough: true,
    smsIncluded: 4000,
    smsOverageCents: 1.5,
  },
  configured: true,
  balance: { available: 0, pending: 0, instantAvailable: 0, currency: "USD" },
  fees: { fees: 0, feesRefunded: 0, netFees: 0, byOrganization: [], byEvent: [] },
  organizations: [],
  webhookFailures: 0,
  payouts: [],
  disputes: [],
};

// A row of the preview box (the box holding the example price).
const rowValue = (label: string) => {
  const preview = screen.getByLabelText("Example ticket price").closest("div")!;
  return within(preview).getByText(label).parentElement!.lastElementChild!.textContent;
};

beforeEach(() => {
  service.getPlatformOverview.mockReset().mockResolvedValue(overview);
  service.updatePlatformFees
    .mockReset()
    .mockImplementation(async (settings) => ({ ...overview, settings }));
});

describe("Platform › Fees", () => {
  it("previews the real split for a $25 ticket at the defaults", async () => {
    render(<PlatformAdminView showToast={vi.fn()} />);
    await screen.findByLabelText("EventLink share percent");
    // Fee $3.49 → buyer pays $28.49; Stripe ≈ $1.13 (promoter pays); EventLink keeps $1.42; promoter gets $25.94.
    expect(rowValue("Buyer pays")).toBe("$28.49");
    expect(rowValue("Service fee")).toBe("$3.49");
    expect(rowValue("Stripe's fee (est., paid by the promoter)")).toBe("−$1.13");
    expect(rowValue("EventLink keeps")).toBe("$1.42");
    expect(rowValue("Promoter receives")).toBe("$25.94");
  });

  it("saves every money setting together", async () => {
    render(<PlatformAdminView showToast={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("EventLink share percent"), {
      target: { value: "55" },
    });
    fireEvent.change(screen.getByLabelText("Instant payout minimum"), {
      target: { value: "0.75" },
    });
    fireEvent.click(screen.getByLabelText("Pass Stripe's instant payout cost on to promoters"));
    fireEvent.click(screen.getByRole("button", { name: "Save fee settings" }));
    await waitFor(() =>
      expect(service.updatePlatformFees).toHaveBeenCalledWith({
        bps: 1000,
        fixed: 0.99,
        currency: "USD",
        stripeMode: "test",
        shareBps: 5500,
        stripeBps: 290,
        stripeFixed: 0.3,
        instantBps: 100,
        instantMin: 0.75,
        instantPassThrough: false,
        smsIncluded: 4000,
        smsOverageCents: 1.5,
        version: 3,
      }),
    );
  });

  it("won't save a share over 100%", async () => {
    render(<PlatformAdminView showToast={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText("EventLink share percent"), {
      target: { value: "120" },
    });
    expect(screen.getByRole("button", { name: "Save fee settings" })).toBeDisabled();
    expect(screen.getByText(/the share 0 to 100/)).toBeInTheDocument();
  });

  it("sorts dispute rates highest first and flags the 0.75% boundary", async () => {
    service.getPlatformOverview.mockResolvedValue({
      ...overview,
      disputes: [
        {
          organizationId: "00000000-0000-0000-0000-000000000001",
          name: "Low Rate",
          paidOrders: 1000,
          disputes: 2,
          open: 1,
          won: 1,
          lost: 0,
          disputedAmount: 20,
          disputeRate: 0.2,
        },
        {
          organizationId: "00000000-0000-0000-0000-000000000002",
          name: "Flagged Rate",
          paidOrders: 400,
          disputes: 3,
          open: 1,
          won: 1,
          lost: 1,
          disputedAmount: 30,
          disputeRate: 0.75,
        },
      ],
    });
    render(<PlatformAdminView showToast={vi.fn()} />);
    await screen.findByText("Flagged Rate");
    const names = screen
      .getByText("Disputes by promoter")
      .parentElement!.nextElementSibling!.querySelectorAll("span:first-child");
    expect(names[0]).toHaveTextContent("Flagged Rate");
    expect(screen.getByLabelText("Flagged dispute rate")).toBeInTheDocument();
  });
});
