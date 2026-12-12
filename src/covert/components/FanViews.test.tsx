import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FanProfile, FanRow } from "../types";

const service = {
  queryFans: vi.fn(),
  exportFans: vi.fn(),
  listSegments: vi.fn(),
  saveSegment: vi.fn(),
  deleteSegment: vi.fn(),
  saveFanDetails: vi.fn(),
  getFanProfile: vi.fn(),
  setFanConsent: vi.fn(),
  mergeFans: vi.fn(),
  getUnsubscribeInfo: vi.fn(),
  unsubscribe: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));
const downloads: string[] = [];
vi.mock("../exportFiles", async (original) => ({
  ...(await original<typeof import("../exportFiles")>()),
  downloadBlob: (_blob: Blob, name: string) => downloads.push(name),
}));

import { FanListView } from "./FanListView";
import { FanProfileView } from "./FanProfileView";
import { UnsubscribePage } from "./UnsubscribePage";

const fan = (patch: Partial<FanRow> = {}): FanRow => ({
  id: "f1",
  name: "Fay Fan",
  city: "",
  stage: "ticket_buyer",
  tags: [],
  notes: "",
  version: 2,
  email: "fay@example.com",
  phone: "+17165550101",
  emailState: "opted_in",
  smsState: "not_asked",
  eventsCount: 3,
  tickets: 3,
  eventLinkSpentMinor: 4500,
  otherSpentMinor: 6000,
  attendedCount: 2,
  noShowCount: 1,
  platforms: ["eventlink", "posh"],
  firstSource: "posh",
  createdAt: "2026-01-01T00:00:00Z",
  ...patch,
});

const profile = (patch: Partial<FanProfile> = {}): FanProfile => ({
  ...fan(),
  identifiers: [
    { kind: "email", value: "fay@example.com", verified: false },
    { kind: "phone", value: "+17165550101", verified: false },
  ],
  consents: [
    { channel: "email", state: "granted", source: "checkout", occurredAt: "2026-03-01T20:00:00Z" },
  ],
  events: [
    {
      eventId: "e1",
      name: "Spring Clash",
      date: "2026-03-01",
      platforms: ["posh"],
      tickets: 2,
      spentMinor: 6000,
      attended: false,
    },
  ],
  orders: [],
  imported: [],
  suggestions: [{ fanId: "f2", name: "Fay Fan", phone: "+17165550101", reason: "same_phone" }],
  ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  downloads.length = 0;
  service.queryFans.mockResolvedValue({ total: 1, rows: [fan()] });
  service.listSegments.mockResolvedValue([]);
  service.exportFans.mockResolvedValue([fan(), fan({ id: "f2" })]);
});

