import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SmsUsage } from "../types";
import { SmsUsageNote } from "./SmsUsageNote";
import { blastEstimate } from "../smsEstimate";

const usage = (patch: Partial<SmsUsage> = {}): SmsUsage => ({
  month: "2026-12-01",
  used: 1240,
  messages: 950,
  paused: 0,
  included: 4000,
  remaining: 2760,
  capped: true,
  overCap: false,
  ...patch,
});

describe("blast estimate", () => {
  it("fits when there are texts left", () => {
    expect(blastEstimate(usage(), 2, 500)).toEqual({ segments: 1000, sendable: 500, paused: 0 });
  });

  it("counts who would be left out past the month's texts", () => {
    // 2,760 left at 2 segments each: 1,380 people get it, 120 don't.
    expect(blastEstimate(usage(), 2, 1500)).toEqual({
      segments: 3000,
      sendable: 1380,
      paused: 120,
    });
  });

  it("never caps a team's own Twilio", () => {
    expect(blastEstimate(usage({ capped: false, remaining: 0 }), 3, 100)).toEqual({
      segments: 300,
      sendable: 100,
      paused: 0,
    });
  });
});

describe("texts this month", () => {
  it("shows usage, this message's estimate and no warning when it fits", () => {
    render(<SmsUsageNote usage={usage()} segmentsPerText={1} people={300} />);
    expect(screen.getByText("Texts this month: 1,240 of 4,000")).toBeInTheDocument();
    expect(screen.getByText(/1 segment per text × 300 people ≈ 300 texts/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("warns when the blast would go past the month's texts", () => {
    render(
      <SmsUsageNote usage={usage({ used: 3990, remaining: 10 })} segmentsPerText={2} people={25} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "about 20 of 25 won't get the text. Emails still go.",
    );
  });

  it("says texts are paused once the month is used up", () => {
    render(
      <SmsUsageNote
        usage={usage({ used: 4000, remaining: 0, overCap: true })}
        segmentsPerText={1}
        people={10}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      /texts are paused until January 1\. Emails still go\./,
    );
  });

  it("own Twilio: usage without a limit", () => {
    render(<SmsUsageNote usage={usage({ capped: false })} segmentsPerText={1} people={10} />);
    expect(
      screen.getByText("Texts this month: 1,240 (your own Twilio, no monthly limit)"),
    ).toBeInTheDocument();
  });
});
