// @ts-nocheck -- moved from the former Ticket setup page; strict types pending
import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import type { EventPolicy, PromoCode, TicketTier } from "../types";
import {
  PERK_KIND_LABEL,
  PERK_PRESETS,
  POLICY_LABEL,
  TIER_KIND_LABEL,
  TIER_NAME_PRESETS,
  fromLocalInput,
  toLocalInput,
} from "../ticketSetup";
import { POLICY_PRESETS, TRANSFER_POLICY, newTier } from "../eventScreen";

/**
 * The ticket parts of the event screen's Tickets tab: ticket types (name, price, number,
 * description, perks, more options), promo and access codes, and buyer policies.
 */

export function PresetInput({
  value,
  onChange,
  presets,
  label,
  placeholder,
  onPick,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  presets: string[];
  label: string;
  placeholder?: string;
  onPick?: (value: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  // Every suggestion on opening; once typing starts, only the ones that match.
  const [typed, setTyped] = useState(false);
  const query = value.trim().toLowerCase();
  const shown = typed && query ? presets.filter((p) => p.toLowerCase().includes(query)) : presets;
  return (
    <div className={className}>
      <div className="relative">
        <input
          aria-label={label}
          name={label.toLowerCase().replace(/\s+/g, "-")}
          className="co-input pr-11 text-[14px] font-semibold"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => {
            setTyped(false);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            onChange(e.target.value);
            setTyped(true);
            setOpen(true);
          }}
        />
        <button
          type="button"
          aria-label={open ? `Hide ${label} suggestions` : `Show ${label} suggestions`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setTyped(false);
            setOpen((o) => !o);
          }}
          className="absolute inset-y-0 right-1 my-auto flex size-9 items-center justify-center rounded-xl text-white/45"
        >
          <ChevronDown
            size={16}
            className={open ? "rotate-180 transition-transform" : "transition-transform"}
          />
        </button>
      </div>
      {open && shown.length > 0 && (
        <div
          role="listbox"
          aria-label={label}
          className="mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-white/10 bg-[#161616] p-1"
        >
          {shown.map((preset) => (
            <button
              key={preset}
              type="button"
              role="option"
              aria-selected={preset.toLowerCase() === query}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(preset);
                onPick?.(preset);
                setOpen(false);
              }}
              className="flex min-h-10 w-full items-center justify-between rounded-lg px-3 text-left text-[13px] text-white/85 hover:bg-white/[0.06]"
            >
              {preset}
              {preset.toLowerCase() === query && <Check size={14} className="text-[#F5A524]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export const Field = ({ label, children, className = "" }) => (
  <label className={`block ${className}`}>
    <span className="mb-1.5 block text-[12px] font-semibold text-white/50">{label}</span>
    {children}
  </label>
);


/**
 * Ticket types. rsvpOnly: every type is a free RSVP. capacityOn: every type shares the event
 * capacity, so each number is that type's maximum. passwordOn: who can buy is set by the password.
 */
export function TicketTypesSection({
  tiers,
  setTiers,
  rsvpOnly,
  capacityOn,
  passwordOn,
}: {
  tiers: TicketTier[];
  setTiers: (next: TicketTier[]) => void;
  rsvpOnly: boolean;
  capacityOn: boolean;
  passwordOn: boolean;
}) {
  const [expandedTiers, setExpandedTiers] = useState<Set<string>>(new Set());
  const toggleTier = (id: string) =>
    setExpandedTiers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const setTier = (index: number, patch: Partial<TicketTier>) =>
    setTiers(tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
  const setPerk = (tierIndex: number, perkIndex: number, patch) =>
    setTier(tierIndex, {
      entitlements: (tiers[tierIndex].entitlements || []).map((perk, j) =>
        j === perkIndex ? { ...perk, ...patch } : perk,
      ),
    });
  return (
    <>
      <div className="space-y-3">
        {tiers.map((tier, index) => {
          const expanded = expandedTiers.has(tier.id);
          return (
            <div
              key={tier.id}
              className="rounded-2xl border border-white/[0.07] bg-[#111] p-3.5 space-y-3"
            >
              <div className="flex items-start gap-2">
                <PresetInput
                  className="min-w-0 flex-1"
                  label="Ticket name"
                  value={tier.name}
                  presets={TIER_NAME_PRESETS}
                  placeholder="Pick or type a ticket name"
                  onChange={(name) =>
                    setTier(index, {
                      name,
                      // The release name follows the ticket name unless it was set separately.
                      ...(tier.releaseName === tier.name || !tier.releaseName
                        ? { releaseName: name }
                        : {}),
                    })
                  }
                  onPick={(name) => {
                    // Picking "RSVP" makes it an RSVP: always free, no fees.
                    if (name === "RSVP")
                      setTier(index, { name, releaseName: name, kind: "rsvp", price: 0 });
                  }}
                />
                <button
                  aria-label="Remove ticket"
                  title={
                    tier.sold > 0
                      ? "Tickets were sold: set the number of tickets to what's sold instead"
                      : "Remove ticket"
                  }
                  type="button"
                  disabled={tier.sold > 0}
                  onClick={() => setTiers(tiers.filter((_, i) => i !== index))}
                  className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-red-400/70 hover:text-red-400 disabled:opacity-25"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {rsvpOnly || tier.kind === "rsvp" ? (
                  <div>
                    <span className="mb-1.5 block text-[12px] font-semibold text-white/50">
                      Price
                    </span>
                    <p className="flex min-h-12 items-center rounded-[0.875rem] border border-[#34D399]/25 bg-[#34D399]/10 px-4 text-[13px] font-semibold text-[#34D399]">
                      Free · no fees
                    </p>
                  </div>
                ) : (
                  <Field label="Price ($)">
                    <input
                      name="ticket-price"
                      className="co-input text-[14px]"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={Number.isFinite(tier.price) ? tier.price : ""}
                      onChange={(e) =>
                        setTier(index, {
                          price: e.target.value === "" ? 0 : Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                )}
                <Field
                  label={
                    capacityOn
                      ? "Most of this type"
                      : rsvpOnly || tier.kind === "rsvp"
                        ? "Number of spots"
                        : "Number of tickets"
                  }
                >
                  <input
                    name="ticket-quantity"
                    className="co-input text-[14px]"
                    type="number"
                    inputMode="numeric"
                    min={tier.sold}
                    step="1"
                    value={tier.quantity}
                    onChange={(e) => {
                      const quantity =
                        e.target.value === "" ? 0 : Math.floor(Number(e.target.value));
                      // Tickets sharing inventory share one number (not with an event capacity limit,
                      // where each type's number is its own maximum).
                      setTiers(
                        tiers.map((item, i) =>
                          i === index ||
                          (!capacityOn &&
                            tier.inventoryPoolId &&
                            item.inventoryPoolId === tier.inventoryPoolId)
                            ? { ...item, quantity }
                            : item,
                        ),
                      );
                    }}
                  />
                </Field>
              </div>
              <p className="text-[11px] text-white/35">
                {capacityOn
                  ? "Shares the event capacity"
                  : `${tier.sold} sold${tier.quantity > 0 ? ` · ${Math.max(0, tier.quantity - tier.sold)} left` : ""}`}
              </p>
              <Field label="Description (optional)">
                <textarea
                  name="ticket-description"
                  className="co-input min-h-[64px] resize-y text-[13px]"
                  value={tier.description || ""}
                  placeholder="What's included, where it's located, anything buyers should know"
                  onChange={(e) => setTier(index, { description: e.target.value })}
                />
              </Field>

              {/* Perks */}
              <div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] font-bold text-white/55">Included perks</p>
                  <button
                    type="button"
                    onClick={() =>
                      setTier(index, {
                        entitlements: [
                          ...(tier.entitlements || []),
                          {
                            code: `perk-${Date.now().toString(36)}`,
                            name: "",
                            kind: "other",
                            quantity: 1,
                            description: "",
                          },
                        ],
                      })
                    }
                    className="text-[12px] font-semibold text-[#F5A524]"
                  >
                    + Add perk
                  </button>
                </div>
                {(tier.entitlements || []).length === 0 && (
                  <p className="text-[12px] text-white/35">
                    None. Add early entry, a meet & greet, merch…
                  </p>
                )}
                {(tier.entitlements || []).map((perk, perkIndex) => (
                  <div
                    key={`${perk.code}-${perkIndex}`}
                    className="space-y-2 border-t border-white/[0.05] pt-2.5 first:border-t-0 first:pt-0"
                  >
                    <div className="flex items-start gap-2">
                      <PresetInput
                        className="min-w-0 flex-1"
                        label="Perk name"
                        value={perk.name}
                        presets={PERK_PRESETS.map((p) => p.name)}
                        placeholder="Pick or type a perk"
                        onChange={(name) => setPerk(index, perkIndex, { name })}
                        onPick={(name) => {
                          const preset = PERK_PRESETS.find((p) => p.name === name);
                          if (preset) setPerk(index, perkIndex, { name, kind: preset.kind });
                        }}
                      />
                      <button
                        aria-label="Remove perk"
                        type="button"
                        onClick={() =>
                          setTier(index, {
                            entitlements: (tier.entitlements || []).filter(
                              (_, j) => j !== perkIndex,
                            ),
                          })
                        }
                        className="mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-red-400/70"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <div className="grid grid-cols-[1fr_88px] gap-2">
                      <select
                        aria-label="Perk type"
                        name="perk-type"
                        className="co-input text-[13px]"
                        value={perk.kind}
                        onChange={(e) => setPerk(index, perkIndex, { kind: e.target.value })}
                      >
                        {Object.entries(PERK_KIND_LABEL).map(([kind, text]) => (
                          <option key={kind} value={kind}>
                            {text}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Perk quantity"
                        name="perk-quantity"
                        className="co-input text-center text-[13px]"
                        type="number"
                        min="1"
                        max="100"
                        value={perk.quantity}
                        onChange={(e) =>
                          setPerk(index, perkIndex, {
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                      />
                    </div>
                    <input
                      aria-label="Perk description"
                      name="perk-description"
                      className="co-input text-[13px]"
                      value={perk.description || ""}
                      placeholder="Details (optional): time, where to go, what's included"
                      onChange={(e) => setPerk(index, perkIndex, { description: e.target.value })}
                    />
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => toggleTier(tier.id)}
                className="flex w-full items-center justify-between rounded-xl px-1 py-1.5 text-[12px] font-semibold text-white/55"
              >
                More options (limits, release window{rsvpOnly ? "" : ", type"}
                {passwordOn ? "" : ", who can buy"})
                {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {expanded && (
                <div className="space-y-3.5 border-t border-white/[0.07] pt-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {!rsvpOnly && (
                    <Field label="Type">
                      <select
                        name="ticket-type"
                        className="co-input text-[13px]"
                        value={tier.kind || "admission"}
                        onChange={(e) =>
                          setTier(index, {
                            kind: e.target.value,
                            ...(e.target.value === "rsvp" ? { price: 0 } : {}),
                          })
                        }
                      >
                        {/* Tables live in the VIP tables & suite deposits section. */}
                        {Object.entries(TIER_KIND_LABEL)
                          .filter(([kind]) => kind !== "table")
                          .map(([kind, text]) => (
                            <option key={kind} value={kind}>
                              {text}
                            </option>
                          ))}
                      </select>
                    </Field>
                    )}
                    {!passwordOn && (
                    <Field label="Who can buy it">
                      <select
                        name="ticket-visibility"
                        className="co-input text-[13px]"
                        value={tier.visibility || "public"}
                        onChange={(e) => setTier(index, { visibility: e.target.value })}
                      >
                        <option value="public">Everyone (public)</option>
                        <option value="code">With an access code</option>
                        <option value="staff">Staff only</option>
                        <option value="hidden">Hidden</option>
                      </select>
                    </Field>
                    )}
                    <Field label="Zone (optional)">
                      <input
                        name="ticket-zone"
                        className="co-input text-[13px]"
                        placeholder="GA, Floor, VIP…"
                        value={tier.zone || ""}
                        onChange={(e) => setTier(index, { zone: e.target.value })}
                      />
                    </Field>
                    <Field label="Most one buyer can get">
                      <input
                        name="ticket-limit"
                        className="co-input text-[13px]"
                        type="number"
                        min="1"
                        max="100"
                        value={tier.purchaseLimit ?? 8}
                        onChange={(e) => setTier(index, { purchaseLimit: Number(e.target.value) })}
                      />
                    </Field>
                    <Field label="People each ticket admits">
                      <input
                        name="ticket-admits"
                        className="co-input text-[13px]"
                        type="number"
                        min="1"
                        max="100"
                        value={tier.admissionCount ?? 1}
                        onChange={(e) => setTier(index, { admissionCount: Number(e.target.value) })}
                      />
                    </Field>
                    {!capacityOn && (
                    <Field label="Inventory">
                      <select
                        name="ticket-pool"
                        className="co-input text-[13px]"
                        value={tier.inventoryPoolId || ""}
                        onChange={(e) => {
                          const poolId = e.target.value || undefined;
                          const shared = tiers.find((item) => item.inventoryPoolId === poolId);
                          setTier(index, {
                            inventoryPoolId: poolId,
                            quantity: shared?.quantity ?? tier.quantity,
                          });
                        }}
                      >
                        <option value="">Its own tickets</option>
                        {tiers
                          .filter((other) => other.inventoryPoolId && other.id !== tier.id)
                          .map((other) => (
                            <option key={other.id} value={other.inventoryPoolId}>
                              Share with {other.name || "another ticket"}
                            </option>
                          ))}
                      </select>
                    </Field>
                    )}
                  </div>

                  <div>
                    <p className="mb-2 text-[12px] font-semibold text-white/50">
                      Release window (optional)
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Starts">
                        <input
                          name="release-start"
                          className="co-input text-[13px]"
                          type="datetime-local"
                          value={toLocalInput(tier.releaseStartAt)}
                          onChange={(e) =>
                            setTier(index, { releaseStartAt: fromLocalInput(e.target.value) })
                          }
                        />
                      </Field>
                      <Field label="Ends">
                        <input
                          name="release-end"
                          className="co-input text-[13px]"
                          type="datetime-local"
                          value={toLocalInput(tier.releaseEndAt)}
                          onChange={(e) =>
                            setTier(index, { releaseEndAt: fromLocalInput(e.target.value) })
                          }
                        />
                      </Field>
                      <Field label="Release name">
                        <input
                          name="release-name"
                          className="co-input text-[13px]"
                          value={tier.releaseName || tier.name}
                          onChange={(e) => setTier(index, { releaseName: e.target.value })}
                        />
                      </Field>
                      {!capacityOn && (
                      <Field label="Release cap">
                        <input
                          name="release-cap"
                          className="co-input text-[13px]"
                          type="number"
                          min="0"
                          placeholder="No limit"
                          value={tier.releaseLimit ?? ""}
                          onChange={(e) =>
                            setTier(index, {
                              releaseLimit:
                                e.target.value === "" ? undefined : Number(e.target.value),
                            })
                          }
                        />
                      </Field>
                      )}
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2.5 py-1">
                    <input
                      type="checkbox"
                      name="ticket-accessible"
                      checked={tier.accessibility || false}
                      onChange={(e) => setTier(index, { accessibility: e.target.checked })}
                      className="size-4 rounded"
                    />
                    <span className="text-[13px] text-white/65">Accessible tickets</span>
                  </label>

                  {(tier.kind === "table" || tier.kind === "deposit") && (
                    <div className="space-y-2 rounded-xl bg-white/[0.03] p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-[12px] font-bold text-white/50">
                          Tables / reserved units
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setTier(index, {
                              reservedUnits: [
                                ...(tier.reservedUnits || []),
                                {
                                  label: `Table ${(tier.reservedUnits || []).length + 1}`,
                                  partySize: tier.admissionCount || 1,
                                  status: "available",
                                },
                              ],
                            })
                          }
                          className="text-[12px] font-semibold text-[#F5A524]"
                        >
                          + Add table
                        </button>
                      </div>
                      {(tier.reservedUnits || []).map((unit, unitIndex) => {
                        const locked = unit.status === "held" || unit.status === "sold";
                        const setUnit = (patch) =>
                          setTier(index, {
                            reservedUnits: (tier.reservedUnits || []).map((entry, j) =>
                              j === unitIndex ? { ...entry, ...patch } : entry,
                            ),
                          });
                        return (
                          <div
                            key={`${unit.label}-${unitIndex}`}
                            className="flex items-center gap-2"
                          >
                            <input
                              aria-label="Table name"
                              name="unit-label"
                              disabled={locked}
                              className="co-input flex-1 text-[12px] disabled:opacity-50"
                              value={unit.label}
                              onChange={(e) => setUnit({ label: e.target.value })}
                            />
                            <input
                              aria-label="Party size"
                              name="unit-party"
                              disabled={locked}
                              className="co-input w-20 text-[12px] disabled:opacity-50"
                              type="number"
                              min="1"
                              max="100"
                              value={unit.partySize}
                              onChange={(e) => setUnit({ partySize: Number(e.target.value) })}
                            />
                            {locked ? (
                              <span className="w-12 shrink-0 text-center text-[11px] text-white/40">
                                {unit.status}
                              </span>
                            ) : (
                              <button
                                aria-label="Remove table"
                                type="button"
                                onClick={() =>
                                  setTier(index, {
                                    reservedUnits: (tier.reservedUnits || []).filter(
                                      (_, j) => j !== unitIndex,
                                    ),
                                  })
                                }
                                className="shrink-0 text-red-400/60 hover:text-red-400"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {/* A ticket (priced) or an RSVP (always free, no fees). */}
        <div className={`grid gap-2.5 ${rsvpOnly ? "grid-cols-1" : "grid-cols-2"}`}>
          {(rsvpOnly ? (["rsvp"] as const) : (["admission", "rsvp"] as const)).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => setTiers([...tiers, newTier(kind, tiers.length)])}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-white/50 transition-colors hover:border-[#F5A524]/40 hover:text-white/80"
            >
              <Plus size={15} />
              {kind === "rsvp" ? "Add an RSVP" : "Add a ticket"}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function CodesSection({
  promoCodes,
  setPromoCodes,
}: {
  promoCodes: PromoCode[];
  setPromoCodes: (next: PromoCode[]) => void;
}) {
  return (
    <>
      <div className="space-y-3">
        {promoCodes.map((code, index) => {
          const setCode = (patch) =>
            setPromoCodes(
              promoCodes.map((item, i) => (i === index ? { ...item, ...patch } : item)),
            );
          const active = code.active !== false;
          return (
            <div
              key={code.id}
              className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#111] p-3.5"
            >
              <div className="flex items-center gap-2">
                <input
                  aria-label="Code"
                  name="promo-code"
                  className="co-input flex-1 font-mono text-[14px] font-bold uppercase tracking-wider"
                  value={code.code}
                  onChange={(e) =>
                    setCode({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })
                  }
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={active}
                  aria-label={active ? "Code is on" : "Code is paused"}
                  onClick={() => setCode({ active: !active })}
                  className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${active ? "bg-[#F5A524]" : "bg-white/[0.12]"}`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${active ? "translate-x-4" : ""}`}
                  />
                </button>
                <button
                  aria-label="Remove code"
                  type="button"
                  onClick={() => setPromoCodes(promoCodes.filter((_, i) => i !== index))}
                  className="flex size-10 shrink-0 items-center justify-center text-red-400/60 hover:text-red-400"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Kind">
                  <select
                    name="promo-kind"
                    className="co-input text-[13px]"
                    value={code.codeKind || "discount"}
                    onChange={(e) => setCode({ codeKind: e.target.value })}
                  >
                    <option value="discount">Discount</option>
                    <option value="access">Access (unlocks hidden tickets)</option>
                  </select>
                </Field>
                <Field label="Discount">
                  <select
                    name="promo-discount-type"
                    disabled={code.codeKind === "access"}
                    className="co-input text-[13px] disabled:opacity-40"
                    value={code.discountType}
                    onChange={(e) => setCode({ discountType: e.target.value })}
                  >
                    <option value="percent">Percent off</option>
                    <option value="fixed">Dollars off</option>
                  </select>
                </Field>
                <Field label="Amount">
                  <input
                    name="promo-value"
                    disabled={code.codeKind === "access"}
                    className="co-input text-[13px] disabled:opacity-40"
                    type="number"
                    min="0"
                    max={code.discountType === "percent" ? 100 : undefined}
                    value={code.value}
                    onChange={(e) => setCode({ value: Number(e.target.value) })}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Valid from">
                  <input
                    name="promo-from"
                    className="co-input text-[13px]"
                    type="datetime-local"
                    value={toLocalInput(code.validFrom)}
                    onChange={(e) => setCode({ validFrom: fromLocalInput(e.target.value) })}
                  />
                </Field>
                <Field label="Valid until">
                  <input
                    name="promo-until"
                    className="co-input text-[13px]"
                    type="datetime-local"
                    value={toLocalInput(code.validUntil)}
                    onChange={(e) => setCode({ validUntil: fromLocalInput(e.target.value) })}
                  />
                </Field>
                <Field label="Max uses">
                  <input
                    name="promo-max"
                    className="co-input text-[13px]"
                    type="number"
                    min="1"
                    placeholder="Unlimited"
                    value={code.maxUsage ?? ""}
                    onChange={(e) =>
                      setCode({
                        maxUsage: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                  />
                </Field>
              </div>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() =>
            setPromoCodes([
              ...promoCodes,
              {
                id: `new-${crypto.randomUUID()}`,
                code: "NEWCODE",
                codeKind: "discount",
                discountType: "percent",
                value: 10,
                usageCount: 0,
                active: true,
              },
            ])
          }
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-white/50 transition-colors hover:border-[#F5A524]/40 hover:text-white/80"
        >
          <Plus size={15} />
          Add a code
        </button>
      </div>
    </>
  );
}

const POLICY_KEYS = (Object.keys(POLICY_LABEL) as (keyof EventPolicy)[]).filter((key) => key !== "transfer");

/** Buyer policies: every one is required; a preset fills them in. Transfers are never allowed. */
export function PoliciesSection({
  policy,
  setPolicy,
}: {
  policy: EventPolicy;
  setPolicy: (next: EventPolicy) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <p className="w-full text-[12px] text-white/45">Every policy is required. A preset fills them all in:</p>
        {(Object.keys(POLICY_PRESETS) as (keyof typeof POLICY_PRESETS)[]).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setPolicy(POLICY_PRESETS[name])}
            className="min-h-[38px] rounded-[10px] co-press border border-white/[0.12] px-4 text-[12px] font-semibold text-white/70 transition-colors hover:border-[#F5A524]/40 hover:text-white"
          >
            {name} preset
          </button>
        ))}
      </div>
      {POLICY_KEYS.map((key) => (
        <Field key={key} label={POLICY_LABEL[key]}>
          <textarea
            name={`policy-${key}`}
            className="co-input min-h-[72px] resize-y text-[13px]"
            value={policy[key]}
            onChange={(e) => setPolicy({ ...policy, [key]: e.target.value })}
          />
        </Field>
      ))}
      <p className="rounded-xl bg-white/[0.04] px-3.5 py-3 text-[12px] text-white/55">
        <span className="font-semibold text-white/75">{POLICY_LABEL.transfer}:</span> {TRANSFER_POLICY}
      </p>
    </div>
  );
}
