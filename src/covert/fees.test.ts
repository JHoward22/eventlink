import { describe, expect, it } from "vitest";
import {
  applicationFeeMinor,
  instantPayoutFeeMinor,
  orderSplit,
  serviceFeeFor,
  serviceFeeMinor,
  stripeEstimateMinor,
} from "./fees";

// The same cases and expected values are checked against the database functions in
// supabase/tests/fees_check.sql, so the app and the server can never drift apart.
const fee = { bps: 1000, fixedMinor: 99, capMinor: null }; // 10% + $0.99, no cap
const split = { shareBps: 6000, stripeBps: 290, stripeFixedMinor: 30 }; // 60%, 2.9% + 30¢

const cases = [
  // name, net (after discount), paid tickets, tax, service fee, charge total, Stripe estimate, EventLink fee, promoter net
  ["$15 ticket", 1500, 1, 0, 249, 1749, 81, 101, 1567],
  ["$30 ticket", 3000, 1, 0, 399, 3399, 129, 162, 3108],
  ["$50 ticket", 5000, 1, 0, 599, 5599, 192, 244, 5163],
  ["$100 ticket", 10000, 1, 0, 1099, 11099, 352, 448, 10299],
  ["3 × $30", 9000, 3, 0, 1197, 10197, 326, 523, 9348],
  ["2 × $50, 20% promo", 8000, 2, 0, 998, 8998, 291, 424, 8283],
  ["$30 + $2.40 tax", 3000, 1, 240, 399, 3639, 136, 158, 3345],
  ["$20 + two free tickets", 2000, 1, 0, 299, 2299, 97, 121, 2081],
  ["free tickets only", 0, 0, 0, 0, 0, 0, 0, 0],
] as const;

describe("order money split (matches ticketing_service_fee / ticketing_application_fee)", () => {
  for (const [name, net, paid, tax, serviceFee, total, estimate, eventLink, promoter] of cases) {
    it(name, () => {
      expect(serviceFeeMinor(fee, net, paid)).toBe(serviceFee);
      expect(stripeEstimateMinor(split, total)).toBe(estimate);
      expect(applicationFeeMinor(split, serviceFee, total)).toBe(eventLink);
      expect(orderSplit(split, { netMinor: net, serviceFeeMinor: serviceFee, taxMinor: tax })).toEqual({
        chargeTotal: total,
        eventLinkFee: eventLink,
        stripeEstimate: estimate,
        promoterNet: promoter,
      });
    });
  }

  it("EventLink takes nothing when the estimated Stripe fee is more than the service fee", () => {
    const small = serviceFeeMinor({ bps: 0, fixedMinor: 10 }, 100, 1); // $1 ticket, 10¢ fee
    expect(small).toBe(10);
    expect(applicationFeeMinor(split, small, 110)).toBe(0);
  });

  it("the application fee always stays below the charge", () => {
    expect(applicationFeeMinor({ shareBps: 10000, stripeBps: 0, stripeFixedMinor: 0 }, 500, 500)).toBe(499);
  });

  it("caps the service fee per paid ticket", () => {
    expect(serviceFeeMinor({ ...fee, capMinor: 150 }, 3000, 1)).toBe(150);
    expect(serviceFeeMinor({ ...fee, capMinor: 150 }, 9000, 3)).toBe(450);
  });
});

describe("serviceFeeFor (dollars) rounds like the server", () => {
  it("$15.55 at 10% + $0.99 is $2.55, the same as the database (floating point used to give $2.54)", () => {
    expect(serviceFeeFor({ bps: 1000, fixed: 0.99 }, 15.55, 1)).toBe(2.55);
  });

  it("matches the cents version on the table above", () => {
    for (const [, net, paid, , serviceFee] of cases) {
      expect(serviceFeeFor({ bps: 1000, fixed: 0.99 }, net / 100, paid)).toBe(serviceFee / 100);
    }
  });

  it("no fee on free orders", () => {
    expect(serviceFeeFor({ bps: 1000, fixed: 0.99 }, 0, 2)).toBe(0);
    expect(serviceFeeFor({ bps: 1000, fixed: 0.99 }, 10, 0)).toBe(0);
  });
});

describe("instant payout cost (Stripe's price, passed on as is)", () => {
  const instant = { instantBps: 100, instantMinMinor: 50 };
  it("is 1% with a 50¢ minimum", () => {
    expect(instantPayoutFeeMinor(instant, 10000)).toBe(100);
    expect(instantPayoutFeeMinor(instant, 2000)).toBe(50);
    expect(instantPayoutFeeMinor(instant, 12345)).toBe(123);
    expect(instantPayoutFeeMinor(instant, 0)).toBe(0);
  });
});
