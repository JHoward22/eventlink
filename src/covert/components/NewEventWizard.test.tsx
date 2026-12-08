import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const service = {
  getEventWizardOptions: vi.fn(),
  createCanonicalEvent: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { NewEventWizard } from "./NewEventWizard";

beforeEach(() => {
  service.getEventWizardOptions.mockResolvedValue({
    readiness: {
      "4th Rope": [
        { phase: "Advance", task: "Lock the card", templateKey: "event-readiness-1" },
        { phase: "Show day", task: "Production meeting", templateKey: "event-readiness-2" },
      ],
    },
    team: [{ userId: "u1", name: "Maya Brooks", title: "Box office", role: "crew" }],
    contacts: [
      {
        id: "c1",
        name: "Kai Monroe",
        category: "fr_broadcast",
        role: "Head of Production and Broadcast",
        roles: [{ category: "fr_broadcast", role: "Head of Production and Broadcast" }],
        linkedUserId: null,
        linkedRole: null,
        sortOrder: 1,
      },
    ],
    venues: [{ id: "v1", name: "The Masquerade", city: "Atlanta, GA" }],
  });
  service.createCanonicalEvent.mockResolvedValue({ eventId: "EV-NEW12345", snapshot: {} });
});

describe("New event wizard (same steps as Covert OS)", () => {
  it("walks Basics, Crew, Paperwork and Review, then creates the Covert OS event", async () => {
    const onCreated = vi.fn();
    render(<NewEventWizard onCancel={() => {}} onCreated={onCreated} />);

    expect(screen.getByRole("heading", { name: "Basics" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/ })).toBeDisabled();
    expect(screen.getByText("Give the event a name to continue.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Event type"), { target: { value: "4th Rope" } });
    expect(screen.getByText("Bell time")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Spring Clash" } });
    fireEvent.change(screen.getByRole("textbox", { name: "City" }), { target: { value: "Atlanta, GA" } });
    await waitFor(() => expect(service.getEventWizardOptions).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /Next/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Crew: a 4th Rope show autofills the personnel from Crew.
    expect(screen.getByRole("heading", { name: "Crew" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Autofill · 1/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByDisplayValue("Kai Monroe")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Paperwork: timeline tasks (files go in Covert OS).
    expect(screen.getByRole("heading", { name: "Paperwork" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add a timeline task" }));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Load in" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Review.
    expect(screen.getByRole("heading", { name: "Review" })).toBeInTheDocument();
    expect(screen.getByText(/2 Event Readiness & Show Control tasks will be created/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Set up tickets next/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("EV-NEW12345", true, "Spring Clash"));
    const sent = service.createCanonicalEvent.mock.calls[0][0];
    expect(sent).toMatchObject({
      name: "Spring Clash",
      type: "4th Rope",
      city: "Atlanta, GA",
      timezone: "America/New_York",
      schedule: [{ time: "", task: "Load in" }],
    });
    expect(sent.staff).toEqual([
      expect.objectContaining({ name: "Kai Monroe", contactId: "c1", positions: ["Broadcast lead"], fromTemplate: true }),
    ]);
  });

  it("shows the database's answer when the event can't be created", async () => {
    service.createCanonicalEvent.mockRejectedValue(new Error("Only managers can create events"));
    render(<NewEventWizard onCancel={() => {}} onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Club Night" } });
    for (let i = 0; i < 3; i += 1) fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only managers can create events");
  });
});
