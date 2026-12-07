/**
 * The buyer-paid service fee, the same formula as ticketing_service_fee on the server:
 * percent of (subtotal − discount) + a fixed amount per paid ticket, at most the cap per paid ticket.
 * The server's number is what gets charged; this is for display.
 */
export function serviceFeeFor(
  settings: { bps: number; fixed: number; cap?: number | null | undefined },
  net: number,
  paidQuantity: number,
) {
  if (net <= 0 || paidQuantity <= 0) return 0;
  const fee = Math.round(net * settings.bps) / 10000 + settings.fixed * paidQuantity;
  const capped = settings.cap != null ? Math.min(fee, settings.cap * paidQuantity) : fee;
  return Math.round(capped * 100) / 100;
}
