import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const service = {
  listTeam: vi.fn(),
  setStaffAccess: vi.fn(),
  setScannerAssignment: vi.fn(),
  addTeamMember: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { TeamAccessView } from "./TeamAccessView";

const events = [
  { id: "EV-A", name: "Spring Clash", date: "2027-05-02", venue: "Hall", tiers: [] },
  { id: "EV-B", name: "Summer Slam", date: "2027-07-01", venue: "Arena", tiers: [] },
] as never[];

beforeEach(() => {
  service.listTeam.mockResolvedValue([
    {
      userId: "m",
      name: "Jordan",
      orgRole: "manager_producer",
      isSelf: true,
      level: "manager",
      doorEventIds: [],
    },
    {
      userId: "d",
      name: "Dre",
      orgRole: "crew",
      isSelf: false,
      level: "event_door",
      doorEventIds: ["EV-A"],
    },
  ]);
  service.setScannerAssignment.mockResolvedValue({});
  service.setStaffAccess.mockResolvedValue([]);
});

describe("Team & access", () => {
  it("shows chosen-event door staff with their events, and gives the door at another event", async () => {
    render(<TeamAccessView events={events} />);
    expect(await screen.findByText("Door · chosen events · 1 event")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Door · chosen events/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("checkbox", { name: /Spring Clash/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Summer Slam/ })).not.toBeChecked();

    fireEvent.click(screen.getByRole("checkbox", { name: /Summer Slam/ }));
    await waitFor(() =>
      expect(service.setScannerAssignment).toHaveBeenCalledWith({
        eventId: "EV-B",
        userId: "d",
        active: true,
      }),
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

  it("splits staff, managers and people who haven't signed in into tabs, with access filters", async () => {
    service.listTeam.mockResolvedValue([
      {
        userId: "o",
        name: "Owner Olu",
        orgRole: "owner_admin",
        isSelf: true,
        level: "manager",
        doorEventIds: [],
      },
      {
        userId: "f",
        name: "Maya",
        orgRole: "crew",
        isSelf: false,
        level: "full",
        doorEventIds: [],
      },
      {
        userId: "d",
        name: "Dre",
        orgRole: "crew",
        isSelf: false,
        level: "event_door",
        doorEventIds: ["EV-A"],
      },
      { userId: "n", name: "Sam", orgRole: "crew", isSelf: false, level: "none", doorEventIds: [] },
      {
        userId: "p",
        name: "Pat",
        orgRole: "crew",
        isSelf: false,
        level: "door",
        doorEventIds: [],
        pending: true,
      },
    ]);
    render(<TeamAccessView events={events} />);
    expect(await screen.findByRole("tab", { name: "Staff · 3" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Door · chosen events · 1" }));
    expect(screen.getByText("Dre")).toBeInTheDocument();
    expect(screen.queryByText("Maya")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "All · 3" }));
    fireEvent.change(screen.getByPlaceholderText("Search staff"), { target: { value: "sa" } });
    expect(screen.getByText("Sam")).toBeInTheDocument();
    expect(screen.queryByText("Dre")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Managers · 1" }));
    expect(screen.getByText("Owner/Admin · full access")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Invited · 1" }));
    expect(screen.getByText("Will have: Door · every event")).toBeInTheDocument();
  });

  it("lets an Owner/Admin invite a team member with door access at chosen events", async () => {
    service.listTeam.mockResolvedValue([
      {
        userId: "o",
        name: "Owner Olu",
        orgRole: "owner_admin",
        isSelf: true,
        level: "manager",
        doorEventIds: [],
      },
    ]);
    service.addTeamMember.mockResolvedValue([
      {
        userId: "o",
        name: "Owner Olu",
        orgRole: "owner_admin",
        isSelf: true,
        level: "manager",
        doorEventIds: [],
      },
      {
        userId: "x",
        name: "Kai Door",
        orgRole: "crew",
        isSelf: false,
        level: "event_door",
        doorEventIds: ["EV-B"],
        pending: true,
      },
    ]);
    render(<TeamAccessView events={events} />);
    fireEvent.click(await screen.findByRole("button", { name: /Invite team member/ }));
    // No password: the invitee sets up their own login from the email.
    expect(document.querySelector('input[name="member-password"]')).toBeNull();
    fireEvent.change(document.querySelector('input[name="member-name"]')!, {
      target: { value: "Kai Door" },
    });
    fireEvent.change(document.querySelector('input[name="member-email"]')!, {
      target: { value: "kai@example.com" },
    });
    fireEvent.click(screen.getByRole("radio", { name: /Door · chosen events/ }));
    expect(screen.getByRole("button", { name: /Send invitation/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Summer Slam/ }));
    fireEvent.click(screen.getByRole("button", { name: /Send invitation/ }));
    await waitFor(() =>
      expect(service.addTeamMember).toHaveBeenCalledWith({
        displayName: "Kai Door",
        email: "kai@example.com",
        level: "events",
        eventIds: ["EV-B"],
      }),
    );
    expect(await screen.findByText("Invitation sent to kai@example.com")).toBeInTheDocument();
    expect(screen.queryByText(/Temporary password/)).toBeNull();
    expect(screen.getByRole("tab", { name: "Invited · 1" })).toBeInTheDocument();
  });

  it("shows why an invitation couldn't be sent", async () => {
    service.listTeam.mockResolvedValue([
      {
        userId: "o",
        name: "Owner Olu",
        orgRole: "owner_admin",
        isSelf: true,
        level: "manager",
        doorEventIds: [],
      },
    ]);
    service.addTeamMember.mockRejectedValue(
      new Error("This person already has an open invitation."),
    );
    render(<TeamAccessView events={events} />);
    fireEvent.click(await screen.findByRole("button", { name: /Invite team member/ }));
    fireEvent.change(document.querySelector('input[name="member-name"]')!, {
      target: { value: "Kai" },
    });
    fireEvent.change(document.querySelector('input[name="member-email"]')!, {
      target: { value: "kai@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send invitation/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This person already has an open invitation.",
    );
  });

  it("only Owner/Admins can add people, and the explanation is behind a help button", async () => {
    render(<TeamAccessView events={events} />);
    await screen.findByText("Dre");
    expect(screen.queryByRole("button", { name: /Invite team member/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/always have full access/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Help: Team & access" }));
    expect(screen.getByRole("dialog")).toHaveTextContent(/always have full access/);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
