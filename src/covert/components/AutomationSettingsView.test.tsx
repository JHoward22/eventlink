import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AutomationRule } from "../types";
import { AutomationSettingsView } from "./AutomationSettingsView";

const noop = async () => undefined;

const systemRule: AutomationRule = {
  id: "sys-refund",
  name: "Refund receipt",
  trigger: "Refund issued",
  triggerKind: "refund_updated",
  delaySeconds: 0,
  delayLabel: "Immediately",
  channel: "email",
  enabled: true,
  sentCount: 3,
  subject: "Your refund for {{event_name}}",
  template: "We refunded {{refund_amount}}.",
  systemKey: "refund_receipt",
};

function renderView(overrides: Partial<React.ComponentProps<typeof AutomationSettingsView>> = {}) {
  const props = {
    automations: [] as AutomationRule[],
    events: [],
    onToggleAutomation: vi.fn(noop),
    onUpdateAutomation: vi.fn(noop),
    onCreateAutomation: vi.fn(noop),
    onDeleteAutomation: vi.fn(noop),
    embedded: true,
    ...overrides,
  };
  render(<AutomationSettingsView {...props} />);
  return props;
}

describe("AutomationSettingsView", () => {
  it("turns a recommended recipe into a saved, enabled rule", async () => {
    const props = renderView();

    fireEvent.click(screen.getByRole("switch", { name: /turn on day-before reminder/i }));

    await waitFor(() => expect(props.onCreateAutomation).toHaveBeenCalledTimes(1));
    expect(props.onCreateAutomation).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Day-before reminder",
        triggerKind: "before_doors",
        delaySeconds: -86400,
        enabled: true,
        conditions: expect.objectContaining({ recipe: "day_before" }),
      }),
    );
  });

  it("toggles the existing rule instead of creating a second one", async () => {
    const existing: AutomationRule = {
      id: "rule-1",
      name: "Day-before reminder",
      trigger: "Before doors",
      triggerKind: "before_doors",
      delaySeconds: -86400,
      delayLabel: "24 hours before",
      channel: "sms",
      enabled: true,
      sentCount: 0,
      template: "Hi {{first_name}}",
      conditions: { recipe: "day_before" },
    };
    const props = renderView({ automations: [existing] });

    fireEvent.click(screen.getByRole("switch", { name: /turn off day-before reminder/i }));

    await waitFor(() => expect(props.onToggleAutomation).toHaveBeenCalledWith("rule-1"));
    expect(props.onCreateAutomation).not.toHaveBeenCalled();
  });

  it("lists system messages as always sent, editable but not removable", () => {
    renderView({ automations: [systemRule] });

    expect(screen.getByText("Refund receipt")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /refund receipt/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /remove/i })).not.toBeInTheDocument();
  });

  it("builds a custom automation with its trigger and timing", async () => {
    const props = renderView();

    fireEvent.click(screen.getByRole("button", { name: /create custom automation/i }));
    fireEvent.change(screen.getByPlaceholderText(/parking reminder/i), {
      target: { value: "Parking info" },
    });
    fireEvent.change(screen.getByPlaceholderText(/write your message/i), {
      target: { value: "Park on 5th, {{first_name}}." },
    });
    fireEvent.click(screen.getByRole("button", { name: /create and turn on/i }));

    await waitFor(() => expect(props.onCreateAutomation).toHaveBeenCalledTimes(1));
    expect(props.onCreateAutomation).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Parking info",
        triggerKind: "before_doors",
        delaySeconds: -7200,
        channel: "sms",
        template: "Park on 5th, {{first_name}}.",
        enabled: true,
      }),
    );
  });
});
