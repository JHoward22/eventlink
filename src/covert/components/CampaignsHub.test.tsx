import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Campaign } from "../types";

const service = {
  previewAudience: vi.fn(),
  getIntegrations: vi.fn(),
  sendTestMessage: vi.fn(),
  getSmsUsage: vi.fn(),
};
const usage = (patch = {}) => ({
  month: "2026-12-01",
  used: 1240,
  messages: 950,
  paused: 0,
  included: 4000,
  remaining: 2760,
  credits: 0,
  creditsUsed: 0,
  pricePerTextCenticents: 150,
  capped: true,
  overCap: false,
  ...patch,
});
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { AlertsHubView } from "./AlertsCRMViews";

const event = {
  id: "EV-1",
  name: "Spring Clash",
  status: "Live",
  tiers: [],
  date: "2099-05-02",
  venue: "Hall",
  doorsTime: "19:00",
  timezone: "America/New_York",
} as never;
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
  service.getSmsUsage.mockResolvedValue(usage());
});

describe("Campaigns", () => {
  it("splits New, Upcoming, Sent and Automations into tabs", () => {
    renderHub([
      sent(1),
      sent(2, { status: "scheduled", scheduledFor: new Date(Date.now() + 864e5).toISOString() }),
    ]);
    for (const name of [/^New$/, /Upcoming · 1/, /^Sent$/, /^Automations$/]) {
      expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    }
    expect(screen.getByText("Start with")).toBeInTheDocument();
    expect(screen.queryByText("Blast 1")).not.toBeInTheDocument();
  });

  it("explains why nobody can get the message instead of putting it on the button", async () => {
    renderHub();
    expect(
      await screen.findByText(
        /Nobody has a ticket to this event yet. Ticket buyers and RSVPs join this audience automatically./,
      ),
    ).toBeInTheDocument();
    const button = screen.getByRole("button", { name: /^Send$/ });
    expect(button).toBeDisabled();
    expect(screen.getByText("Write your message to continue.")).toBeInTheDocument();
  });

  it("offers the other channel when people match but haven't opted in to this one", async () => {
    service.previewAudience.mockImplementation((_def: unknown, channel: string) =>
      Promise.resolve(
        channel === "sms"
          ? { email: 0, sms: 0, unique: 0, matched: 12 }
          : { email: 9, sms: 0, unique: 9, matched: 12 },
      ),
    );
    renderHub();
    expect(
      await screen.findByText(/12 people match, but none of them have opted in to SMS/),
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: /Send by email instead · 9 people can get it/ }),
    );
    await waitFor(() =>
      expect(service.previewAudience).toHaveBeenLastCalledWith(expect.anything(), "email"),
    );
  });

  it("groups sent messages by month, keeps rows compact and shows more on request", () => {
    renderHub(Array.from({ length: 20 }, (_, i) => sent(i)));
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    expect(screen.getByText("All · 20")).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button", { expanded: false })
        .filter((b) => /Blast/.test(b.textContent || "")),
    ).toHaveLength(15);
    fireEvent.click(screen.getByRole("button", { name: "Show 5 more" }));
    expect(screen.getAllByText(/^Blast \d+$/)).toHaveLength(20);
    expect(screen.queryByText("Message 3")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Blast 3/ }));
    expect(screen.getByText("Message 3")).toBeInTheDocument();
  }, 20000);

  it("filters to messages that had failures", () => {
    renderHub([sent(1), sent(2, { failedCount: 3 })]);
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Had failures" }));
    expect(screen.getByText("Blast 2")).toBeInTheDocument();
    expect(screen.queryByText("Blast 1")).not.toBeInTheDocument();
  });

  it("lists upcoming messages with Send now and Cancel behind a tap", () => {
    renderHub([
      sent(4, { status: "scheduled", scheduledFor: new Date(Date.now() + 864e5).toISOString() }),
    ]);
    fireEvent.click(screen.getByRole("tab", { name: /Upcoming/ }));
    const row = screen.getByRole("button", { name: /Blast 4/ });
    expect(within(row).getByText(/^Sends /)).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.getByRole("button", { name: /Send now/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel Blast 4" })).toBeInTheDocument();
  });

  it("shows each sent message's results: sent, opened, clicked and failed", () => {
    renderHub([
      sent(2, {
        channel: "email",
        deliveredCount: 200,
        emailSentCount: 200,
        openCount: 90,
        clickCount: 30,
        failedCount: 4,
      }),
    ]);
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    const row = screen.getByRole("button", { name: /Blast 2/ });
    expect(
      within(row).getByText(/200 sent · 45% opened · 15% clicked · 4 failed/),
    ).toBeInTheDocument();
    fireEvent.click(row);
    const results = screen.getByLabelText("Results");
    expect(within(results).getByText("Opened")).toBeInTheDocument();
    expect(within(results).getByText("45%")).toBeInTheDocument();
    expect(within(results).getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText(/Opens are approximate/)).toBeInTheDocument();
  });

  it("texts show Twilio-confirmed deliveries and no open rate", () => {
    renderHub([
      sent(3, {
        channel: "sms",
        deliveredCount: 50,
        confirmedCount: 48,
        clickCount: 5,
        emailSentCount: 0,
      }),
    ]);
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    fireEvent.click(screen.getByRole("button", { name: /Blast 3/ }));
    const results = screen.getByLabelText("Results");
    expect(within(results).getByText("Texts delivered")).toBeInTheDocument();
    expect(within(results).queryByText("Opened")).not.toBeInTheDocument();
  });

  it("shows this month's texts and warns before a text blast goes past them", async () => {
    service.getSmsUsage.mockResolvedValue(usage({ used: 3990, remaining: 10 }));
    service.previewAudience.mockResolvedValue({ email: 0, sms: 25, unique: 25, matched: 25 });
    renderHub();
    fireEvent.click(screen.getByRole("button", { name: "Doors tonight" }));
    expect(await screen.findByText("Texts this month: 3,990 of 4,000")).toBeInTheDocument();
    expect(await screen.findByText(/× 25 people/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /won't get the text unless you buy more. Emails still go./,
    );
    expect(screen.getByRole("button", { name: "Buy more texts" })).toBeInTheDocument();
  });

  it("sends a test of the message, with sample names filled in", async () => {
    service.sendTestMessage.mockResolvedValue(undefined);
    renderHub();
    fireEvent.click(screen.getByRole("button", { name: "Doors tonight" }));
    fireEvent.change(screen.getByLabelText("Send a test to"), {
      target: { value: "+15555550100" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send test/ }));
    await waitFor(() => expect(service.sendTestMessage).toHaveBeenCalled());
    const sentTest = service.sendTestMessage.mock.calls[0][0];
    expect(sentTest.channel).toBe("sms");
    expect(sentTest.to).toBe("+15555550100");
    expect(sentTest.message).toContain("Spring Clash");
    expect(sentTest.message).not.toContain("{{");
    expect(await screen.findByText(/Test sent to \+15555550100/)).toBeInTheDocument();
  });

  it("shows why a test didn't send", async () => {
    service.sendTestMessage.mockRejectedValue(
      new Error("SMS delivery is not set up. Connect Twilio in Settings › Integrations."),
    );
    renderHub();
    fireEvent.click(screen.getByRole("button", { name: "Doors tonight" }));
    fireEvent.change(screen.getByLabelText("Send a test to"), {
      target: { value: "+15555550100" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send test/ }));
    expect(await screen.findByText(/Connect Twilio in Settings/)).toBeInTheDocument();
  });

  it("suggests send times for the template and fills in the schedule", () => {
    renderHub();
    fireEvent.click(screen.getByRole("button", { name: "Doors tonight" }));
    const chip = screen.getByRole("button", { name: /3 hours before doors/ });
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Send at")).toHaveValue(
      (() => {
        const at = new Date("2099-05-02T20:00:00Z");
        const pad = (n: number) => String(n).padStart(2, "0");
        return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
      })(),
    );
  });

  it("on an event's Marketing tab shows only that event's messages and automations", () => {
    const other = {
      id: "EV-2",
      name: "Other Show",
      status: "Live",
      tiers: [],
      date: "2099-06-01",
    } as never;
    render(
      <AlertsHubView
        embedded
        lockedEventId="EV-1"
        customers={[]}
        events={[event, other]}
        campaigns={[sent(1, { eventId: "EV-1" }), sent(2, { eventId: "EV-2" })]}
        onSendCampaign={vi.fn()}
        automations={
          [
            {
              id: "a1",
              name: "Mine",
              eventId: "EV-1",
              enabled: true,
              triggerKind: "before_doors",
              delaySeconds: -3600,
              channel: "sms",
              template: "x",
              sentCount: 0,
            },
            {
              id: "a2",
              name: "Every event",
              enabled: true,
              triggerKind: "order_confirmed",
              delaySeconds: 0,
              channel: "email",
              template: "y",
              sentCount: 0,
            },
          ] as never
        }
        onToggleAutomation={vi.fn()}
        onUpdateAutomation={vi.fn()}
        onCreateAutomation={vi.fn()}
        onDeleteAutomation={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Campaigns" })).not.toBeInTheDocument();
    expect(screen.getByText(/About/)).toHaveTextContent("About Spring Clash");
    expect(screen.queryByLabelText("About which event")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^Sent$/ }));
    expect(screen.getByText("Blast 1")).toBeInTheDocument();
    expect(screen.queryByText("Blast 2")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^Automations · 1$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Help: Automations" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /for this event only\. 1 more for every event also apply/,
    );
  });
});
