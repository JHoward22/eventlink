/**
 * EventLink's money math, in integer cents, with the same formulas and rounding as the database:
 *   service fee     = ticketing_service_fee()
 *   application fee = ticketing_application_fee()  (EventLink's share, sent to Stripe)
 * Rounding is half-up on whole cents ((x·bps + 5000) div 10000), so the two sides always agree.
 * The server's numbers are what gets charged; these are for display and must never differ.
 */

/** Percent (in basis points) of an amount in cents, rounded half-up to a whole cent. */
export function bpsOf(amountMinor: number, bps: number): number {
  return Math.floor((amountMinor * bps + 5000) / 10000);
}

/** Dollars (or any 2-decimal currency) to whole cents. */
export const toMinor = (amount: number) => Math.round(amount * 100);

/**
 * The buyer service fee in cents: percent of (subtotal − discount) + fixed per paid ticket, at most
 * the cap per paid ticket. Same as ticketing_service_fee(p_org, p_net_minor, p_paid_quantity).
 */
export function serviceFeeMinor(
  settings: { bps: number; fixedMinor: number; capMinor?: number | null },
  netMinor: number,
  paidQuantity: number,
): number {
  if (netMinor <= 0 || paidQuantity <= 0) return 0;
  const fee = bpsOf(netMinor, settings.bps) + settings.fixedMinor * paidQuantity;
  return settings.capMinor != null ? Math.min(fee, settings.capMinor * paidQuantity) : fee;
}

/**
 * The buyer service fee in dollars, from settings in dollars (the shape the app passes around).
 * Computed in cents so it matches the server exactly.
 */
export function serviceFeeFor(
  settings: { bps: number; fixed: number; cap?: number | null | undefined },
  net: number,
  paidQuantity: number,
) {
  return (
    serviceFeeMinor(
      {
        bps: settings.bps,
        fixedMinor: toMinor(settings.fixed),
        capMinor: settings.cap != null ? toMinor(settings.cap) : null,
      },
      toMinor(net),
      paidQuantity,
    ) / 100
  );
}

/** How EventLink's share of the service fee is worked out (ticketing_platform_settings). */
export type SplitSettings = {
  /** EventLink's share of the service fee left after the estimated Stripe fee, e.g. 6000 = 60%. */
  shareBps: number;
  /** Estimated Stripe card fee: percent of everything the buyer pays… */
  stripeBps: number;
  /** …plus this much per charge. */
  stripeFixedMinor: number;
};

/** Estimated Stripe card fee for one charge of chargeTotalMinor. */
export function stripeEstimateMinor(settings: SplitSettings, chargeTotalMinor: number): number {
  if (chargeTotalMinor <= 0) return 0;
  return bpsOf(chargeTotalMinor, settings.stripeBps) + settings.stripeFixedMinor;
}

/**
 * EventLink's application fee for one order, in cents. Same as ticketing_application_fee():
 * share × max(0, service fee − estimated Stripe fee), never negative and always less than the charge.
 */
export function applicationFeeMinor(
  settings: SplitSettings,
  serviceFee: number,
  chargeTotalMinor: number,
): number {
  if (chargeTotalMinor <= 0 || serviceFee <= 0) return 0;
  const margin = Math.max(0, serviceFee - stripeEstimateMinor(settings, chargeTotalMinor));
  const fee = bpsOf(margin, settings.shareBps);
  return Math.max(0, Math.min(fee, chargeTotalMinor - 1));
}

/** Everything one order's money comes to, in cents (display: Finances and checkout). */
export function orderSplit(
  settings: SplitSettings,
  amounts: { netMinor: number; serviceFeeMinor: number; taxMinor?: number },
) {
  const chargeTotal = amounts.netMinor + amounts.serviceFeeMinor + (amounts.taxMinor ?? 0);
  const eventLinkFee = applicationFeeMinor(settings, amounts.serviceFeeMinor, chargeTotal);
  const stripeEstimate = stripeEstimateMinor(settings, chargeTotal);
  return {
    /** What the buyer pays. */
    chargeTotal,
    /** EventLink's fee (application fee). */
    eventLinkFee,
    /** Estimated Stripe card fee (Stripe's real fee shows on each order once paid). */
    stripeEstimate,
    /** What lands in the promoter's Stripe balance, estimated. */
    promoterNet: Math.max(0, chargeTotal - eventLinkFee - stripeEstimate),
  };
}

/** Stripe's cost for an instant payout of amountMinor: a percent with a minimum. */
export function instantPayoutFeeMinor(
  settings: { instantBps: number; instantMinMinor: number },
  amountMinor: number,
): number {
  if (amountMinor <= 0) return 0;
  return Math.max(bpsOf(amountMinor, settings.instantBps), settings.instantMinMinor);
}
