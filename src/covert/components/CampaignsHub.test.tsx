import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Campaign } from "../types";

const service = { previewAudience: vi.fn(), getIntegrations: vi.fn() };
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { AlertsHubView } from "./AlertsCRMViews";

const event = { id: "EV-1", name: "Spring Clash", status: "Live", tiers: [], date: "2027-05-02" } as never;
const sent = (i: number, patch: Partial<Campaign> = {}): Campaign => ({
  id: `c${i}`,
  name: `Blast ${i}`,
  channel: i % 2 ? "sms" : "email",
  segment: "Ticket holders",
  message: `Message ${i}`,
  recipientCount: 10,
  deliveredCount: 10,
  failedCount: 0,
  sentAt: new Date(2026, 11 - Math.floor(i / 10), 1 + (i % 10)).toISOString(),
  deliveryRate: "",
  engagementRate: "",
  status: "sent",
  ...patch,
});

const renderHub = (campaigns: Campaign[] = []) =>
  render(
    <AlertsHubView
      customers={[]}
      events={[event]}
      campaigns={campaigns}
      onSendCampaign={vi.fn()}
      onDispatchCampaign={vi.fn()}
      onDeleteCampaign={vi.fn()}
      automations={[]}
      onToggleAutomation={vi.fn()}
      showToast={vi.fn()}
    />,
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.previewAudience.mockResolvedValue({ email: 0, sms: 0, unique: 0, matched: 0 });
});

describe("Campaigns", () => {
  it("splits New, Upcoming, Sent and Automations into tabs", () => {
    renderHub([sent(1), sent(2, { status: "scheduled", scheduledFor: new Date(Date.now() + 864e5).toISOString() })]);
    for (const name of [/^New$/, /Upcoming · 1/, /^Sent$/, /^Automations$/]) {
      expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    }
    expect(screen.getByText("Start with")).toBeInTheDocument();
    expect(screen.queryByText("Blast 1")).not.toBeInTheDocument();
  });

  it("explains why nobody can get the message instead of putting it on the button", async () => {
    renderHub();
    expect(
      await screen.findByText(/Nobody has a ticket to this event yet. Ticket buyers and RSVPs join this audience automatically./),
    ).toBeInTheDocument();
    const button = screen.getByRole("button", { name: /^Send$/ });
    expect(button).toBeDisabled();
    expect(screen.getByText("Write your message to continue.")).toBeInTheDocument();
  });

  it("offers the other channel when people match but haven't opted in to this one", async () => {
    service.previewAudience.mockImplementation((_def: unknown, channel: string) =>
      Promise.resolve(channel === "sms" ? { email: 0, sms: 0, unique: 0, matched: 12 } : { email: 9, sms: 0, unique: 9, matched: 12 }),
    );
    renderHub();
    expect(await screen.findByText(/12 people match, but none of them have opted in to SMS/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /Send by email instead · 9 people can get it/ }));
    await waitFor(() => expect(service.previewAudience).toHaveBeenLastCalledWith(expect.anything(), "email"));
  });

  it("groups sent messages by month, keeps rows compact and shows more on request", () => {
    renderHub(Array.from({ length: 20 }, (_, i) => sent(i)));
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    expect(screen.getByText("All · 20")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { expanded: false }).filter((b) => /Blast/.test(b.textContent || ""))).toHaveLength(15);
    fireEvent.click(screen.getByRole("button", { name: "Show 5 more" }));
    expect(screen.getAllByText(/^Blast \d+$/)).toHaveLength(20);
    expect(screen.queryByText("Message 3")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Blast 3/ }));
    expect(screen.getByText("Message 3")).toBeInTheDocument();
  });

  it("filters to messages that had failures", () => {
    renderHub([sent(1), sent(2, { failedCount: 3 })]);
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Had failures" }));
    expect(screen.getByText("Blast 2")).toBeInTheDocument();
    expect(screen.queryByText("Blast 1")).not.toBeInTheDocument();
  });

  it("lists upcoming messages with Send now and Cancel behind a tap", () => {
    renderHub([sent(4, { status: "scheduled", scheduledFor: new Date(Date.now() + 864e5).toISOString() })]);
    fireEvent.click(screen.getByRole("tab", { name: /Upcoming/ }));
    const row = screen.getByRole("button", { name: /Blast 4/ });
    expect(within(row).getByText(/^Sends /)).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.getByRole("button", { name: /Send now/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel Blast 4" })).toBeInTheDocument();
  });
});
