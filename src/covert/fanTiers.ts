import type { Event, TicketTier } from "./types";

/**
 * The ticket types a fan sees: public ones, plus "with an access code" ones once a password or
 * presale code unlocked them. Staff-only and hidden types never show. (Production's public catalog
 * already leaves the rest out; the demo keeps every type, so this keeps both the same.)
 */
export const isFanTier = (tier: TicketTier, unlocked = false) =>
  !tier.visibility || tier.visibility === "public" || (unlocked && tier.visibility === "code");

export const fanTiers = (event: Pick<Event, "tiers">, unlocked = false) =>
  event.tiers.filter((tier) => isFanTier(tier, unlocked));
