import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { guideFor } from "../guideContent";
import type { AccessInfo } from "../types";
import { GuideView } from "./GuideView";

const access = (overrides: Partial<AccessInfo>): AccessInfo => ({
  level: "full",
  finance: false,
  platformAdmin: false,
  canManageTeam: false,
  doorOnly: false,
  ...overrides,
});

const ids = (a: AccessInfo) => guideFor(a).map((topic) => topic.id);

describe("staff guide", () => {
  it("shows each person only what their access covers", () => {
    const door = access({ level: "door", doorOnly: true });
    expect(ids(door)).toEqual(["start", "door", "app"]);
    // Door staff get the scanner basics, not event setup or app-wide settings they can't use.
    const doorStart = guideFor(door).find((t) => t.id === "start")!;
    expect(doorStart.sections.map((s) => s.heading)).toEqual(["Door scanner staff"]);

    expect(ids(access({}))).toEqual(["start", "events", "door", "messages", "reports", "app"]);
    expect(ids(access({ level: "manager", finance: true, canManageTeam: true }))).toEqual([
      "start",
      "events",
      "door",
      "messages",
      "money",
      "reports",
      "team",
      "integrations",
      "app",
    ]);
    expect(
      ids(access({ level: "owner", finance: true, canManageTeam: true, platformAdmin: true })),
    ).toContain("platform");
    expect(ids(access({ level: "none" }))).toEqual([]);
  });

  it("opens topics and searches every topic", () => {
    render(<GuideView access={access({ finance: true })} onBack={() => {}} bottomNav={null} />);
    expect(screen.getByRole("button", { name: /Getting started/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: /Finances & refunds/ }));
    expect(screen.getByText("Refund an order")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search the guide"), { target: { value: "offline" } });
    expect(screen.getByText("When the signal drops")).toBeInTheDocument();
    expect(screen.queryByText("Refund an order")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search the guide"), { target: { value: "zzzz" } });
    expect(screen.getByText(/Nothing in the guide matches/)).toBeInTheDocument();
  });
});
