import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChoosePasswordScreen, InvitationPrompt } from "./InvitationPrompt";
import type { TeamInvitation } from "../types";

const invite = (id: string, name: string): TeamInvitation => ({
  organizationId: id,
  organizationName: name,
  organizationSlug: name.toLowerCase(),
  logoUrl: null,
  invitedBy: "Olu",
  invitedAt: "2026-12-10T12:00:00Z",
  expiresAt: "2026-12-17T12:00:00Z",
});

describe("InvitationPrompt", () => {
  it("joins only the team chosen", async () => {
    const onAccept = vi.fn().mockResolvedValue(undefined);
    const onDecline = vi.fn().mockResolvedValue(undefined);
    render(
      <InvitationPrompt
        invitations={[invite("a", "Alpha"), invite("b", "Beta")]}
        onAccept={onAccept}
        onDecline={onDecline}
        onLater={() => undefined}
      />,
    );
    expect(screen.getByText("You're invited to teams")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Join Beta" }));
    await waitFor(() => expect(onAccept).toHaveBeenCalledWith("b"));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).not.toHaveBeenCalled();
  });

  it("declines a team and shows why something failed", async () => {
    const onDecline = vi.fn().mockRejectedValue(new Error("No pending invitation"));
    render(
      <InvitationPrompt
        invitations={[invite("a", "Alpha")]}
        onAccept={vi.fn()}
        onDecline={onDecline}
        onLater={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(onDecline).toHaveBeenCalledWith("a"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No pending invitation");
  });

  it("can be put off", () => {
    const onLater = vi.fn();
    render(
      <InvitationPrompt
        invitations={[invite("a", "Alpha")]}
        onAccept={vi.fn()}
        onDecline={vi.fn()}
        onLater={onLater}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(onLater).toHaveBeenCalled();
  });
});

describe("ChoosePasswordScreen", () => {
  it("needs 8+ characters typed twice before saving", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ChoosePasswordScreen email="kai@example.com" onSave={onSave} />);
    const save = screen.getByRole("button", { name: "Save password" });
    fireEvent.change(document.querySelector('input[name="new-password"]')!, {
      target: { value: "short" },
    });
    expect(screen.getByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.change(document.querySelector('input[name="new-password"]')!, {
      target: { value: "long-enough-1" },
    });
    fireEvent.change(document.querySelector('input[name="confirm-password"]')!, {
      target: { value: "long-enough-2" },
    });
    expect(screen.getByText("The passwords don't match.")).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.change(document.querySelector('input[name="confirm-password"]')!, {
      target: { value: "long-enough-1" },
    });
    fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("long-enough-1"));
  });
});