describe("Fans", () => {
  it("lists each person once with every platform and both consents", async () => {
    render(
      <FanListView
        onSelectFan={vi.fn()}
        onMessageFans={vi.fn()}
        onMessageSegment={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    const name = await screen.findByText("Fay Fan");
    const rowEl = name.closest("button")!;
    expect(rowEl.querySelector('[data-platform="eventlink"]')).not.toBeNull();
    expect(rowEl.querySelector('[data-platform="posh"]')).not.toBeNull();
    expect(within(rowEl).getByText("Email: Opted in")).toBeInTheDocument();
    expect(within(rowEl).getByText("Texts: Not asked")).toBeInTheDocument();
    expect(within(rowEl).getByText("$105")).toBeInTheDocument();
  });

  it("segments filter on the server", async () => {
    render(
      <FanListView
        onSelectFan={vi.fn()}
        onMessageFans={vi.fn()}
        onMessageSegment={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    await screen.findByText("Fay Fan");
    fireEvent.click(screen.getByRole("tab", { name: "No-shows" }));
    await waitFor(() =>
      expect(service.queryFans).toHaveBeenLastCalledWith(
        { no_show: true },
        expect.objectContaining({ sort: "spent" }),
      ),
    );
    fireEvent.click(screen.getByRole("tab", { name: "3+ events" }));
    await waitFor(() =>
      expect(service.queryFans).toHaveBeenLastCalledWith({ min_events: 3 }, expect.anything()),
    );
  });

  it("messages a whole segment and exports every page", async () => {
    const onMessageSegment = vi.fn();
    const showToast = vi.fn();
    render(
      <FanListView
        onSelectFan={vi.fn()}
        onMessageFans={vi.fn()}
        onMessageSegment={onMessageSegment}
        showToast={showToast}
      />,
    );
    await screen.findByText("Fay Fan");
    fireEvent.click(screen.getByRole("tab", { name: "Posh" }));
    fireEvent.click(await screen.findByRole("button", { name: /Message this segment/ }));
    expect(onMessageSegment).toHaveBeenCalledWith({ platforms: ["posh"] }, "Posh");
    fireEvent.click(screen.getByRole("button", { name: /Excel/ }));
    await waitFor(() =>
      expect(service.exportFans).toHaveBeenCalledWith({ platforms: ["posh"] }, "spent"),
    );
    await waitFor(() => expect(downloads[0]).toMatch(/^fans-.*\.xlsx$/));
    expect(showToast).toHaveBeenCalledWith("Exported 2 fans.");
  });

  it("saves the current filter as a segment", async () => {
    service.saveSegment.mockResolvedValue({
      id: "s1",
      name: "Posh people",
      filter: { platforms: ["posh"] },
      updatedAt: "",
    });
    render(
      <FanListView
        onSelectFan={vi.fn()}
        onMessageFans={vi.fn()}
        onMessageSegment={vi.fn()}
        showToast={vi.fn()}
      />,
    );
    await screen.findByText("Fay Fan");
    fireEvent.click(screen.getByRole("tab", { name: "Posh" }));
    fireEvent.click(screen.getByRole("button", { name: /Save as segment/ }));
    fireEvent.change(screen.getByLabelText("Segment name"), { target: { value: "Posh people" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(service.saveSegment).toHaveBeenCalledWith("Posh people", { platforms: ["posh"] }),
    );
    expect(await screen.findByRole("tab", { name: "Posh people" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

describe("Fan profile", () => {
  it("shows spend split, events with platforms, and consent per channel", async () => {
    service.getFanProfile.mockResolvedValue(profile());
    render(<FanProfileView fanId="f1" onBack={vi.fn()} onMessage={vi.fn()} showToast={vi.fn()} />);
    expect(await screen.findByText("$105")).toBeInTheDocument();
    expect(screen.getByText(/EventLink \$45 · Eventbrite and Posh \$60/)).toBeInTheDocument();
    expect(screen.getByText("Spring Clash")).toBeInTheDocument();
    // Texts can't be switched on by staff.
    const texts = screen.getByRole("switch", { name: "Marketing texts" });
    expect(texts).toBeDisabled();
    expect(screen.getByText(/Only the fan can opt in/)).toBeInTheDocument();
  });

  it("turns marketing email off", async () => {
    service.getFanProfile.mockResolvedValue(profile());
    service.setFanConsent.mockResolvedValue(profile({ emailState: "turned_off" }));
    const showToast = vi.fn();
    render(
      <FanProfileView fanId="f1" onBack={vi.fn()} onMessage={vi.fn()} showToast={showToast} />,
    );
    fireEvent.click(await screen.findByRole("switch", { name: "Marketing email" }));
    await waitFor(() =>
      expect(service.setFanConsent).toHaveBeenCalledWith("f1", "email", "revoked"),
    );
    expect(showToast).toHaveBeenCalledWith("Marketing email turned off.");
  });

  it("merges a suggested duplicate after confirming", async () => {
    service.getFanProfile.mockResolvedValue(profile());
    service.mergeFans.mockResolvedValue(profile({ suggestions: [] }));
    render(<FanProfileView fanId="f1" onBack={vi.fn()} onMessage={vi.fn()} showToast={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Merge/ }));
    const dialog = screen.getByRole("dialog", { name: "Merge fans" });
    expect(dialog).toHaveTextContent("can't be undone");
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(service.mergeFans).toHaveBeenCalledWith("f1", "f2"));
  });
});

describe("Unsubscribe page", () => {
  const token = "a".repeat(48);

  it("asks before unsubscribing (so mail scanners can't), then confirms", async () => {
    service.getUnsubscribeInfo.mockResolvedValue({
      organizationName: "Alpha Events",
      unsubscribed: false,
    });
    service.unsubscribe.mockResolvedValue({ organizationName: "Alpha Events" });
    render(<UnsubscribePage token={token} />);
    expect(await screen.findByText("Unsubscribe from Alpha Events emails?")).toBeInTheDocument();
    expect(service.unsubscribe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Unsubscribe" }));
    expect(await screen.findByText("You're unsubscribed")).toBeInTheDocument();
    expect(service.unsubscribe).toHaveBeenCalledWith(token);
  });

  it("refuses a broken link without asking the server", async () => {
    render(<UnsubscribePage token="nope" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't valid");
    expect(service.getUnsubscribeInfo).not.toHaveBeenCalled();
  });
});
