import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamMember, TicketRecord } from "../types";

const service = { listTeam: vi.fn(), setScannerAssignment: vi.fn() };
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { EventTeamPanel } from "./EventTeamPanel";

const event = { id: "EV-1", name: "Spring Clash", tiers: [] } as never;
const team: TeamMember[] = [
  { userId: "m", name: "Jordan", orgRole: "manager_producer", isSelf: true, level: "manager", doorEventIds: [] },
  { userId: "f", name: "Maya", orgRole: "crew", isSelf: false, level: "full", doorEventIds: [] },
  { userId: "d", name: "Dre", orgRole: "crew", isSelf: false, level: "door", doorEventIds: [] },
  { userId: "e", name: "Eli", orgRole: "crew", isSelf: false, level: "event_door", doorEventIds: ["EV-1"] },
  { userId: "o", name: "Olu", orgRole: "crew", isSelf: false, level: "event_door", doorEventIds: ["EV-9"] },
  { userId: "n", name: "Sam", orgRole: "crew", isSelf: false, level: "none", doorEventIds: [] },
];
const ticket = (i: number, patch: Partial<TicketRecord> = {}): TicketRecord => ({
  id: `t${i}`, code: `t${i}`, eventId: "EV-1", eventName: "Spring Clash", tierName: i % 2 ? "VIP" : "GA", quantity: 1,
  pricePaid: 20, customerId: "", customerName: `Fan ${i}`, customerPhone: "", customerEmail: "", purchasedAt: "",
  checkedIn: false, status: "valid", ...patch,
});
const tickets = [
  ticket(1, { checkedIn: true, checkedInAt: "2026-12-12T23:10:00Z" }),
  ticket(2, { checkedIn: true, checkedInAt: "2026-12-12T23:20:00Z" }),
  ticket(3),
  ticket(4, { status: "refunded" }),
];

beforeEach(() => {
  vi.clearAllMocks();
  service.listTeam.mockResolvedValue(team);
  service.setScannerAssignment.mockResolvedValue({});
});

describe("Event › Team", () => {
  it("splits the team into sub-tabs about this event", async () => {
    render(<EventTeamPanel event={event} tickets={tickets} onManageTeam={vi.fn()} />);
    expect(await screen.findByRole("tab", { name: "Door scanners · 2" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Check-ins · 2/3" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Full access · 2" })).toBeInTheDocument();
    const thisEvent = screen.getByText(/This event only · 1/).closest("section")!;
    expect(within(thisEvent).getByText("Eli")).toBeInTheDocument();
    expect(within(thisEvent).queryByText("Olu")).not.toBeInTheDocument();
    expect(within(screen.getByText(/Every event · 1/).closest("section")!).getByText("Dre")).toBeInTheDocument();
  });

  it("adds a door scanner for this event only, from people who can't already scan it", async () => {
    render(<EventTeamPanel event={event} tickets={tickets} onManageTeam={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Add door scanner/ }));
    const picker = screen.getByLabelText("Search your team").closest("div.space-y-2")! as HTMLElement;
    expect(within(picker).getByText("Sam")).toBeInTheDocument();
    expect(within(picker).getByText("Olu")).toBeInTheDocument();
    expect(within(picker).queryByText("Dre")).not.toBeInTheDocument();
    expect(within(picker).queryByText("Eli")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search your team"), { target: { value: "sa" } });
    fireEvent.click(within(picker).getByRole("button", { name: /^\s*Add$/ }));
    await waitFor(() =>
      expect(service.setScannerAssignment).toHaveBeenCalledWith({ eventId: "EV-1", userId: "n", active: true }),
    );
  });

  it("removes someone's door at this event", async () => {
    render(<EventTeamPanel event={event} tickets={tickets} onManageTeam={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(service.setScannerAssignment).toHaveBeenCalledWith({ eventId: "EV-1", userId: "e", active: false }),
    );
  });

  it("shows the server's reason when a change is refused", async () => {
    service.setScannerAssignment.mockRejectedValue(new Error("Only managers can give door access"));
    render(<EventTeamPanel event={event} tickets={tickets} onManageTeam={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only managers can give door access");
  });

  it("is read-only for people who can't change access", async () => {
    render(<EventTeamPanel event={event} tickets={tickets} />);
    await screen.findByText("Eli");
    expect(screen.queryByRole("button", { name: /Add door scanner/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });

  it("shows this event's check-ins, leaving out refunded tickets", async () => {
    render(<EventTeamPanel event={event} tickets={tickets} />);
    fireEvent.click(screen.getByRole("tab", { name: /Check-ins/ }));
    expect(screen.getByRole("progressbar", { name: "Checked in" })).toHaveAttribute("aria-valuenow", "67");
    expect(screen.getByText(/1 still to arrive/)).toBeInTheDocument();
    const latest = screen.getAllByText(/^Fan \d$/).map((el) => el.textContent);
    expect(latest).toEqual(["Fan 2", "Fan 1"]);
  });
});
