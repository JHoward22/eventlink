import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EventEditor } from "./EventEditor";
import { EventCreatedError } from "../services/TicketingService";

const renderEditor = (overrides: Partial<Parameters<typeof EventEditor>[0]> = {}) => {
  const props = {
    canEditBasics: true,
    onSave: vi.fn().mockResolvedValue("EV-NEW"),
    onUploadFlyer: vi.fn().mockResolvedValue("https://cdn.example/flyer.jpg"),
    onCreated: vi.fn(),
    onDone: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<EventEditor {...props} />);
  return props;
};

describe("Event screen", () => {
  it("uses the app's tab row and saves only from Review", async () => {
    const props = renderEditor();
    const tabs = screen.getByRole("tablist", { name: "Event" });
    expect(tabs).toHaveClass("posh-tab-bar");
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Details", "Tickets", "Review"]);
    expect(screen.queryByRole("button", { name: /Create event|Save changes/ })).not.toBeInTheDocument();

    fireEvent.change(document.querySelector('input[name="event-name"]')!, { target: { value: "Spring Clash" } });
    fireEvent.change(document.querySelector('input[name="venue"]')!, { target: { value: "Test Hall" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByRole("tab", { name: "Tickets" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("button", { name: /Create event|Save changes/ })).not.toBeInTheDocument();
    fireEvent.change(document.querySelector('input[name="ticket-price"]')!, { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));

    fireEvent.click(screen.getByRole("button", { name: "Live (on sale)" }));
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    const input = props.onSave.mock.calls[0]![0];
    expect(input).toMatchObject({ isNew: true, basicsChanged: true, readinessAutofill: true });
    expect(input.event).toMatchObject({ name: "Spring Clash", venue: "Test Hall", status: "Live", publicSlug: "spring-clash" });
    expect(input.event.tiers[0]).toMatchObject({ name: "General Admission", price: 25 });
    expect(props.onDone).toHaveBeenCalledWith("EV-NEW", expect.objectContaining({ id: "EV-NEW" }), true);
  });

  it("each switch opens its own settings", () => {
    renderEditor();
    expect(document.querySelector('input[name="event-password"]')).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Password protected" }));
    expect(document.querySelector('input[name="event-password"]')).not.toBeNull();
    expect(screen.getByRole("switch", { name: "Show on Explore" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("tab", { name: "Tickets" }));
    fireEvent.click(screen.getByRole("switch", { name: "Limit event capacity" }));
    expect(document.querySelector('input[name="event-capacity"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "VIP tables & suite deposits" }));
    expect(document.querySelector('input[name="vip-deposit"]')).not.toBeNull();
    // RSVP only: no paid VIP deposits and no transfers switch anywhere.
    fireEvent.click(screen.getByRole("switch", { name: "RSVP only" }));
    expect(screen.queryByRole("switch", { name: "VIP tables & suite deposits" })).not.toBeInTheDocument();
    expect(screen.queryByText(/transfer/i, { selector: "button,[role=switch]" })).not.toBeInTheDocument();
  });

  it("lists what to fix with a link to the tab, and doesn't save", () => {
    const props = renderEditor({ initialTab: "review" });
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Give the event a name.");
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Give the event a name/ }));
    expect(screen.getByRole("tab", { name: /Details/ })).toHaveAttribute("aria-selected", "true");
  });

  it("uploads a flyer and shows it", async () => {
    const props = renderEditor();
    const original = globalThis.URL.createObjectURL;
    globalThis.URL.createObjectURL = vi.fn(() => "blob:x");
    globalThis.URL.revokeObjectURL = vi.fn();
    // jsdom can't draw images: the upload gets the prepared image from a stubbed canvas.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["x"], { type: "image/jpeg" })));
    const imageProto = globalThis.Image.prototype as unknown as { src: string };
    Object.defineProperty(imageProto, "src", {
      configurable: true,
      set(this: HTMLImageElement) {
        setTimeout(() => this.onload?.(new Event("load")));
      },
    });
    fireEvent.change(screen.getByLabelText("Flyer image"), {
      target: { files: [new File(["x"], "flyer.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(props.onUploadFlyer).toHaveBeenCalledWith(expect.any(Blob), null));
    expect(await screen.findByAltText("Event flyer")).toBeInTheDocument();
    globalThis.URL.createObjectURL = original;
  });

  it("keeps editing the created event when its tickets weren't saved", async () => {
    const props = renderEditor({
      initialTab: "review",
      onSave: vi.fn().mockRejectedValue(new EventCreatedError("EV-9", "The event was created, but its tickets weren't saved.")),
    });
    fireEvent.click(screen.getByRole("tab", { name: "Details" }));
    fireEvent.change(document.querySelector('input[name="event-name"]')!, { target: { value: "Club Night" } });
    fireEvent.change(document.querySelector('input[name="venue"]')!, { target: { value: "Hall" } });
    fireEvent.click(screen.getByRole("tab", { name: "Review" }));
    fireEvent.click(screen.getByRole("button", { name: "Create event" }));
    expect(await screen.findByText(/tickets weren't saved/)).toBeInTheDocument();
    expect(props.onCreated).toHaveBeenCalledWith("EV-9");
    expect(props.onDone).not.toHaveBeenCalled();
  });
});
