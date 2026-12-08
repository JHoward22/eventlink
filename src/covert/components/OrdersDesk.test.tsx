import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../types";

const service = {
  getOrderSources: vi.fn(),
  getOrderDetails: vi.fn(),
  resendOrderTickets: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));
const downloadBlob = vi.fn();
vi.mock("../exportFiles", async (load) => ({ ...(await load<typeof import("../exportFiles")>()), downloadBlob: (...args: unknown[]) => downloadBlob(...args) }));

import { OrdersDesk } from "./OrdersDesk";

const order = (i: number, patch: Partial<Order> = {}): Order => ({
  id: `ord-${i}`,
  eventId: "EV-1",
  eventName: "Spring Clash",
  customerId: `fan-${i}`,
  customerName: `Buyer ${i}`,
  customerEmail: `buyer${i}@example.com`,
  customerPhone: "",
  status: "confirmed",
  paymentStatus: "paid",
  channel: "online",
  subtotal: 50,
  discount: 0,
  serviceFee: 5,
  total: 55,
  createdAt: new Date(2026, 11, i + 1).toISOString(),
  lineItems: [{ id: `li-${i}`, tierId: "t", tierName: "GA", quantity: 2, unitPrice: 25, subtotal: 50 }],
  ticketIds: [`t-${i}-1`, `t-${i}-2`],
  ...patch,
});

const orders = [
  order(1),
  order(2, { status: "refunded", paymentStatus: "refunded", refundedAmount: 55 }),
  order(3, { channel: "comp", paymentStatus: "free", total: 0, subtotal: 0, serviceFee: 0, customerId: "" }),
];

const renderDesk = (props: Partial<Parameters<typeof OrdersDesk>[0]> = {}) =>
  render(
    <OrdersDesk
      orders={orders}
      cancellationRequests={[]}
      onResolveCancellation={vi.fn()}
      onRefundOrder={vi.fn().mockResolvedValue({ status: "processing" })}
      onMessageBuyers={vi.fn()}
      {...props}
    />,
  );

beforeEach(() => {
  vi.clearAllMocks();
  service.getOrderSources.mockResolvedValue({ "ord-1": { promoCode: "SPRING10", linkName: "Instagram bio", linkCode: "instagram-bio" } });
  service.getOrderDetails.mockResolvedValue({
    createdAt: orders[0]!.createdAt,
    confirmedAt: orders[0]!.createdAt,
    source: { promoCode: "SPRING10", linkName: "Instagram bio", linkCode: "instagram-bio" },
    deliveries: [{ status: "succeeded", attempts: 1, lastError: null, createdAt: orders[0]!.createdAt, updatedAt: orders[0]!.createdAt, resend: false }],
    refunds: [],
  });
  service.resendOrderTickets.mockResolvedValue({ queued: 1, skipped: [{ orderId: "ord-2", reason: "Not a paid or confirmed order" }] });
});

