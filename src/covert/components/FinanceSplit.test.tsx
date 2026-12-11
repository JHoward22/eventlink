import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Dispute, FinanceOverview, FinanceSummary } from "../types";

const service = {
  listDisputes: vi.fn(),
  submitDisputeEvidence: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { DisputesCard, PerTicketCard, RecentOrdersCard } from "./FinanceSplit";
import { WithdrawSheet } from "./FinancesView";

const overview: FinanceOverview = {
  stripeMode: "test",
  configured: true,
  account: {
    status: "ready",
    chargesEnabled: true,
    payoutsEnabled: true,
    detailsSubmitted: true,
    requirementsDue: [],
    instantEligible: true,
    currency: "USD",
  },
  balance: { available: 100, pending: 0, instantAvailable: 100, currency: "USD" },
  payouts: [],
  fee: {
    bps: 1000,
    fixed: 0.99,
    shareBps: 6000,
    stripeBps: 290,
    stripeFixedMinor: 30,
    instantBps: 100,
    instantMinMinor: 50,
    instantPassThrough: true,
  },
  payoutsInEventLink: true,
};

const dispute: Dispute = {
  id: "00000000-0000-4000-8000-0000000d1500",
  orderId: "ord-1",
  amountMinor: 3639,
  currency: "USD",
  reason: "fraudulent",
  status: "needs_response",
  evidenceDueBy: "2027-03-20T00:00:00Z",
  evidenceStaged: true,
  evidenceSubmittedAt: null,
  note: "",
  outcome: null,
  buyer: "Fay Fan",
  eventName: "Summer Slam",
  createdAt: "2027-03-10T00:00:00Z",
};

beforeEach(() => {
  service.listDisputes.mockReset();
  service.submitDisputeEvidence.mockReset();
});

describe("Your money per ticket", () => {
  it("shows the same split as the server for a $15 ticket", () => {
    render(<PerTicketCard overview={overview} />);
    const row = screen.getByText("$15.00").closest("tr")!;
    // Buyer pays $17.49; EventLink $1.01; Stripe about $0.81; promoter receives $15.67.
    expect(
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["$15.00", "$17.49", "$1.01", "$0.81", "$15.67"]);
  });
});

describe("Recent card orders", () => {
  it("lists EventLink's fee, Stripe's fee and what the promoter receives", () => {
    const summary = {
      recentOrders: [
        {
          orderId: "o1",
          eventId: "e1",
          at: "2027-03-01T00:00:00Z",
          buyer: "Fay Fan",
          total: 36.39,
          serviceFee: 3.99,
          eventLinkFee: 1.58,
          stripeFee: 1.36,
          stripeFeeEstimated: false,
          youReceive: 33.45,
          refunded: 0,
        },
      ],
    } as unknown as FinanceSummary;
    render(<RecentOrdersCard summary={summary} currency="USD" />);
    expect(screen.getByText("Fay Fan · $36.39")).toBeInTheDocument();
    expect(screen.getByText("EventLink fee $1.58 · Stripe fee $1.36")).toBeInTheDocument();
    expect(screen.getByText("$33.45")).toBeInTheDocument();
  });
});

describe("Disputes", () => {
  it("submits EventLink's evidence with the promoter's note, after confirming", async () => {
    service.listDisputes.mockResolvedValue([dispute]);
    service.submitDisputeEvidence.mockResolvedValue([
      { ...dispute, evidenceSubmittedAt: "2027-03-11T00:00:00Z", status: "under_review" },
    ]);
    const toast = vi.fn();
    render(<DisputesCard showToast={toast} />);
    expect(await screen.findByText("Fay Fan · $36.39")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/messaged us/), {
      target: { value: "Seen at the door." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit evidence" }));
    expect(service.submitDisputeEvidence).not.toHaveBeenCalled();
    expect(screen.getByText("Submitting is final. Send it now?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Submit evidence" }));
    await waitFor(() =>
      expect(service.submitDisputeEvidence).toHaveBeenCalledWith(dispute.id, "Seen at the door."),
    );
    expect(
      await screen.findByText("Evidence submitted. Waiting for the bank."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit evidence" })).not.toBeInTheDocument();
  });

  it("shows nothing when there are no disputes", async () => {
    service.listDisputes.mockResolvedValue([]);
    const { container } = render(<DisputesCard showToast={vi.fn()} />);
    await waitFor(() => expect(service.listDisputes).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Withdraw › Instant", () => {
  it("shows Stripe's instant fee at cost and leaves room for it in the balance", () => {
    render(<WithdrawSheet overview={overview} onClose={vi.fn()} onWithdraw={vi.fn()} />);
    expect(
      screen.getByText("Arrives in minutes · Stripe charges 1% (at least $0.50)"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Instant/ }));
    // $100 available: withdraw $99 so Stripe's $0.99 fee still fits.
    expect(screen.getByLabelText("Amount")).toHaveValue(99);
    expect(
      screen.getByText(/Stripe's instant fee: \$0\.99, taken from your balance \(EventLink adds/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Withdraw $99.00" })).toBeEnabled();
  });

  it("says nothing about a fee when the pass-through is off", () => {
    render(
      <WithdrawSheet
        overview={{ ...overview, fee: { ...overview.fee, instantPassThrough: false } }}
        onClose={vi.fn()}
        onWithdraw={vi.fn()}
      />,
    );
    expect(screen.getByText("Arrives in minutes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Instant/ }));
    expect(screen.queryByText(/Stripe's instant fee/)).not.toBeInTheDocument();
  });
});
