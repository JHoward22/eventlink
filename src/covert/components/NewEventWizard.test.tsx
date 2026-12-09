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
  it("walks Basics, Crew, Tasks, Paperwork and Review, then creates the Covert OS event", async () => {
    const onCreated = vi.fn();
    render(<NewEventWizard onCancel={() => {}} onCreated={onCreated} />);

    expect(screen.getByRole("heading", { name: "Basics" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/ })).toBeDisabled();
    expect(screen.getByText("Give the event a name to continue.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Event type"), { target: { value: "4th Rope" } });
    expect(screen.getByText("Bell time")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Spring Clash" } });
    fireEvent.change(screen.getByRole("combobox", { name: "City" }), { target: { value: "Atlanta, GA" } });
    await waitFor(() => expect(service.getEventWizardOptions).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /Next/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Crew: a 4th Rope show autofills the personnel from Crew.
    expect(screen.getByRole("heading", { name: "Crew" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Autofill · 1/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByDisplayValue("Kai Monroe")).toBeInTheDocument();
    // Roles are type-or-pick: the list offers presets for the event type.
    fireEvent.click(screen.getByRole("button", { name: "Show Role list" }));
    expect(screen.getByRole("option", { name: "Referee" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Tasks: the checklist autofills; remove one and add a task of your own.
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Autofill · 2/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "Remove task: Lock the card" }));
    fireEvent.click(screen.getByRole("button", { name: /Add task/ }));
    fireEvent.change(screen.getByLabelText("Task"), { target: { value: "Load in" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Paperwork: files go in Covert OS.
    expect(screen.getByRole("heading", { name: "Paperwork" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    // Review.
    expect(screen.getByRole("heading", { name: "Review" })).toBeInTheDocument();
    expect(
      screen.getByText(/1 Event Readiness & Show Control task and 1 task of your own will be created/),
    ).toBeInTheDocument();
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
      readinessKeys: ["event-readiness-2"],
    });
    expect(sent.staff).toEqual([
      expect.objectContaining({ name: "Kai Monroe", contactId: "c1", positions: ["Broadcast lead"], fromTemplate: true }),
    ]);
  });

  it("skips the checklist when tasks are entered manually, and sends the whole one untouched", async () => {
    render(<NewEventWizard onCancel={() => {}} onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText("Event type"), { target: { value: "4th Rope" } });
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Club Night" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Next/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Enter manually" }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText(/No tasks will be created/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));
    await waitFor(() => expect(service.createCanonicalEvent).toHaveBeenCalled());
    expect(service.createCanonicalEvent.mock.lastCall?.[0].readinessKeys).toEqual([]);
  });

  it("offers talent and affiliates in the people dropdown, not as chips", async () => {
    service.getEventWizardOptions.mockResolvedValue({
      readiness: {},
      team: [],
      contacts: [
        {
          id: "w1",
          name: "Rhino Rivera",
          category: "wrestling_talent",
          role: "Wrestler",
          roles: [{ category: "wrestling_talent", role: "Wrestler" }],
          linkedUserId: null,
          linkedRole: null,
          sortOrder: 1,
        },
      ],
      venues: [],
    });
    render(<NewEventWizard onCancel={() => {}} onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText("Event type"), { target: { value: "4th Rope" } });
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Spring Clash" } });
    await waitFor(() => expect(service.getEventWizardOptions).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /Next/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.queryByText("Wrestling talent and affiliates from Crew")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show Find a person list" }));
    fireEvent.click(screen.getByRole("option", { name: /Rhino Rivera/ }));
    expect(screen.getByText("Rhino Rivera")).toBeInTheDocument();
  });

  it("shows the database's answer when the event can't be created", async () => {
    service.createCanonicalEvent.mockRejectedValue(new Error("Only managers can create events"));
    render(<NewEventWizard onCancel={() => {}} onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Club Night" } });
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only managers can create events");
  });
});
