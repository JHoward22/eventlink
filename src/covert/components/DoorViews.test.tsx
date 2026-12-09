import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildDemoSnapshot } from "../demo/demoSeed";
import { DoorStaffLayout } from "./DoorViews";

describe("DoorStaffLayout", () => {
  it("lets scanner staff sign out from the door actions", () => {
    const snapshot = buildDemoSnapshot(new Date("2026-12-08T12:00:00.000Z"));
    const activeEvent = snapshot.events.find((event) => !event.isPast)!;
    const onSignOut = vi.fn();

    render(
      <DoorStaffLayout
        events={[activeEvent]}
        tickets={snapshot.tickets.filter((ticket) => ticket.eventId === activeEvent.id)}
        onScanTicket={vi.fn()}
        onCheckInTicket={vi.fn()}
        onUndoTicketCheckIn={vi.fn()}
        onIssueWalkUp={vi.fn()}
        onSignOut={onSignOut}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign out of door scanner" }));
    expect(onSignOut).toHaveBeenCalledOnce();
  });
});
