import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const service = {
  listTeam: vi.fn(),
  setStaffAccess: vi.fn(),
  setScannerAssignment: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { TeamAccessView } from "./TeamAccessView";

const events = [
  { id: "EV-A", name: "Spring Clash", date: "2027-05-02", venue: "Hall", tiers: [] },
  { id: "EV-B", name: "Summer Slam", date: "2027-07-01", venue: "Arena", tiers: [] },
] as never[];

beforeEach(() => {
  service.listTeam.mockResolvedValue([
    { userId: "m", name: "Jordan", orgRole: "manager_producer", isSelf: true, level: "manager", doorEventIds: [] },
    { userId: "d", name: "Dre", orgRole: "crew", isSelf: false, level: "event_door", doorEventIds: ["EV-A"] },
  ]);
  service.setScannerAssignment.mockResolvedValue({});
  service.setStaffAccess.mockResolvedValue([]);
});

describe("Team & access", () => {
  it("shows chosen-event door staff with their events, and gives the door at another event", async () => {
    render(<TeamAccessView events={events} />);
    expect(await screen.findByText("Door · chosen events · 1 event")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Door · chosen events/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("checkbox", { name: /Spring Clash/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Summer Slam/ })).not.toBeChecked();

    fireEvent.click(screen.getByRole("checkbox", { name: /Summer Slam/ }));
    await waitFor(() =>
      expect(service.setScannerAssignment).toHaveBeenCalledWith({ eventId: "EV-B", userId: "d", active: true }),
    );
  });

  it("offers every access choice and saves the one picked", async () => {
    render(<TeamAccessView events={events} />);
    await screen.findByText("Dre");
    for (const name of ["Full access", "Door · every event", "Door · chosen events", "No access"]) {
      expect(screen.getByRole("radio", { name: new RegExp(name) })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("radio", { name: /Door · every event/ }));
    await waitFor(() => expect(service.setStaffAccess).toHaveBeenCalledWith("d", "door"));
  });
});
