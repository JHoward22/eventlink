import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ScanLogEntry } from "../types";

const service = {
  listExternalTickets: vi.fn(),
  getScanLog: vi.fn(),
  getEventbriteStatus: vi.fn(),
  importExternalTickets: vi.fn(),
  getOrderEvidence: vi.fn(),
  getPoshCapture: vi.fn(),
  connectEventbrite: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { EventDoorPanel } from "./EventDoorPanel";

const event = { id: "EV-1", name: "Spring Clash", tiers: [] } as never;
const log: ScanLogEntry[] = [
  {
    id: "s1",
    occurredAt: "2027-03-01T23:00:00Z",
    action: "check_in",
    result: "accepted",
    platform: "posh",
    method: "manual",
    offline: false,
    staff: "Dre",
    device: "Door 1",
    code: "",
    orderRef: "P-1",
    holderName: "Tasha Greene",
    externalTicketId: "x1",
  },
  {
    id: "s2",
    occurredAt: "2027-03-01T23:05:00Z",
    action: "check_in",
    result: "invalid",
    platform: "unknown",
    method: "scan",
    offline: false,
    staff: "Dre",
    device: "Door 1",
    code: "https://posh.vip/t/1",
    orderRef: "",
    holderName: "",
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  service.listExternalTickets.mockResolvedValue([]);
  service.getScanLog.mockResolvedValue(log);
  service.getEventbriteStatus.mockResolvedValue({ available: true, connected: false, account: "" });
  service.importExternalTickets.mockResolvedValue({ added: 2, updated: 0, unchanged: 0 });
  service.getOrderEvidence.mockResolvedValue({
    platform: "posh",
    event: { id: "EV-1", name: "Spring Clash", date: "2027-03-01", venue: "Hall" },
    orderRef: "P-1",
    holderName: "Tasha Greene",
    email: "t@example.com",
    ticketType: "",
    admissions: 3,
    status: "valid",
    scans: [
      {
        occurredAt: log[0]!.occurredAt,
        action: "check_in",
        result: "accepted",
        method: "manual",
        offline: false,
        staff: "Dre",
        device: "Door 1",
      },
    ],
  });
});

describe("Event › Door", () => {
  it("keeps optional instructions behind compact help buttons", () => {
    render(<EventDoorPanel event={event} showToast={vi.fn()} />);
    expect(screen.queryByText(/Import outside guest lists here/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Help: How Door operations works" }));
    expect(screen.getByRole("dialog", { name: "How Door operations works" })).toBeInTheDocument();
    expect(screen.getByText(/Import outside guest lists here/)).toBeInTheDocument();
  });

  it("previews a Posh CSV before saving it as the event's guest list", async () => {
    const showToast = vi.fn();
    render(<EventDoorPanel event={event} showToast={showToast} />);
    const csv =
      'Order Number,First Name,Last Name,Email,# of Tickets\nP-1,Tasha,Greene,t@example.com,3\nP-2,"Omar","Haddad",o@example.com,2\n';
    const file = new File([csv], "posh.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText(/Upload Posh CSV/), { target: { files: [file] } });
    expect(await screen.findByText(/2 orders · 5 people from posh.csv/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save guest list" }));
    await waitFor(() => expect(service.importExternalTickets).toHaveBeenCalled());
    const [eventId, platform, rows] = service.importExternalTickets.mock.calls[0]!;
    expect(eventId).toBe("EV-1");
    expect(platform).toBe("posh");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      externalOrderRef: "P-1",
      holderName: "Tasha Greene",
      admissions: 3,
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("2 added"));
  });

  it("asks a price per ticket type and saves what each guest paid", async () => {
    render(<EventDoorPanel event={event} showToast={vi.fn()} />);
    const csv =
      "Order Number,Name,Email,Ticket Type,# of Tickets\nP-1,Tasha Greene,t@example.com,VIP,2\nP-2,Omar Haddad,o@example.com,General,1\n";
    fireEvent.change(screen.getByLabelText(/Upload Posh CSV/), {
      target: { files: [new File([csv], "posh.csv", { type: "text/csv" })] },
    });
    fireEvent.change(await screen.findByLabelText("Price for VIP"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Price for General"), { target: { value: "$25.00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save guest list" }));
    await waitFor(() => expect(service.importExternalTickets).toHaveBeenCalled());
    const rows = service.importExternalTickets.mock.calls[0]![2];
    expect(rows.map((r: { amountMinor?: number }) => r.amountMinor)).toEqual([10000, 2500]);
  });

  it("says what's missing when the file isn't a guest list", async () => {
    render(<EventDoorPanel event={event} showToast={vi.fn()} />);
    const file = new File(["Total,Fees\n100,5\n"], "sales.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText(/Upload Posh CSV/), { target: { files: [file] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/missing Order Number/);
    expect(screen.getByRole("button", { name: "Save guest list" })).toBeDisabled();
  });

  it("shows the scan log with platforms, filters it and opens the evidence sheet", async () => {
    render(<EventDoorPanel event={event} showToast={vi.fn()} />);
    expect(await screen.findByText("Tasha Greene")).toBeInTheDocument();
    expect(screen.getByText("https://posh.vip/t/1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unknown codes" }));
    expect(screen.queryByText("Tasha Greene")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    fireEvent.click(await screen.findByRole("button", { name: "Evidence sheet" }));
    const sheet = await screen.findByRole("dialog", { name: "Evidence sheet" });
    expect(service.getOrderEvidence).toHaveBeenCalledWith({ externalTicketId: "x1" });
    expect(within(sheet).getByText("P-1")).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /Print/ })).toBeInTheDocument();
  });
});
