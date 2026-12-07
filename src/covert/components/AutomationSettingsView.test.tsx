import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AutomationSettingsView } from "./AutomationSettingsView";

const noop = async () => undefined;

describe("AutomationSettingsView", () => {
  it("turns a suggested workflow into a persisted automation rule", async () => {
    const onCreateAutomation = vi.fn(noop);

    render(
      <AutomationSettingsView
        automations={[]}
        events={[]}
        onToggleAutomation={noop}
        onUpdateAutomation={noop}
        onCreateAutomation={onCreateAutomation}
        onDeleteAutomation={noop}
        onBack={() => undefined}
        bottomNav={null}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /purchase follow-up/i }));
    expect(screen.getByDisplayValue("Purchase follow-up")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /create and enable/i }));

    await waitFor(() => expect(onCreateAutomation).toHaveBeenCalledTimes(1));
    expect(onCreateAutomation).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Purchase follow-up",
        triggerKind: "order_confirmed",
        channel: "both",
        enabled: true,
      }),
    );
  });
});
