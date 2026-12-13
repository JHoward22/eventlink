import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildDemoSnapshot } from "../demo/demoSeed";
import { DoorStaffLayout } from "./DoorViews";

beforeEach(() => {
  window.history.replaceState({ covertDepth: 0 }, "", "/scan");
});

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

    fireEvent.click(screen.getByRole("button", { name: "Expand door controls" }));
    fireEvent.click(screen.getByRole("button", { name: "Sign out of door scanner" }));
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("turns the device torch on when the active camera supports it", async () => {
    const snapshot = buildDemoSnapshot(new Date("2026-12-08T12:00:00.000Z"));
    const activeEvent = snapshot.events.find((event) => !event.isPast)!;
    const applyConstraints = vi.fn().mockResolvedValue(undefined);
    const stop = vi.fn();
    const track = {
      getCapabilities: () => ({ torch: true }),
      applyConstraints,
      stop,
    };
    const getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [track],
      getVideoTracks: () => [track],
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    const { unmount } = render(
      <DoorStaffLayout
        events={[activeEvent]}
        tickets={snapshot.tickets.filter((ticket) => ticket.eventId === activeEvent.id)}
        onScanTicket={vi.fn()}
        onCheckInTicket={vi.fn()}
        onUndoTicketCheckIn={vi.fn()}
        onIssueWalkUp={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Start camera/ }));
    const flashlight = await screen.findByRole("button", { name: "Turn flashlight on" });
    await waitFor(() => expect(flashlight).toBeEnabled());
    fireEvent.click(flashlight);
    await waitFor(() =>
      expect(applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] }),
    );
    expect(screen.getByRole("button", { name: "Turn flashlight off" })).toBeInTheDocument();

    unmount();
    expect(stop).toHaveBeenCalled();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });
  });
});

describe("DoorStaffLayout · other platforms", () => {
  const snapshot = buildDemoSnapshot(new Date("2026-12-08T12:00:00.000Z"));
  const activeEvent = snapshot.events.find((event) => !event.isPast)!;
  const guests = (snapshot.mockExternalTickets || [])
    .filter((guest) => guest.eventId === activeEvent.id)
    .map(({ attendeeRef: _ref, ...guest }) => guest);

  const renderDoor = (overrides: Record<string, unknown> = {}) =>
    render(
      <DoorStaffLayout
        events={[activeEvent]}
        tickets={snapshot.tickets.filter((ticket) => ticket.eventId === activeEvent.id)}
        onScanTicket={vi.fn()}
        onCheckInTicket={vi.fn()}
        onUndoTicketCheckIn={vi.fn()}
        onIssueWalkUp={vi.fn()}
        onLoadExternalGuests={vi.fn().mockResolvedValue(guests)}
        onCheckInExternal={vi.fn().mockResolvedValue({
          status: "success",
          title: "Admitted",
          subtitle: "1 of 3 admitted",
          platform: "posh",
          holderName: "Tasha Greene",
          externalOrderRef: "P-58211",
        })}
        {...overrides}
      />,
    );

  const expandControls = () =>
    fireEvent.click(screen.getByRole("button", { name: "Expand door controls" }));

  it("searches EventLink and imported guests together, with platform badges, and checks Posh guests in by name", async () => {
    const onCheckInExternal = vi.fn().mockResolvedValue({
      status: "success",
      title: "Admitted",
      subtitle: "1 of 3 admitted",
      platform: "posh",
      holderName: "Tasha Greene",
      externalOrderRef: "P-58211",
    });
    renderDoor({ onCheckInExternal });
    expandControls();
    fireEvent.click(screen.getByRole("button", { name: /Lookup/ }));
    fireEvent.change(await screen.findByPlaceholderText(/Search name, email/), {
      target: { value: "P-58211" },
    });
    const row = (await screen.findByText("Tasha Greene")).closest("div.rounded-2xl") as HTMLElement;
    expect(row.querySelector('[data-platform="posh"]')).not.toBeNull();
    expect(row.textContent).toContain("0 of 3 admitted");
    fireEvent.click(within(row).getByRole("button", { name: "Scan In" }));
    await waitFor(() =>
      expect(onCheckInExternal).toHaveBeenCalledWith(
        guests.find((g) => g.orderRef === "P-58211")!.id,
        activeEvent.id,
      ),
    );
  });

  it("shows refunded Eventbrite tickets as refunded, with no Scan In", async () => {
    renderDoor();
    expandControls();
    fireEvent.click(screen.getByRole("button", { name: /Lookup/ }));
    fireEvent.change(await screen.findByPlaceholderText(/Search name, email/), {
      target: { value: "Marcus" },
    });
    const row = (await screen.findByText("Marcus Lee")).closest("div.rounded-2xl") as HTMLElement;
    expect(within(row).getByText("Refunded")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Scan In" })).toBeNull();
  });

  it("offers the guest list when a scanned code is on no list", async () => {
    const onScanTicket = vi.fn().mockResolvedValue({
      status: "error",
      title: "Not on any list",
      subtitle: "Search the guest list by name, email or order number.",
      platform: "unknown",
      unknownCode: true,
    });
    renderDoor({ onScanTicket });
    expandControls();
    fireEvent.change(screen.getByPlaceholderText("e.g. CO-4R-8821"), {
      target: { value: "https://posh.vip/t/x" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    fireEvent.click(await screen.findByRole("button", { name: /Search the guest list/ }));
    expect(await screen.findByPlaceholderText(/Search name, email/)).toBeInTheDocument();
  });
});