describe("Orders desk", () => {
  it("lists orders compactly with where each came from, and no sales tiles", async () => {
    renderDesk();
    expect(await screen.findByText(/code SPRING10 · via Instagram bio/)).toBeInTheDocument();
    expect(screen.getAllByText(/2 tickets · GA ×2/, { selector: "span" }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Gross sales")).not.toBeInTheDocument();
    expect(screen.getByText("Refunded", { selector: "span" })).toBeInTheDocument();
  });

  it("filters by status and finds orders by promo code", async () => {
    renderDesk();
    fireEvent.click(screen.getByRole("button", { name: "Door & comps" }));
    expect(screen.getByText("Buyer 3")).toBeInTheDocument();
    expect(screen.queryByText("Buyer 1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    await screen.findByText(/code SPRING10/);
    fireEvent.change(screen.getByPlaceholderText(/order number or code/), { target: { value: "spring10" } });
    expect(screen.getByText("Buyer 1")).toBeInTheDocument();
    expect(screen.queryByText("Buyer 2")).not.toBeInTheDocument();
  });

  it("opens an order with its payment, history and actions", async () => {
    renderDesk();
    fireEvent.click(screen.getByRole("button", { name: /Buyer 1/ }));
    expect(await screen.findByText("Tickets emailed")).toBeInTheDocument();
    expect(screen.getByText("Buyer paid")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Resend tickets/ }));
    await waitFor(() => expect(service.resendOrderTickets).toHaveBeenCalledWith(["ord-1"]));
  });

  it("selects all shown orders for a group resend and says what was skipped", async () => {
    renderDesk();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select all orders shown"));
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Resend tickets/ }));
    await waitFor(() => expect(service.resendOrderTickets).toHaveBeenCalledWith(["ord-1", "ord-2", "ord-3"]));
    expect(await screen.findByText(/Sending tickets again to 1 buyer. 1 skipped \(not a paid or confirmed order\)/)).toBeInTheDocument();
  });

  it("select all follows the filter, and one tap toggles it off", () => {
    renderDesk();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("button", { name: "Refunded" }));
    const all = screen.getByLabelText("Select all orders shown");
    fireEvent.click(all);
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    fireEvent.click(all);
    expect(screen.getByText(/Select all 1 shown/)).toBeInTheDocument();
  });

  it("messages the selected buyers who have a fan profile", () => {
    const onMessageBuyers = vi.fn();
    renderDesk({ onMessageBuyers });
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select order from Buyer 1"));
    fireEvent.click(screen.getByLabelText("Select order from Buyer 3"));
    fireEvent.click(screen.getByRole("button", { name: /Message buyers/ }));
    expect(onMessageBuyers).toHaveBeenCalledWith(["fan-1"], "1 buyer");
  });

  it("refunds only refundable orders in full, after confirming", async () => {
    const onRefundOrder = vi.fn().mockResolvedValue({ status: "processing" });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderDesk({ onRefundOrder });
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select all orders shown"));
    fireEvent.click(screen.getByRole("button", { name: /Refund in full/ }));
    await waitFor(() => expect(onRefundOrder).toHaveBeenCalledTimes(1));
    expect(onRefundOrder).toHaveBeenCalledWith({ orderId: "ord-1", reason: "Refunded in bulk from Orders" });
    expect(confirm.mock.calls[0]![0]).toMatch(/Refund 1 order in full/);
    expect(await screen.findByText("1 refund started.")).toBeInTheDocument();
    confirm.mockRestore();
  });

  it("does nothing when the bulk refund isn't confirmed, and hides refunds without permission", () => {
    const onRefundOrder = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { unmount } = renderDesk({ onRefundOrder });
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select all orders shown"));
    fireEvent.click(screen.getByRole("button", { name: /Refund in full/ }));
    expect(onRefundOrder).not.toHaveBeenCalled();
    unmount();
    renderDesk({ canRefund: false });
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select all orders shown"));
    expect(screen.queryByRole("button", { name: /Refund in full/ })).not.toBeInTheDocument();
  });

  it("exports the selected orders as a spreadsheet file", async () => {
    renderDesk();
    await screen.findByText(/code SPRING10/);
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByLabelText("Select order from Buyer 1"));
    fireEvent.click(screen.getByRole("button", { name: /Export/ }));
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const [blob, filename] = downloadBlob.mock.calls[0] as [Blob, string];
    expect(filename).toMatch(/^orders-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text).toContain('"Buyer 1"');
    expect(text).toContain('"SPRING10"');
    expect(text).not.toContain("Buyer 2");
  });

  it("answers cancellation requests from the top of the list", async () => {
    const onResolveCancellation = vi.fn().mockResolvedValue(undefined);
    renderDesk({
      orders: [order(3, { channel: "comp", paymentStatus: "free", total: 0 })],
      cancellationRequests: [{ id: "req-1", orderId: "ord-3", eventId: "EV-1", reason: "Can't make it", status: "requested", createdAt: new Date().toISOString() }],
      onResolveCancellation,
    });
    const card = screen.getByText(/Cancellation requests · 1/).closest("section")!;
    fireEvent.click(within(card).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(onResolveCancellation).toHaveBeenCalledWith("req-1", true, "Approved by ticket manager"));
  });
});
