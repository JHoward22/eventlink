// @ts-nocheck -- ported prototype code; strict types pending
import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import type { Event, EventPolicy, PromoCode, TicketTier } from "../types";
import { MobileScreen, MobileHeader, Button } from "./MobileShell";

const EMPTY_POLICY: EventPolicy = {
  cancellation: "",
  reschedule: "",
  refund: "",
  transfer: "",
  reentry: "",
  age: "",
  accessibility: "",
  feeTaxDisplay: "",
  delivery: "",
};

const PRESETS: Record<"4th Rope" | "Concert", EventPolicy> = {
  "4th Rope": {
    cancellation: "Refund the ticket price if the event is cancelled and not rescheduled.",
    reschedule: "Tickets remain valid for the rescheduled date.",
    refund: "All sales are final except for a cancelled event.",
    transfer: "Tickets may be transferred before doors open.",
    reentry: "No re-entry after the pass is scanned.",
    age: "All ages unless the event listing says otherwise.",
    accessibility: "Contact the venue for accessible inventory and assistance.",
    feeTaxDisplay: "The complete price, fees, and taxes are shown before confirmation.",
    delivery: "Digital passes are delivered by transactional email.",
  },
  Concert: {
    cancellation: "Refund the ticket price if the event is cancelled and not rescheduled.",
    reschedule: "Tickets remain valid for the rescheduled date.",
    refund: "All sales are final except for a cancelled event.",
    transfer: "Tickets may be transferred before the event.",
    reentry: "Re-entry is not permitted unless venue staff approve it.",
    age: "Age restrictions appear on the public event listing.",
    accessibility: "Accessible inventory and venue assistance are available on request.",
    feeTaxDisplay: "The complete price, fees, and taxes are shown before confirmation.",
    delivery: "Digital passes are delivered by transactional email.",
  },
};

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export function TicketSetupPage({
  event,
  onSave,
  onBack,
}: {
  event: Event;
  onSave: (event: Event) => Promise<void>;
  onBack: () => void;
  canonicalEventUrl?: string;
}) {
  const [slug, setSlug] = useState(event.publicSlug || slugify(event.name));
  const [description, setDescription] = useState(event.description || "");
  const [image, setImage] = useState(event.image || "");
  const [salesStartAt, setSalesStartAt] = useState(event.salesStartAt || "");
  const [salesEndAt, setSalesEndAt] = useState(event.salesEndAt || "");
  const [tiers, setTiers] = useState<TicketTier[]>(event.tiers);
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>(event.promoCodes || []);
  const [policy, setPolicy] = useState<EventPolicy>(event.ticketingPolicy || EMPTY_POLICY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedTiers, setExpandedTiers] = useState<Set<string>>(new Set());
  const fields = useMemo(() => Object.keys(EMPTY_POLICY) as (keyof EventPolicy)[], []);

  const save = async (publish: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...event,
        publicSlug: slugify(slug),
        description,
        image,
        salesStartAt: salesStartAt || undefined,
        salesEndAt: salesEndAt || undefined,
        tiers,
        promoCodes,
        ticketingPolicy: policy,
        status: publish ? "Live" : "Draft",
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to save ticket setup.");
    } finally {
      setSaving(false);
    }
  };

  const toggleTier = (id: string) =>
    setExpandedTiers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const sectionHeader = (label: string) => (
    <div className="flex items-center gap-3 mt-7 mb-3 first:mt-0">
      <span className="text-[13px] font-bold text-[#F5A524]">{label}</span>
      <div className="flex-1 h-px bg-[#F5A524]/20" />
    </div>
  );

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Ticket Setup"
          subtitle={event.name}
          onBack={onBack}
        />
      }
      bottomBar={
        <div className="flex gap-2.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(false)}
            className="flex-1 min-h-[48px] rounded-full border border-white/10 text-[14px] font-bold text-white/70 disabled:opacity-50 hover:bg-white/[0.05] transition-colors"
          >
            Save Draft
          </button>
          <Button
            disabled={saving}
            onClick={() => void save(true)}
            variant="gold"
            className="flex-1 text-[14px] rounded-full"
          >
            {saving ? "Saving…" : "Publish"}
          </Button>
        </div>
      }
    >
      <div className="pb-2">
        {error && (
          <div className="mb-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-[13px] text-red-300">
            {error}
          </div>
        )}

        {/* ── Event Details ── */}
        {sectionHeader("Event Details")}
        <div className="space-y-3">
          <div>
            <p className="text-[12px] font-semibold text-white/50 mb-1.5">Public URL slug</p>
            <input
              className="co-input font-mono text-[13px]"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="my-event-slug"
            />
          </div>
          <div>
            <p className="text-[12px] font-semibold text-white/50 mb-1.5">Artwork URL</p>
            <input
              className="co-input text-[13px]"
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder="https://…"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[12px] font-semibold text-white/50 mb-1.5">Sales open</p>
              <input
                className="co-input text-[13px]"
                type="datetime-local"
                value={salesStartAt.slice(0, 16)}
                onChange={(e) =>
                  setSalesStartAt(e.target.value ? new Date(e.target.value).toISOString() : "")
                }
              />
            </div>
            <div>
              <p className="text-[12px] font-semibold text-white/50 mb-1.5">Sales close</p>
              <input
                className="co-input text-[13px]"
                type="datetime-local"
                value={salesEndAt.slice(0, 16)}
                onChange={(e) =>
                  setSalesEndAt(e.target.value ? new Date(e.target.value).toISOString() : "")
                }
              />
            </div>
          </div>
          <div>
            <p className="text-[12px] font-semibold text-white/50 mb-1.5">Public description</p>
            <textarea
              className="co-input min-h-[80px] resize-none text-[13px]"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the event for fans…"
            />
          </div>
        </div>

        {/* ── Ticket Tiers ── */}
        {sectionHeader("Ticket Tiers")}
        <div className="space-y-3">
          {tiers.map((tier, index) => {
            const expanded = expandedTiers.has(tier.id);
            return (
              <div
                key={tier.id}
                className="rounded-2xl border border-white/[0.07] bg-[#111] overflow-hidden"
              >
                {/* Tier header row */}
                <div className="flex items-center gap-2 p-3">
                  <input
                    aria-label="Product name"
                    className="co-input flex-1 min-w-0 text-[14px] font-semibold"
                    value={tier.name}
                    onChange={(e) =>
                      setTiers(tiers.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)))
                    }
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[12px] text-white/40 pl-1">$</span>
                    <input
                      aria-label="Price"
                      className="co-input w-20 text-[13px] text-right"
                      type="number"
                      min="0"
                      step="0.01"
                      value={tier.price}
                      onChange={(e) =>
                        setTiers(tiers.map((item, i) => (i === index ? { ...item, price: Number(e.target.value) } : item)))
                      }
                    />
                  </div>
                  <input
                    aria-label="Capacity"
                    className="co-input w-20 text-[13px] text-right"
                    type="number"
                    min={tier.sold}
                    value={tier.quantity}
                    placeholder="Cap"
                    onChange={(e) => {
                      const quantity = Number(e.target.value);
                      setTiers(
                        tiers.map((item, i) =>
                          i === index ||
                          (tier.inventoryPoolId && item.inventoryPoolId === tier.inventoryPoolId)
                            ? { ...item, quantity }
                            : item,
                        ),
                      );
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => toggleTier(tier.id)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl bg-white/[0.05] text-white/40 hover:text-white/70 transition-colors shrink-0"
                  >
                    {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  <button
                    aria-label="Remove product"
                    type="button"
                    onClick={() => setTiers(tiers.filter((_, i) => i !== index))}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-red-400/60 hover:text-red-400 transition-colors shrink-0"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {/* Sold indicator */}
                <div className="px-3 pb-2 flex items-center gap-3 text-[11px] text-white/35">
                  <span>{tier.sold} sold</span>
                  {tier.quantity > 0 && (
                    <>
                      <span>·</span>
                      <span>{Math.max(0, tier.quantity - tier.sold)} remaining</span>
                    </>
                  )}
                </div>

                {/* Expanded details */}
                {expanded && (
                  <div className="border-t border-white/[0.07] p-3 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <p className="text-[11px] text-white/40 mb-1">Type</p>
                        <select
                          className="co-input text-[13px]"
                          value={tier.kind || "admission"}
                          onChange={(e) =>
                            setTiers(tiers.map((item, i) => (i === index ? { ...item, kind: e.target.value as TicketTier["kind"] } : item)))
                          }
                        >
                          {["admission", "rsvp", "table", "deposit", "comp", "walk_up", "addon", "bundle"].map((kind) => (
                            <option key={kind} value={kind}>
                              {kind.replace("_", " ")}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <p className="text-[11px] text-white/40 mb-1">Visibility</p>
                        <select
                          className="co-input text-[13px]"
                          value={tier.visibility || "public"}
                          onChange={(e) =>
                            setTiers(tiers.map((item, i) => (i === index ? { ...item, visibility: e.target.value as TicketTier["visibility"] } : item)))
                          }
                        >
                          <option value="public">Public</option>
                          <option value="code">Access code</option>
                          <option value="staff">Staff only</option>
                          <option value="hidden">Hidden</option>
                        </select>
                      </div>
                      <div>
                        <p className="text-[11px] text-white/40 mb-1">Zone</p>
                        <input
                          className="co-input text-[13px]"
                          placeholder="GA, Floor, VIP…"
                          value={tier.zone || ""}
                          onChange={(e) =>
                            setTiers(tiers.map((item, i) => (i === index ? { ...item, zone: e.target.value } : item)))
                          }
                        />
                      </div>
                      <div>
                        <p className="text-[11px] text-white/40 mb-1">Per-buyer limit</p>
                        <input
                          className="co-input text-[13px]"
                          type="number"
                          min="1"
                          max="100"
                          value={tier.purchaseLimit ?? 8}
                          onChange={(e) =>
                            setTiers(tiers.map((item, i) => (i === index ? { ...item, purchaseLimit: Number(e.target.value) } : item)))
                          }
                        />
                      </div>
                      <div>
                        <p className="text-[11px] text-white/40 mb-1">Admissions / item</p>
                        <input
                          className="co-input text-[13px]"
                          type="number"
                          min="0"
                          max="100"
                          value={tier.admissionCount ?? 1}
                          onChange={(e) =>
                            setTiers(tiers.map((item, i) => (i === index ? { ...item, admissionCount: Number(e.target.value) } : item)))
                          }
                        />
                      </div>
                      <div>
                        <p className="text-[11px] text-white/40 mb-1">Inventory pool</p>
                        <select
                          className="co-input text-[13px]"
                          value={tier.inventoryPoolId || ""}
                          onChange={(e) => {
                            const poolId = e.target.value || undefined;
                            const shared = tiers.find((item) => item.inventoryPoolId === poolId);
                            setTiers(
                              tiers.map((item, i) =>
                                i === index
                                  ? { ...item, inventoryPoolId: poolId, quantity: shared?.quantity ?? item.quantity }
                                  : item,
                              ),
                            );
                          }}
                        >
                          <option value="">Own pool</option>
                          {tiers
                            .filter((other) => other.inventoryPoolId && other.id !== tier.id)
                            .map((other) => (
                              <option key={other.id} value={other.inventoryPoolId}>
                                Share: {other.name}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    {/* Release window */}
                    <div>
                      <p className="text-[11px] font-semibold text-white/40 mb-2">Release window</p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <p className="text-[11px] text-white/30 mb-1">Starts</p>
                          <input
                            className="co-input text-[12px]"
                            type="datetime-local"
                            value={tier.releaseStartAt?.slice(0, 16) || ""}
                            onChange={(e) =>
                              setTiers(tiers.map((item, i) => (i === index ? { ...item, releaseStartAt: e.target.value ? new Date(e.target.value).toISOString() : undefined } : item)))
                            }
                          />
                        </div>
                        <div>
                          <p className="text-[11px] text-white/30 mb-1">Ends</p>
                          <input
                            className="co-input text-[12px]"
                            type="datetime-local"
                            value={tier.releaseEndAt?.slice(0, 16) || ""}
                            onChange={(e) =>
                              setTiers(tiers.map((item, i) => (i === index ? { ...item, releaseEndAt: e.target.value ? new Date(e.target.value).toISOString() : undefined } : item)))
                            }
                          />
                        </div>
                        <div>
                          <p className="text-[11px] text-white/30 mb-1">Release name</p>
                          <input
                            className="co-input text-[12px]"
                            value={tier.releaseName || tier.name}
                            onChange={(e) =>
                              setTiers(tiers.map((item, i) => (i === index ? { ...item, releaseName: e.target.value } : item)))
                            }
                          />
                        </div>
                        <div>
                          <p className="text-[11px] text-white/30 mb-1">Release cap</p>
                          <input
                            className="co-input text-[12px]"
                            type="number"
                            min="0"
                            placeholder="No limit"
                            value={tier.releaseLimit ?? ""}
                            onChange={(e) =>
                              setTiers(tiers.map((item, i) => (i === index ? { ...item, releaseLimit: e.target.value === "" ? undefined : Number(e.target.value) } : item)))
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tier.accessibility || false}
                        onChange={(e) =>
                          setTiers(tiers.map((item, i) => (i === index ? { ...item, accessibility: e.target.checked } : item)))
                        }
                        className="rounded"
                      />
                      <span className="text-[13px] text-white/60">Accessible inventory</span>
                    </label>

                    {/* Entitlements */}
                    <div className="rounded-xl bg-white/[0.03] p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[12px] font-bold text-white/50">Included Perks</p>
                        <button
                          type="button"
                          onClick={() =>
                            setTiers(
                              tiers.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      entitlements: [
                                        ...(item.entitlements || []),
                                        { code: `perk-${(item.entitlements || []).length + 1}`, name: "New perk", kind: "other", quantity: 1 },
                                      ],
                                    }
                                  : item,
                              ),
                            )
                          }
                          className="text-[12px] font-semibold text-[#F5A524]"
                        >
                          + Add perk
                        </button>
                      </div>
                      {(tier.entitlements || []).map((entitlement, entIndex) => (
                        <div key={`${entitlement.code}-${entIndex}`} className="flex items-center gap-2">
                          <input
                            aria-label="Entitlement name"
                            className="co-input flex-1 text-[12px]"
                            value={entitlement.name}
                            onChange={(e) =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? { ...item, entitlements: (item.entitlements || []).map((ent, j) => (j === entIndex ? { ...ent, name: e.target.value } : ent)) }
                                    : item,
                                ),
                              )
                            }
                          />
                          <select
                            aria-label="Entitlement type"
                            className="co-input w-28 text-[12px]"
                            value={entitlement.kind}
                            onChange={(e) =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? { ...item, entitlements: (item.entitlements || []).map((ent, j) => (j === entIndex ? { ...ent, kind: e.target.value as typeof ent.kind } : ent)) }
                                    : item,
                                ),
                              )
                            }
                          >
                            {["early_entry", "skip_line", "meet_greet", "vip_area", "open_bar", "merchandise", "chair", "parking", "accessibility", "other"].map((kind) => (
                              <option key={kind} value={kind}>{kind.replace("_", " ")}</option>
                            ))}
                          </select>
                          <input
                            aria-label="Quantity"
                            className="co-input w-16 text-[12px] text-center"
                            type="number"
                            min="1"
                            value={entitlement.quantity}
                            onChange={(e) =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? { ...item, entitlements: (item.entitlements || []).map((ent, j) => (j === entIndex ? { ...ent, quantity: Number(e.target.value) } : ent)) }
                                    : item,
                                ),
                              )
                            }
                          />
                          <button
                            aria-label="Remove entitlement"
                            type="button"
                            onClick={() =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? { ...item, entitlements: (item.entitlements || []).filter((_, j) => j !== entIndex) }
                                    : item,
                                ),
                              )
                            }
                            className="text-red-400/60 hover:text-red-400 shrink-0"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Reserved units (table / deposit) */}
                    {(tier.kind === "table" || tier.kind === "deposit") && (
                      <div className="rounded-xl bg-white/[0.03] p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-[12px] font-bold text-white/50">Reserved Units</p>
                          <button
                            type="button"
                            onClick={() =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        reservedUnits: [
                                          ...(item.reservedUnits || []),
                                          { label: `Table ${(item.reservedUnits || []).length + 1}`, partySize: item.admissionCount || 1, status: "available" },
                                        ],
                                      }
                                    : item,
                                ),
                              )
                            }
                            className="text-[12px] font-semibold text-[#F5A524]"
                          >
                            + Add unit
                          </button>
                        </div>
                        {(tier.reservedUnits || []).map((unit, unitIndex) => (
                          <div key={`${unit.label}-${unitIndex}`} className="flex items-center gap-2">
                            <input
                              aria-label="Unit label"
                              disabled={unit.status === "held" || unit.status === "sold"}
                              className="co-input flex-1 text-[12px] disabled:opacity-50"
                              value={unit.label}
                              onChange={(e) =>
                                setTiers(
                                  tiers.map((item, i) =>
                                    i === index
                                      ? { ...item, reservedUnits: (item.reservedUnits || []).map((entry, j) => (j === unitIndex ? { ...entry, label: e.target.value } : entry)) }
                                      : item,
                                  ),
                                )
                              }
                            />
                            <input
                              aria-label="Party size"
                              disabled={unit.status === "held" || unit.status === "sold"}
                              className="co-input w-20 text-[12px] disabled:opacity-50"
                              type="number"
                              min="1"
                              max="100"
                              value={unit.partySize}
                              onChange={(e) =>
                                setTiers(
                                  tiers.map((item, i) =>
                                    i === index
                                      ? { ...item, reservedUnits: (item.reservedUnits || []).map((entry, j) => (j === unitIndex ? { ...entry, partySize: Number(e.target.value) } : entry)) }
                                      : item,
                                  ),
                                )
                              }
                            />
                            {unit.status === "held" || unit.status === "sold" ? (
                              <span className="text-[11px] text-white/40 w-12 text-center shrink-0">{unit.status}</span>
                            ) : (
                              <button
                                aria-label="Remove unit"
                                type="button"
                                onClick={() =>
                                  setTiers(
                                    tiers.map((item, i) =>
                                      i === index
                                        ? { ...item, reservedUnits: (item.reservedUnits || []).filter((_, j) => j !== unitIndex) }
                                        : item,
                                    ),
                                  )
                                }
                                className="text-red-400/60 hover:text-red-400 shrink-0"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() =>
              setTiers([
                ...tiers,
                {
                  id: `new-${crypto.randomUUID()}`,
                  name: "New Tier",
                  price: 0,
                  quantity: 0,
                  sold: 0,
                  purchaseLimit: 8,
                  admissionCount: 1,
                  kind: "admission",
                  visibility: "public",
                  releaseSequence: tiers.length + 1,
                  releaseName: "New Tier",
                  entitlements: [],
                },
              ])
            }
            className="w-full flex items-center justify-center gap-2 min-h-[48px] rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-white/40 hover:border-[#F5A524]/40 hover:text-[#F5A524] transition-colors"
          >
            <Plus size={15} />
            Add Tier
          </button>
        </div>

        {/* ── Promo & Access Codes ── */}
        {sectionHeader("Promo & Access Codes")}
        <div className="space-y-3">
          {promoCodes.map((code, index) => (
            <div key={code.id} className="rounded-2xl border border-white/[0.07] bg-[#111] p-3 space-y-3">
              <div className="flex items-center gap-2">
                <input
                  aria-label="Code"
                  className="co-input flex-1 font-mono text-[14px] font-bold uppercase tracking-wider"
                  value={code.code}
                  onChange={(e) =>
                    setPromoCodes(
                      promoCodes.map((item, i) =>
                        i === index
                          ? { ...item, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") }
                          : item,
                      ),
                    )
                  }
                />
                <label className="flex items-center gap-2 shrink-0 cursor-pointer">
                  <div
                    className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer ${code.active !== false ? "bg-[#F5A524]" : "bg-white/[0.12]"}`}
                    onClick={() =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, active: !(code.active !== false) } : item)))
                    }
                  >
                    <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${code.active !== false ? "translate-x-4" : "translate-x-0.5"}`} />
                  </div>
                </label>
                <button
                  aria-label="Remove code"
                  type="button"
                  onClick={() => setPromoCodes(promoCodes.filter((_, i) => i !== index))}
                  className="text-red-400/60 hover:text-red-400 min-w-[36px] min-h-[36px] flex items-center justify-center shrink-0"
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <p className="text-[11px] text-white/40 mb-1">Type</p>
                  <select
                    aria-label="Code type"
                    className="co-input text-[12px]"
                    value={code.codeKind || "discount"}
                    onChange={(e) =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, codeKind: e.target.value as PromoCode["codeKind"] } : item)))
                    }
                  >
                    <option value="discount">Discount</option>
                    <option value="access">Access</option>
                  </select>
                </div>
                <div>
                  <p className="text-[11px] text-white/40 mb-1">Discount</p>
                  <select
                    aria-label="Discount type"
                    disabled={code.codeKind === "access"}
                    className="co-input text-[12px] disabled:opacity-40"
                    value={code.discountType}
                    onChange={(e) =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, discountType: e.target.value as PromoCode["discountType"] } : item)))
                    }
                  >
                    <option value="percent">Percent %</option>
                    <option value="fixed">Fixed $</option>
                  </select>
                </div>
                <div>
                  <p className="text-[11px] text-white/40 mb-1">Value</p>
                  <input
                    aria-label="Discount value"
                    disabled={code.codeKind === "access"}
                    className="co-input text-[12px] disabled:opacity-40"
                    type="number"
                    min="0"
                    max={code.discountType === "percent" ? 100 : undefined}
                    value={code.value}
                    onChange={(e) =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, value: Number(e.target.value) } : item)))
                    }
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="text-[11px] text-white/40 mb-1">Valid from</p>
                  <input
                    className="co-input text-[12px]"
                    type="datetime-local"
                    value={code.validFrom?.slice(0, 16) || ""}
                    onChange={(e) =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, validFrom: e.target.value ? new Date(e.target.value).toISOString() : undefined } : item)))
                    }
                  />
                </div>
                <div>
                  <p className="text-[11px] text-white/40 mb-1">Valid until</p>
                  <input
                    className="co-input text-[12px]"
                    type="datetime-local"
                    value={code.validUntil?.slice(0, 16) || ""}
                    onChange={(e) =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, validUntil: e.target.value ? new Date(e.target.value).toISOString() : undefined } : item)))
                    }
                  />
                </div>
                <div>
                  <p className="text-[11px] text-white/40 mb-1">Max uses</p>
                  <input
                    className="co-input text-[12px]"
                    type="number"
                    min="1"
                    placeholder="Unlimited"
                    value={code.maxUsage ?? ""}
                    onChange={(e) =>
                      setPromoCodes(promoCodes.map((item, i) => (i === index ? { ...item, maxUsage: e.target.value === "" ? undefined : Number(e.target.value) } : item)))
                    }
                  />
                </div>
              </div>
            </div>
          ))}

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
            className="w-full flex items-center justify-center gap-2 min-h-[48px] rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-white/40 hover:border-[#F5A524]/40 hover:text-[#F5A524] transition-colors"
          >
            <Plus size={15} />
            Add Code
          </button>
        </div>

        {/* ── Buyer Policies ── */}
        {sectionHeader("Buyer Policies")}
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <p className="text-[12px] text-white/40 w-full">Use a preset to auto-fill all fields:</p>
            {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setPolicy(PRESETS[name])}
                className="min-h-[36px] px-4 rounded-full border border-white/[0.1] text-[12px] font-semibold text-white/60 hover:border-[#F5A524]/40 hover:text-white transition-colors"
              >
                {name} preset
              </button>
            ))}
          </div>
          <div className="space-y-3">
            {fields.map((field) => (
              <div key={field}>
                <p className="text-[12px] font-semibold text-white/50 mb-1.5 capitalize">
                  {field.replace(/([A-Z])/g, " $1")}
                </p>
                <textarea
                  className="co-input min-h-[72px] resize-none text-[13px]"
                  value={policy[field]}
                  onChange={(e) => setPolicy({ ...policy, [field]: e.target.value })}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </MobileScreen>
  );
}
