import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IntegrationsStatus } from "../types";

const service = {
  getIntegrations: vi.fn(),
  connectEmailIntegration: vi.fn(),
  connectSmsIntegration: vi.fn(),
  testIntegration: vi.fn(),
  disconnectIntegration: vi.fn(),
  startPayoutOnboarding: vi.fn(),
  openPayoutDashboard: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { IntegrationsView } from "./IntegrationsView";

const base: IntegrationsStatus = {
  integrations: [],
  delivery: { scheduled: true, lastRunAt: new Date().toISOString(), lastFailed: 0, lastError: null, pendingJobs: 0 },
  platform: { email: null, sms: null, stripe: { ready: true, mode: "test" } },
  stripeAccount: null,
  checklist: null,
};
const withEmail: IntegrationsStatus = {
  ...base,
  integrations: [
    {
      channel: "email",
      provider: "resend",
      config: { fromEmail: "tickets@team.test", fromName: "Team" },
      status: "connected",
      verifiedAt: new Date().toISOString(),
      lastTestAt: null,
      lastError: null,
      connectedBy: "Jordan",
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  service.getIntegrations.mockResolvedValue(base);
});

describe("Settings › Integrations", () => {
  it("says what can't send yet and connects the team's email account", async () => {
    service.connectEmailIntegration.mockResolvedValue(withEmail);
    render(<IntegrationsView canManageMoney />);
    expect(await screen.findByText(/ticket emails and email campaigns can't send/)).toBeInTheDocument();
    expect(screen.getByText(/text campaigns and automations can't send/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "SendGrid" }));
    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "SG.key" } });
    fireEvent.change(screen.getByLabelText("From name"), { target: { value: "Team" } });
    fireEvent.change(screen.getByLabelText("From address"), { target: { value: "tickets@team.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect email" }));

    await waitFor(() =>
      expect(service.connectEmailIntegration).toHaveBeenCalledWith({
        provider: "sendgrid", apiKey: "SG.key", fromEmail: "tickets@team.test", fromName: "Team",
      }),
    );
    expect(await screen.findByText("From Team <tickets@team.test>")).toBeInTheDocument();
    expect(screen.getByText(/Connected. Send yourself a test/)).toBeInTheDocument();
  });

  it("shows the provider's reason when a connection is refused", async () => {
    service.connectSmsIntegration.mockRejectedValue(new Error("Twilio didn't accept that Account SID and Auth Token."));
    render(<IntegrationsView canManageMoney />);
    await screen.findByText("SMS · Twilio");
    fireEvent.change(screen.getByLabelText("Account SID"), { target: { value: "AC123" } });
    fireEvent.change(screen.getByLabelText("Auth Token"), { target: { value: "token" } });
    fireEvent.change(screen.getByLabelText("Send from"), { target: { value: "+15555550100" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect Twilio" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Twilio didn't accept");
  });

  it("sends a test through a connected account", async () => {
    service.getIntegrations.mockResolvedValue(withEmail);
    service.testIntegration.mockResolvedValue(withEmail);
    render(<IntegrationsView canManageMoney />);
    fireEvent.change(await screen.findByLabelText("Send a test email to"), { target: { value: "me@team.test" } });
    fireEvent.click(screen.getByRole("button", { name: /Send test/ }));
    await waitFor(() => expect(service.testIntegration).toHaveBeenCalledWith("email", "me@team.test"));
    expect(await screen.findByText("Test sent to me@team.test.")).toBeInTheDocument();
  });

  it("warns when automatic delivery isn't running and offers Stripe Connect", async () => {
    service.getIntegrations.mockResolvedValue({ ...base, delivery: { ...base.delivery!, scheduled: false, pendingJobs: 3 } });
    service.startPayoutOnboarding.mockRejectedValue(new Error("Stripe isn't set up yet."));
    render(<IntegrationsView canManageMoney />);
    expect(await screen.findByText("Automatic delivery isn't running yet")).toBeInTheDocument();
    expect(screen.getByText(/3 waiting/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Connect Stripe/ }));
    expect(await screen.findByText("Stripe isn't set up yet.")).toBeInTheDocument();
  });

  it("keeps paid-ticket setup closed until the platform turns payments on", async () => {
    service.getIntegrations.mockResolvedValue({ ...base, platform: { ...base.platform, stripe: { ready: false, mode: "off" } } });
    render(<IntegrationsView canManageMoney />);
    expect(await screen.findByText(/Card payments aren't switched on for the platform yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Connect Stripe/ })).not.toBeInTheDocument();
  });
});
