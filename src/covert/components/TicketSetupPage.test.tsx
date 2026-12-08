import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Event } from "../types";
import { TicketSetupPage } from "./TicketSetupPage";

const event = (patch: Partial<Event> = {}) =>
  ({
    id: "EV-1",
    name: "Show",
    status: "Draft",
    publicSlug: "show",
    tiers: [{ id: "t1", name: "General Admission", price: 25, quantity: 100, sold: 0 }],
    promoCodes: [],
    ...patch,
  }) as Event;

describe("ticket setup", () => {
  it("explains when Covert OS changed the event and sales were paused", () => {
    render(
      <TicketSetupPage
        event={event({ pausedForReview: true })}
        onSave={async () => {}}
        onBack={() => {}}
      />,
    );
    expect(screen.getByText("Paused · review needed")).toBeInTheDocument();
    expect(screen.getByText("Sales paused: the event changed in Covert OS")).toBeInTheDocument();
  });

  it("an RSVP reads as free with no fees", () => {
    render(
      <TicketSetupPage
        event={event({
          tiers: [{ id: "r", name: "RSVP", price: 0, quantity: 50, sold: 3, kind: "rsvp" }],
        })}
        onSave={async () => {}}
        onBack={() => {}}
      />,
    );
    expect(screen.getByText("Free RSVP")).toBeInTheDocument();
    expect(screen.getByText("No fees")).toBeInTheDocument();
  });
});
