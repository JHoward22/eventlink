import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { SmsUsage } from "../types";
import { SmsUsageNote } from "./SmsUsageNote";
import { BuyTextsSheet } from "./BuyTextsSheet";
import { blastEstimate, textPackPriceMinor } from "../smsEstimate";

const usage = (patch: Partial<SmsUsage> = {}): SmsUsage => ({
  month: "2026-12-01",
  used: 1240,
  messages: 950,
  paused: 0,
  included: 4000,
  remaining: 2760,
  credits: 0,
  creditsUsed: 0,
  pricePerTextCenticents: 150,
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

  it("bought texts carry on after the month's texts", () => {
    expect(blastEstimate(usage({ remaining: 100, credits: 400 }), 1, 600)).toEqual({
      segments: 600,
      sendable: 500,
      paused: 100,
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
      "about 20 of 25 won't get the text unless you buy more. Emails still go.",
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
      /texts are paused until January 1 or until you buy more\. Emails still go\./,
    );
  });

  it("counts bought texts and offers to buy more", () => {
    const onBuy = vi.fn();
    render(
      <SmsUsageNote
        usage={usage({ used: 4300, creditsUsed: 300, remaining: 0, credits: 200 })}
        segmentsPerText={1}
        people={250}
        onBuy={onBuy}
      />,
    );
    expect(
      screen.getByText("Texts this month: 4,000 of 4,000 · 200 extra texts left"),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("about 50 of 250 won't get the text");
    fireEvent.click(screen.getByRole("button", { name: "Buy more texts" }));
    expect(onBuy).toHaveBeenCalled();
  });

  it("own Twilio: usage without a limit", () => {
    render(<SmsUsageNote usage={usage({ capped: false })} segmentsPerText={1} people={10} />);
    expect(
      screen.getByText("Texts this month: 1,240 (your own Twilio, no monthly limit)"),
    ).toBeInTheDocument();
  });
});

describe("buying texts", () => {
  it("prices texts like the server (rounded up to a cent)", () => {
    expect(textPackPriceMinor(500, 150)).toBe(750);
    expect(textPackPriceMinor(1000, 150)).toBe(1500);
    expect(textPackPriceMinor(1001, 150)).toBe(1502); // 1,501.5¢ rounds up
    expect(textPackPriceMinor(10000, 125)).toBe(12500);
  });

  it("picks a pack or any amount from 500, shows the price and buys", async () => {
    const onBuy = vi.fn().mockResolvedValue(undefined);
    render(<BuyTextsSheet pricePerTextCenticents={150} onBuy={onBuy} onClose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Buy 5,000 texts for $75.00" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "1,000" }));
    expect(screen.getByRole("button", { name: "Buy 1,000 texts for $15.00" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Number of texts"), { target: { value: "300" } });
    expect(screen.getByRole("button", { name: "Buy texts" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Number of texts"), { target: { value: "2500" } });
    fireEvent.click(screen.getByRole("button", { name: "Buy 2,500 texts for $37.50" }));
    expect(onBuy).toHaveBeenCalledWith(2500);
  });
});
