// @ts-nocheck -- ported prototype code; strict types pending
import { useMemo, useState } from "react";
import { ArrowLeft, ExternalLink, Plus, Trash2 } from "lucide-react";
import type { Event, EventPolicy, PromoCode, TicketTier } from "../types";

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
  canonicalEventUrl,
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

  return (
    <main className="h-full overflow-y-auto bg-[#080808] p-4 md:p-8 lg:p-10">
      <div className="co-ambient-grid pointer-events-none fixed inset-0 opacity-60" />
      <div className="relative mx-auto max-w-6xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={onBack}
            className="flex items-center gap-2 text-sm text-[#A7ACB8] hover:text-white"
          >
            <ArrowLeft size={16} />
            Back to events
          </button>
          {canonicalEventUrl && (
            <a
              href={canonicalEventUrl}
              className="flex min-h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-sm font-semibold text-[#A7ACB8] hover:border-white/20 hover:text-white"
            >
              Open in Covert OS <ExternalLink size={15} />
            </a>
          )}
        </div>
        <header className="border-b border-white/10 pb-8 md:pb-10">
          <p className="co-kicker">Ticket setup studio</p>
          <h1 className="co-page-title mt-3 max-w-4xl">{event.name}</h1>
          <p className="mt-2 text-sm text-[#8C92A0]">
            {event.date} · {event.time} · {event.venue}, {event.city}
          </p>
          <p className="mt-1 text-xs text-[#676C7A]">
            Canonical details are read-only here. Change them in Covert OS.
          </p>
        </header>
        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        <section className="grid gap-5 rounded-[1.75rem] border border-white/10 bg-[#111]/90 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.24)] md:grid-cols-2 md:p-7">
          <label className="text-xs font-semibold text-[#A7ACB8]">
            Public slug
            <input
              className="co-input mt-1.5"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
            />
          </label>
          <label className="text-xs font-semibold text-[#A7ACB8]">
            Artwork URL
            <input
              className="co-input mt-1.5"
              value={image}
              onChange={(e) => setImage(e.target.value)}
            />
          </label>
          <label className="text-xs font-semibold text-[#A7ACB8]">
            Event sales open
            <input
              className="co-input mt-1.5"
              type="datetime-local"
              value={salesStartAt.slice(0, 16)}
              onChange={(e) =>
                setSalesStartAt(e.target.value ? new Date(e.target.value).toISOString() : "")
              }
            />
          </label>
          <label className="text-xs font-semibold text-[#A7ACB8]">
            Event sales close
            <input
              className="co-input mt-1.5"
              type="datetime-local"
              value={salesEndAt.slice(0, 16)}
              onChange={(e) =>
                setSalesEndAt(e.target.value ? new Date(e.target.value).toISOString() : "")
              }
            />
          </label>
          <label className="text-xs font-semibold text-[#A7ACB8] md:col-span-2">
            Public description
            <textarea
              className="co-input mt-1.5 min-h-24"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </section>

        <section className="rounded-[1.75rem] border border-white/10 bg-[#111]/90 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.24)] md:p-7">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">Products and capacity</h2>
              <p className="text-xs text-[#8C92A0]">
                Reuse an inventory pool to make timed releases consume the same capacity.
              </p>
            </div>
            <button
              onClick={() =>
                setTiers([
                  ...tiers,
                  {
                    id: `new-${crypto.randomUUID()}`,
                    name: "New release",
                    price: 0,
                    quantity: 0,
                    sold: 0,
                    purchaseLimit: 8,
                    admissionCount: 1,
                    kind: "admission",
                    visibility: "public",
                    releaseSequence: tiers.length + 1,
                    releaseName: "New release",
                    entitlements: [],
                  },
                ])
              }
              className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-xs font-bold"
            >
              <Plus size={14} />
              Add
            </button>
          </div>
          <div className="mt-4 space-y-3">
            {tiers.map((tier, index) => (
              <div key={tier.id} className="space-y-3 rounded-xl border border-white/[0.07] p-3">
                <div className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_2fr_auto]">
                  <input
                    aria-label="Product name"
                    className="co-input"
                    value={tier.name}
                    onChange={(e) =>
                      setTiers(
                        tiers.map((item, i) =>
                          i === index ? { ...item, name: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <input
                    aria-label="Price"
                    className="co-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={tier.price}
                    onChange={(e) =>
                      setTiers(
                        tiers.map((item, i) =>
                          i === index ? { ...item, price: Number(e.target.value) } : item,
                        ),
                      )
                    }
                  />
                  <input
                    aria-label="Capacity"
                    className="co-input"
                    type="number"
                    min={tier.sold}
                    value={tier.quantity}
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
                  <select
                    aria-label="Inventory pool"
                    className="co-input"
                    value={tier.inventoryPoolId || ""}
                    onChange={(e) => {
                      const poolId = e.target.value || undefined;
                      const shared = tiers.find((item) => item.inventoryPoolId === poolId);
                      setTiers(
                        tiers.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                inventoryPoolId: poolId,
                                quantity: shared?.quantity ?? item.quantity,
                              }
                            : item,
                        ),
                      );
                    }}
                  >
                    <option value="">Own capacity pool</option>
                    {tiers
                      .filter((other) => other.inventoryPoolId && other.id !== tier.id)
                      .map((other) => (
                        <option key={other.id} value={other.inventoryPoolId}>
                          Share {other.name}
                        </option>
                      ))}
                  </select>
                  <button
                    aria-label="Remove product"
                    onClick={() => setTiers(tiers.filter((_, i) => i !== index))}
                    className="px-2 text-red-300"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
                <div className="grid gap-2 md:grid-cols-5">
                  <label className="text-[11px] text-[#8C92A0]">
                    Release label
                    <input
                      aria-label="Release label"
                      className="co-input mt-1"
                      value={tier.releaseName || tier.name}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index ? { ...item, releaseName: e.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Starts
                    <input
                      aria-label="Release starts"
                      className="co-input mt-1"
                      type="datetime-local"
                      value={tier.releaseStartAt?.slice(0, 16) || ""}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  releaseStartAt: e.target.value
                                    ? new Date(e.target.value).toISOString()
                                    : undefined,
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Ends
                    <input
                      aria-label="Release ends"
                      className="co-input mt-1"
                      type="datetime-local"
                      value={tier.releaseEndAt?.slice(0, 16) || ""}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  releaseEndAt: e.target.value
                                    ? new Date(e.target.value).toISOString()
                                    : undefined,
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Release allocation
                    <input
                      aria-label="Release allocation"
                      className="co-input mt-1"
                      type="number"
                      min="0"
                      placeholder="Pool limit"
                      value={tier.releaseLimit ?? ""}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  releaseLimit:
                                    e.target.value === "" ? undefined : Number(e.target.value),
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Per-buyer limit
                    <input
                      aria-label="Per buyer limit"
                      className="co-input mt-1"
                      type="number"
                      min="1"
                      max="100"
                      value={tier.purchaseLimit ?? 8}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  purchaseLimit: Number(e.target.value),
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
                <div className="grid gap-2 md:grid-cols-6">
                  <label className="text-[11px] text-[#8C92A0]">
                    Product type
                    <select
                      className="co-input mt-1"
                      value={tier.kind || "admission"}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  kind: e.target.value as TicketTier["kind"],
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      {[
                        "admission",
                        "rsvp",
                        "table",
                        "deposit",
                        "comp",
                        "walk_up",
                        "addon",
                        "bundle",
                      ].map((kind) => (
                        <option key={kind} value={kind}>
                          {kind.replace("_", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Visibility
                    <select
                      className="co-input mt-1"
                      value={tier.visibility || "public"}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  visibility: e.target.value as TicketTier["visibility"],
                                }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="public">Public</option>
                      <option value="code">Access code</option>
                      <option value="staff">Staff only</option>
                      <option value="hidden">Hidden</option>
                    </select>
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Zone
                    <input
                      className="co-input mt-1"
                      placeholder="GA, floor, VIP…"
                      value={tier.zone || ""}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index ? { ...item, zone: e.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Admissions per item
                    <input
                      className="co-input mt-1"
                      type="number"
                      min="0"
                      max="100"
                      value={tier.admissionCount ?? 1}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  admissionCount: Number(e.target.value),
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="flex items-center gap-2 pt-5 text-[11px] text-[#A7ACB8]">
                    <input
                      type="checkbox"
                      checked={tier.accessibility || false}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index ? { ...item, accessibility: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Accessible inventory
                  </label>
                  <label className="text-[11px] text-[#8C92A0]">
                    Description
                    <input
                      className="co-input mt-1"
                      value={tier.description || ""}
                      onChange={(e) =>
                        setTiers(
                          tiers.map((item, i) =>
                            i === index ? { ...item, description: e.target.value } : item,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
                <div className="rounded-lg bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#8C92A0]">
                      Included entitlements
                    </p>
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
                                    {
                                      code: `perk-${(item.entitlements || []).length + 1}`,
                                      name: "New perk",
                                      kind: "other",
                                      quantity: 1,
                                    },
                                  ],
                                }
                              : item,
                          ),
                        )
                      }
                      className="text-xs text-[#F5A524]"
                    >
                      + Add perk
                    </button>
                  </div>
                  <div className="mt-2 space-y-2">
                    {(tier.entitlements || []).map((entitlement, entIndex) => (
                      <div
                        key={`${entitlement.code}-${entIndex}`}
                        className="grid gap-2 md:grid-cols-[1fr_2fr_1fr_80px_auto]"
                      >
                        <input
                          aria-label="Entitlement code"
                          className="co-input"
                          value={entitlement.code}
                          onChange={(e) =>
                            setTiers(
                              tiers.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      entitlements: (item.entitlements || []).map((ent, j) =>
                                        j === entIndex
                                          ? {
                                              ...ent,
                                              code: slugify(e.target.value),
                                            }
                                          : ent,
                                      ),
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                        <input
                          aria-label="Entitlement name"
                          className="co-input"
                          value={entitlement.name}
                          onChange={(e) =>
                            setTiers(
                              tiers.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      entitlements: (item.entitlements || []).map((ent, j) =>
                                        j === entIndex ? { ...ent, name: e.target.value } : ent,
                                      ),
                                    }
                                  : item,
                              ),
                            )
                          }
                        />
                        <select
                          aria-label="Entitlement type"
                          className="co-input"
                          value={entitlement.kind}
                          onChange={(e) =>
                            setTiers(
                              tiers.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      entitlements: (item.entitlements || []).map((ent, j) =>
                                        j === entIndex
                                          ? {
                                              ...ent,
                                              kind: e.target.value as typeof ent.kind,
                                            }
                                          : ent,
                                      ),
                                    }
                                  : item,
                              ),
                            )
                          }
                        >
                          {[
                            "early_entry",
                            "skip_line",
                            "meet_greet",
                            "vip_area",
                            "open_bar",
                            "merchandise",
                            "chair",
                            "parking",
                            "accessibility",
                            "other",
                          ].map((kind) => (
                            <option key={kind} value={kind}>
                              {kind.replace("_", " ")}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label="Entitlement quantity"
                          className="co-input"
                          type="number"
                          min="1"
                          value={entitlement.quantity}
                          onChange={(e) =>
                            setTiers(
                              tiers.map((item, i) =>
                                i === index
                                  ? {
                                      ...item,
                                      entitlements: (item.entitlements || []).map((ent, j) =>
                                        j === entIndex
                                          ? {
                                              ...ent,
                                              quantity: Number(e.target.value),
                                            }
                                          : ent,
                                      ),
                                    }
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
                                  ? {
                                      ...item,
                                      entitlements: (item.entitlements || []).filter(
                                        (_, j) => j !== entIndex,
                                      ),
                                    }
                                  : item,
                              ),
                            )
                          }
                          className="px-2 text-red-300"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
                {(tier.kind === "table" || tier.kind === "deposit") && (
                  <div className="rounded-lg bg-white/[0.03] p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-[#8C92A0]">
                          Reserved tables / party units
                        </p>
                        <p className="text-[10px] text-[#676C7A]">
                          Each checkout atomically holds one named unit per quantity.
                        </p>
                      </div>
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
                                      {
                                        label: `Table ${(item.reservedUnits || []).length + 1}`,
                                        partySize: item.admissionCount || 1,
                                        status: "available",
                                      },
                                    ],
                                  }
                                : item,
                            ),
                          )
                        }
                        className="text-xs text-[#F5A524]"
                      >
                        + Add unit
                      </button>
                    </div>
                    <div className="mt-2 space-y-2">
                      {(tier.reservedUnits || []).map((unit, unitIndex) => (
                        <div
                          key={`${unit.label}-${unitIndex}`}
                          className="grid grid-cols-[2fr_1fr_auto] gap-2"
                        >
                          <input
                            aria-label="Reserved unit label"
                            disabled={unit.status === "held" || unit.status === "sold"}
                            className="co-input disabled:opacity-50"
                            value={unit.label}
                            onChange={(e) =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        reservedUnits: (item.reservedUnits || []).map((entry, j) =>
                                          j === unitIndex
                                            ? {
                                                ...entry,
                                                label: e.target.value,
                                              }
                                            : entry,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                          <input
                            aria-label="Party size"
                            disabled={unit.status === "held" || unit.status === "sold"}
                            className="co-input disabled:opacity-50"
                            type="number"
                            min="1"
                            max="100"
                            value={unit.partySize}
                            onChange={(e) =>
                              setTiers(
                                tiers.map((item, i) =>
                                  i === index
                                    ? {
                                        ...item,
                                        reservedUnits: (item.reservedUnits || []).map((entry, j) =>
                                          j === unitIndex
                                            ? {
                                                ...entry,
                                                partySize: Number(e.target.value),
                                              }
                                            : entry,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                          />
                          {unit.status === "held" || unit.status === "sold" ? (
                            <span className="self-center text-xs text-[#8C92A0]">
                              {unit.status}
                            </span>
                          ) : (
                            <button
                              aria-label="Remove reserved unit"
                              type="button"
                              onClick={() =>
                                setTiers(
                                  tiers.map((item, i) =>
                                    i === index
                                      ? {
                                          ...item,
                                          reservedUnits: (item.reservedUnits || []).filter(
                                            (_, j) => j !== unitIndex,
                                          ),
                                        }
                                      : item,
                                  ),
                                )
                              }
                              className="px-2 text-red-300"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#111319] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">Access and promo codes</h2>
              <p className="text-xs text-[#8C92A0]">
                Access codes unlock code-only releases. Promo codes apply a fixed or percentage
                discount.
              </p>
            </div>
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
              className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-xs font-bold"
            >
              <Plus size={14} />
              Add code
            </button>
          </div>
          <div className="mt-4 space-y-2">
            {promoCodes.map((code, index) => (
              <div
                key={code.id}
                className="grid gap-2 rounded-xl border border-white/[0.07] p-3 md:grid-cols-4"
              >
                <input
                  aria-label="Code"
                  className="co-input uppercase"
                  value={code.code}
                  onChange={(e) =>
                    setPromoCodes(
                      promoCodes.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""),
                            }
                          : item,
                      ),
                    )
                  }
                />
                <select
                  aria-label="Code type"
                  className="co-input"
                  value={code.codeKind || "discount"}
                  onChange={(e) =>
                    setPromoCodes(
                      promoCodes.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              codeKind: e.target.value as PromoCode["codeKind"],
                            }
                          : item,
                      ),
                    )
                  }
                >
                  <option value="discount">Discount</option>
                  <option value="access">Access</option>
                </select>
                <select
                  aria-label="Discount type"
                  disabled={code.codeKind === "access"}
                  className="co-input disabled:opacity-40"
                  value={code.discountType}
                  onChange={(e) =>
                    setPromoCodes(
                      promoCodes.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              discountType: e.target.value as PromoCode["discountType"],
                            }
                          : item,
                      ),
                    )
                  }
                >
                  <option value="percent">Percent</option>
                  <option value="fixed">Fixed $</option>
                </select>
                <input
                  aria-label="Discount value"
                  disabled={code.codeKind === "access"}
                  className="co-input disabled:opacity-40"
                  type="number"
                  min="0"
                  max={code.discountType === "percent" ? 100 : undefined}
                  value={code.value}
                  onChange={(e) =>
                    setPromoCodes(
                      promoCodes.map((item, i) =>
                        i === index ? { ...item, value: Number(e.target.value) } : item,
                      ),
                    )
                  }
                />
                <input
                  aria-label="Maximum uses"
                  className="co-input"
                  type="number"
                  min="1"
                  placeholder="Unlimited"
                  value={code.maxUsage ?? ""}
                  onChange={(e) =>
                    setPromoCodes(
                      promoCodes.map((item, i) =>
                        i === index
                          ? {
                              ...item,
                              maxUsage: e.target.value === "" ? undefined : Number(e.target.value),
                            }
                          : item,
                      ),
                    )
                  }
                />
                <label className="text-[10px] font-semibold uppercase tracking-wide text-[#8C92A0]">
                  Valid from
                  <input
                    aria-label="Code valid from"
                    className="co-input mt-1"
                    type="datetime-local"
                    value={code.validFrom?.slice(0, 16) || ""}
                    onChange={(e) =>
                      setPromoCodes(
                        promoCodes.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                validFrom: e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : undefined,
                              }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                <label className="text-[10px] font-semibold uppercase tracking-wide text-[#8C92A0]">
                  Valid until
                  <input
                    aria-label="Code valid until"
                    className="co-input mt-1"
                    type="datetime-local"
                    value={code.validUntil?.slice(0, 16) || ""}
                    onChange={(e) =>
                      setPromoCodes(
                        promoCodes.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                validUntil: e.target.value
                                  ? new Date(e.target.value).toISOString()
                                  : undefined,
                              }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                <div className="flex items-end justify-between gap-3">
                  <label className="flex min-h-11 items-center gap-2 text-xs font-semibold text-[#A7ACB8]">
                    <input
                      aria-label="Code active"
                      type="checkbox"
                      checked={code.active !== false}
                      onChange={(e) =>
                        setPromoCodes(
                          promoCodes.map((item, i) =>
                            i === index ? { ...item, active: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Active
                  </label>
                  <button
                    aria-label="Remove code"
                    type="button"
                    onClick={() => setPromoCodes(promoCodes.filter((_, i) => i !== index))}
                    className="min-h-11 px-3 text-red-300"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#111319] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold">Buyer policies</h2>
              <p className="text-xs text-[#8C92A0]">
                Every field is required. Published versions are snapshotted onto orders.
              </p>
            </div>
            <div className="flex gap-2">
              {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((name) => (
                <button
                  key={name}
                  onClick={() => setPolicy(PRESETS[name])}
                  className="rounded-lg border border-white/10 px-3 py-2 text-xs"
                >
                  Use {name} preset
                </button>
              ))}
            </div>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {fields.map((field) => (
              <label key={field} className="text-xs font-semibold capitalize text-[#A7ACB8]">
                {field.replace(/([A-Z])/g, " $1")}
                <textarea
                  className="co-input mt-1.5 min-h-20"
                  value={policy[field]}
                  onChange={(e) => setPolicy({ ...policy, [field]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </section>
        <div className="flex flex-wrap justify-end gap-3 pb-8">
          <button
            disabled={saving}
            onClick={() => void save(false)}
            className="min-h-11 rounded-xl border border-white/10 px-5 font-bold disabled:opacity-50"
          >
            Save hidden draft
          </button>
          <button
            disabled={saving}
            onClick={() => void save(true)}
            className="min-h-11 rounded-xl bg-[#F5A524] px-5 font-bold text-[#0B0C10] disabled:opacity-50"
          >
            Review complete · Publish
          </button>
        </div>
      </div>
    </main>
  );
}
