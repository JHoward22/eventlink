import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownToLine, RefreshCcw, ShieldCheck, X } from "lucide-react";
import type { PlatformFeeSettings, PlatformOverview } from "../types";
import { getTicketingService } from "../services";
import { orderSplit, serviceFeeFor, toMinor } from "../fees";
import {
  Button,
  Card,
  MobileHeader,
  MobileScreen,
  RevealStack,
  StickySectionHeader,
} from "./MobileShell";
import { formatDay } from "../dates";

const money = (value: number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);

const RANGES = [
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
  { id: "365d", label: "12 months", days: 365 },
  { id: "all", label: "All time", days: 0 },
] as const;

/**
 * The platform owner's console: the service fee buyers pay, the fee balance in the platform's
 * Stripe account, and each organization's payout status. The server checks platform-admin
 * rights on every call; this page is only hidden from everyone else.
 */
export function PlatformAdminView({
  showToast,
  bottomNav,
  onBack,
}: {
  showToast: (message: string) => void;
  bottomNav?: React.ReactNode;
  onBack?: () => void;
}) {
  const service = useMemo(() => getTicketingService(), []);
  const [range, setRange] = useState<(typeof RANGES)[number]["id"]>("30d");
  const [data, setData] = useState<PlatformOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{
    percent: string;
    fixed: string;
    cap: string;
    mode: PlatformFeeSettings["stripeMode"];
    share: string;
    stripePercent: string;
    stripeFixed: string;
    instantPercent: string;
    instantMin: string;
    passThrough: boolean;
    smsIncluded: string;
    smsOverage: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [example, setExample] = useState(25);

  const load = useCallback(async () => {
    const days = RANGES.find((r) => r.id === range)?.days || 0;
    try {
      const next = await service.getPlatformOverview({
        from: days ? new Date(Date.now() - days * 86400000).toISOString() : undefined,
      });
      setData(next);
      setForm(
        (current) =>
          current ?? {
            percent: String(next.settings.bps / 100),
            fixed: next.settings.fixed.toFixed(2),
            cap: next.settings.cap != null ? next.settings.cap.toFixed(2) : "",
            mode: next.settings.stripeMode,
            share: String(next.settings.shareBps / 100),
            stripePercent: String(next.settings.stripeBps / 100),
            stripeFixed: next.settings.stripeFixed.toFixed(2),
            instantPercent: String(next.settings.instantBps / 100),
            instantMin: next.settings.instantMin.toFixed(2),
            passThrough: next.settings.instantPassThrough,
            smsIncluded: String(next.settings.smsIncluded),
            smsOverage: String(next.settings.smsOverageCents),
          },
      );
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't load the platform console.");
    }
  }, [service, range]);

  useEffect(() => {
    void load();
  }, [load]);

  const draft = form
    ? {
        bps: Math.round(Number(form.percent || 0) * 100),
        fixed: Number(form.fixed || 0),
        cap: form.cap.trim() === "" ? undefined : Number(form.cap),
        shareBps: Math.round(Number(form.share || 0) * 100),
        stripeBps: Math.round(Number(form.stripePercent || 0) * 100),
        stripeFixed: Number(form.stripeFixed || 0),
        instantBps: Math.round(Number(form.instantPercent || 0) * 100),
        instantMin: Number(form.instantMin || 0),
        instantPassThrough: form.passThrough,
        smsIncluded: Math.round(Number(form.smsIncluded || 0)),
        smsOverageCents: Number(form.smsOverage || 0),
      }
    : null;
  const draftValid =
    draft &&
    Number.isFinite(draft.bps) &&
    draft.bps >= 0 &&
    draft.bps <= 3000 &&
    draft.fixed >= 0 &&
    draft.fixed <= 100 &&
    (draft.cap == null || draft.cap >= 0) &&
    draft.shareBps >= 0 &&
    draft.shareBps <= 10000 &&
    draft.stripeBps >= 0 &&
    draft.stripeBps <= 2000 &&
    draft.stripeFixed >= 0 &&
    draft.stripeFixed <= 10 &&
    draft.instantBps >= 0 &&
    draft.instantBps <= 1000 &&
    draft.instantMin >= 0 &&
    draft.instantMin <= 100 &&
    draft.smsIncluded >= 0 &&
    draft.smsIncluded <= 10000000 &&
    draft.smsOverageCents >= 0 &&
    draft.smsOverageCents <= 1000;
  // The real split (direct charges): the buyer pays ticket + fee on the promoter's account, Stripe
  // takes its fee there, and EventLink's share of what's left of the fee arrives as its fee.
  const fee = draft && draftValid ? serviceFeeFor(draft, example, 1) : 0;
  const split =
    draft && draftValid
      ? orderSplit(
          {
            shareBps: draft.shareBps,
            stripeBps: draft.stripeBps,
            stripeFixedMinor: toMinor(draft.stripeFixed),
          },
          { netMinor: toMinor(example), serviceFeeMinor: toMinor(fee) },
        )
      : { chargeTotal: 0, eventLinkFee: 0, stripeEstimate: 0, promoterNet: 0 };
  const changed =
    data && draft
      ? draft.bps !== data.settings.bps ||
        Math.round(draft.fixed * 100) !== Math.round(data.settings.fixed * 100) ||
        (draft.cap ?? null) !== (data.settings.cap ?? null) ||
        form?.mode !== data.settings.stripeMode ||
        draft.shareBps !== data.settings.shareBps ||
        draft.stripeBps !== data.settings.stripeBps ||
        toMinor(draft.stripeFixed) !== toMinor(data.settings.stripeFixed) ||
        draft.instantBps !== data.settings.instantBps ||
        toMinor(draft.instantMin) !== toMinor(data.settings.instantMin) ||
        draft.instantPassThrough !== data.settings.instantPassThrough ||
        draft.smsIncluded !== data.settings.smsIncluded ||
        Math.round(draft.smsOverageCents * 100) !== Math.round(data.settings.smsOverageCents * 100)
      : false;

  const save = async () => {
    if (!data || !draft || !draftValid || !form) return;
    if (form.mode === "live" && data.settings.stripeMode !== "live") {
      if (!window.confirm("Switch to live mode? Buyers will be charged real money.")) return;
    }
    setSaving(true);
    try {
      const next = await service.updatePlatformFees({
        bps: draft.bps,
        fixed: draft.fixed,
        ...(draft.cap != null ? { cap: draft.cap } : {}),
        currency: data.settings.currency,
        stripeMode: form.mode,
        shareBps: draft.shareBps,
        stripeBps: draft.stripeBps,
        stripeFixed: draft.stripeFixed,
        instantBps: draft.instantBps,
        instantMin: draft.instantMin,
        instantPassThrough: draft.instantPassThrough,
        smsIncluded: draft.smsIncluded,
        smsOverageCents: draft.smsOverageCents,
        version: data.settings.version,
      });
      setData(next);
      showToast("Fee settings saved. New checkouts use them right away.");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "Couldn't save the fee settings.");
    } finally {
      setSaving(false);
    }
  };

  const currency = data?.balance.currency || "USD";

  return (
    <MobileScreen
      header={
        <MobileHeader
          title="Platform console"
          subtitle="Service fees and your fee balance"
          onBack={onBack}
          rightAction={
            <button
              type="button"
              aria-label="Refresh"
              onClick={() => void load()}
              className="grid size-10 place-items-center rounded-full text-white/60 hover:text-white"
            >
              <RefreshCcw size={17} />
            </button>
          }
        />
      }
      bottomBar={bottomNav}
    >
      <RevealStack className="max-w-[760px] space-y-5">
        <div className="flex items-center gap-2 text-[12px] text-[#8C92A0]">
          <ShieldCheck size={14} className="text-[#F5A524]" /> Only the platform owner can see this
          page.
        </div>
        {error && (
          <div
            className="flex items-start gap-2 rounded-2xl border border-red-400/20 bg-red-500/10 p-4 text-[13px] text-red-200"
            role="alert"
          >
            <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}

        {data && (
          <RevealStack className="space-y-5">
            <Card className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[12px] text-[#8C92A0]">Your fee balance</p>
                  <p className="mt-1 text-[26px] font-bold tabular-nums text-[#F0F1F5]">
                    {money(data.balance.available, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-[#8C92A0]">On the way</p>
                  <p className="mt-1 text-[26px] font-bold tabular-nums text-[#8C92A0]">
                    {money(data.balance.pending, currency)}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-[#676C7A]">
                This is your platform Stripe balance: service fees collected, minus Stripe's
                processing fees.
              </p>
              <Button
                variant="gold"
                className="co-action-gold w-full"
                disabled={!data.configured || data.balance.available <= 0}
                onClick={() => setWithdrawOpen(true)}
              >
                <ArrowDownToLine size={16} /> Withdraw fees
              </Button>
              {!data.configured && (
                <p className="text-[11px] text-amber-200">
                  Add the Stripe secret key to Supabase to see and withdraw your balance.
                </p>
              )}
            </Card>

            {form && (
              <Card className="space-y-4">
                <div>
                  <p className="text-[14px] font-bold text-[#F0F1F5]">Service fee</p>
                  <p className="mt-0.5 text-[12px] text-[#8C92A0]">
                    Buyers pay this on top of the ticket price. Free tickets never have a fee.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Percent</span>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      step="0.1"
                      value={form.percent}
                      onChange={(e) => setForm({ ...form, percent: e.target.value })}
                      className="co-input"
                      aria-label="Fee percent"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">+ per ticket</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.fixed}
                      onChange={(e) => setForm({ ...form, fixed: e.target.value })}
                      className="co-input"
                      aria-label="Fixed fee per ticket"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Max per ticket</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.cap}
                      placeholder="None"
                      onChange={(e) => setForm({ ...form, cap: e.target.value })}
                      className="co-input"
                      aria-label="Maximum fee per ticket"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <p className="text-[12px] font-semibold text-[#F0F1F5]">EventLink's share</p>
                  <p className="text-[11px] text-[#676C7A]">
                    Card sales are paid on each promoter's own Stripe account. EventLink keeps this
                    share of the service fee left after Stripe's estimated card fee; the promoter
                    keeps the rest.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Share %</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.share}
                      onChange={(e) => setForm({ ...form, share: e.target.value })}
                      className="co-input"
                      aria-label="EventLink share percent"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Stripe est. %</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.stripePercent}
                      onChange={(e) => setForm({ ...form, stripePercent: e.target.value })}
                      className="co-input"
                      aria-label="Stripe fee estimate percent"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">+ per charge</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.stripeFixed}
                      onChange={(e) => setForm({ ...form, stripeFixed: e.target.value })}
                      className="co-input"
                      aria-label="Stripe fee estimate per charge"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <p className="text-[12px] font-semibold text-[#F0F1F5]">Instant payouts</p>
                  <p className="text-[11px] text-[#676C7A]">
                    Stripe's price for a promoter's instant payout. When passed on, promoters pay
                    exactly this, nothing added.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Stripe %</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.instantPercent}
                      onChange={(e) => setForm({ ...form, instantPercent: e.target.value })}
                      className="co-input"
                      aria-label="Instant payout percent"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">Minimum</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.instantMin}
                      onChange={(e) => setForm({ ...form, instantMin: e.target.value })}
                      className="co-input"
                      aria-label="Instant payout minimum"
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-[12px] text-[#F0F1F5]">
                  <input
                    type="checkbox"
                    checked={form.passThrough}
                    onChange={(e) => setForm({ ...form, passThrough: e.target.checked })}
                    aria-label="Pass Stripe's instant payout cost on to promoters"
                  />
                  Pass Stripe's instant payout cost on to promoters
                </label>

                <div className="space-y-1">
                  <p className="text-[12px] font-semibold text-[#F0F1F5]">Texts</p>
                  <p className="text-[11px] text-[#676C7A]">
                    Blast texts each organization gets per month through EventLink's Twilio. Past
                    that, promoters buy extra texts by card at this price (they don't expire), or
                    texts pause. Receipts, tickets and entry texts are always free.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">
                      Included per month
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      value={form.smsIncluded}
                      onChange={(e) => setForm({ ...form, smsIncluded: e.target.value })}
                      className="co-input"
                      aria-label="Included texts per month"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#8C92A0]">
                      Price per extra text (¢)
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={form.smsOverage}
                      onChange={(e) => setForm({ ...form, smsOverage: e.target.value })}
                      className="co-input"
                      aria-label="Price per extra text in cents"
                    />
                  </label>
                </div>

                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#101218] p-3 text-[12px] tabular-nums">
                  <label className="flex items-center justify-between gap-2 text-[#8C92A0]">
                    <span>Example ticket price</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={example}
                      onChange={(e) => setExample(Math.max(0, Number(e.target.value)))}
                      className="co-input w-24 py-1 text-right"
                      aria-label="Example ticket price"
                    />
                  </label>
                  <Row label="Buyer pays" value={money(split.chargeTotal / 100, currency)} strong />
                  <Row label="Service fee" value={money(fee, currency)} />
                  <Row
                    label="Stripe's fee (est., paid by the promoter)"
                    value={`−${money(split.stripeEstimate / 100, currency)}`}
                  />
                  <Row
                    label="EventLink keeps"
                    value={money(split.eventLinkFee / 100, currency)}
                    strong
                    tone="text-[#34D399]"
                  />
                  <Row label="Promoter receives" value={money(split.promoterNet / 100, currency)} />
                  {split.eventLinkFee === 0 && fee > 0 && (
                    <p className="text-[11px] text-red-300">
                      At this price the fee doesn't cover Stripe's estimated cost, so EventLink
                      keeps nothing.
                    </p>
                  )}
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[#8C92A0]">Payments</span>
                  <select
                    value={form.mode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        mode: e.target.value as PlatformFeeSettings["stripeMode"],
                      })
                    }
                    className="co-input"
                    aria-label="Stripe mode"
                  >
                    <option value="off">Off (free and door sales only)</option>
                    <option value="test">Test mode (Stripe test cards)</option>
                    <option value="live">Live (real charges)</option>
                  </select>
                  <span className="block text-[11px] text-[#676C7A]">
                    Match this to the Stripe key in Supabase secrets.
                  </span>
                </label>

                {!draftValid && (
                  <p className="text-[11px] text-red-300">
                    The fee percent must be 0 to 30, the share 0 to 100, and amounts can't be
                    negative.
                  </p>
                )}
                <Button
                  variant="gold"
                  className="w-full"
                  disabled={!changed || !draftValid || saving}
                  onClick={() => void save()}
                >
                  {saving ? "Saving…" : "Save fee settings"}
                </Button>
              </Card>
            )}

            <section className="space-y-3">
              <StickySectionHeader
                label="Fees earned"
                right={
                  <select
                    aria-label="Period"
                    value={range}
                    onChange={(e) => setRange(e.target.value as typeof range)}
                    className="co-input min-h-9 py-1.5 text-[12px]"
                  >
                    {RANGES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                }
              />
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: "Collected", value: data.fees.fees },
                  // Organizations pay buyers back for refunded fees, so this never reduces yours.
                  { label: "Refunded by orgs", value: data.fees.feesRefunded },
                  { label: "You keep", value: data.fees.netFees, strong: true },
                ].map((m) => (
                  <Card key={m.label} className="!p-3.5">
                    <p className="text-[11px] text-[#8C92A0]">{m.label}</p>
                    <p
                      className={`mt-1 text-[17px] font-bold tabular-nums ${m.strong ? "text-[#34D399]" : "text-[#F0F1F5]"}`}
                    >
                      {money(m.value, currency)}
                    </p>
                  </Card>
                ))}
              </div>
              {data.fees.byEvent.length > 0 && (
                <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                  {[...data.fees.byEvent]
                    .sort((a, b) => b.fees - a.fees)
                    .map((row) => (
                      <div
                        key={row.eventId}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                      >
                        <span className="min-w-0 truncate text-[#F0F1F5]">{row.name}</span>
                        <span className="shrink-0 tabular-nums text-[#8C92A0]">
                          {row.orders} orders ·{" "}
                          <span className="font-semibold text-[#F0F1F5]">
                            {money(row.fees, currency)}
                          </span>
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <StickySectionHeader label="Disputes by promoter" />
              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                {[...data.disputes]
                  .sort(
                    (a, b) =>
                      (b.disputeRate ?? -1) - (a.disputeRate ?? -1) || b.disputes - a.disputes,
                  )
                  .map((row) => {
                    const flagged = row.disputeRate != null && row.disputeRate >= 0.75;
                    return (
                      <div key={row.organizationId} className="space-y-1.5 px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <span className="truncate text-[13px] font-semibold text-[#F0F1F5]">
                            {row.name}
                          </span>
                          <span
                            className={`flex shrink-0 items-center gap-1 text-[12px] font-bold tabular-nums ${flagged ? "text-red-300" : "text-[#8C92A0]"}`}
                          >
                            {flagged && (
                              <AlertTriangle size={13} aria-label="Flagged dispute rate" />
                            )}
                            {row.disputeRate == null ? "No rate" : `${row.disputeRate.toFixed(2)}%`}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8C92A0]">
                          {row.disputes} disputes ({row.open} open, {row.won} won, {row.lost} lost)
                          {" · "}
                          {row.paidOrders} paid orders{" · "}
                          {money(row.disputedAmount, currency)} disputed
                          {row.lastDisputeAt ? ` · last ${formatDay(row.lastDisputeAt)}` : ""}
                        </p>
                      </div>
                    );
                  })}
                {data.disputes.length === 0 && (
                  <p className="px-4 py-3 text-[12px] text-[#8C92A0]">
                    No promoters have paid orders in this period.
                  </p>
                )}
              </div>
              <p className="text-[11px] text-[#676C7A]">
                Rates at or above 0.75% are flagged. The rate is disputes opened in this period
                divided by paid orders confirmed in this period.
              </p>
            </section>

            <section className="space-y-3">
              <StickySectionHeader label="Organizations" />
              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                {data.organizations.map((org) => (
                  <OrgRow
                    key={org.organizationId}
                    org={org}
                    defaultBps={data.settings.bps}
                    defaultSms={data.settings.smsIncluded}
                    onSmsCap={async (segments) => {
                      try {
                        setData(await service.setOrganizationSmsCap(org.organizationId, segments));
                        showToast(
                          segments == null
                            ? "Using the standard monthly texts."
                            : `${org.name} gets ${segments.toLocaleString()} texts a month.`,
                        );
                      } catch (cause) {
                        showToast(
                          cause instanceof Error ? cause.message : "Couldn't change the texts.",
                        );
                      }
                    }}
                    fees={
                      data.fees.byOrganization.find((o) => o.organizationId === org.organizationId)
                        ?.fees || 0
                    }
                    currency={currency}
                    onOverride={async (bps) => {
                      try {
                        setData(await service.setOrganizationFeeOverride(org.organizationId, bps));
                        showToast(
                          bps == null
                            ? "Using the standard fee."
                            : `Fee set to ${bps / 100}% for ${org.name}.`,
                        );
                      } catch (cause) {
                        showToast(
                          cause instanceof Error ? cause.message : "Couldn't change the fee.",
                        );
                      }
                    }}
                  />
                ))}
              </div>
            </section>

            <PostalAddressCard
              value={data.settings.postalAddress || ""}
              onSave={async (address) => {
                await service.setPlatformPostalAddress(address);
                setData({ ...data, settings: { ...data.settings, postalAddress: address } });
                showToast("Saved. Marketing emails carry this address.");
              }}
              onError={(message) => showToast(message)}
            />

            <Card className="space-y-1 text-[12px]">
              <Row
                label="Stripe"
                value={data.configured ? "Key added" : "No key yet"}
                tone={data.configured ? "text-[#34D399]" : "text-amber-200"}
              />
              <Row label="Mode" value={data.settings.stripeMode} />
              <Row
                label="Webhook failures (7 days)"
                value={String(data.webhookFailures)}
                tone={data.webhookFailures ? "text-red-300" : "text-[#34D399]"}
              />
            </Card>

            {data.payouts.length > 0 && (
              <section className="space-y-3">
                <StickySectionHeader label="Your withdrawals" />
                <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.07] bg-[#111]">
                  {data.payouts.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between px-4 py-2.5 text-[13px]"
                    >
                      <span className="tabular-nums text-[#F0F1F5]">
                        {money(p.amount, p.currency)}
                      </span>
                      <span className="text-[11px] text-[#8C92A0]">
                        {formatDay(p.createdAt)} · {p.method} · {p.status.replace("_", " ")}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </RevealStack>
        )}
      </RevealStack>

      {withdrawOpen && data && (
        <PlatformWithdraw
          available={data.balance.available}
          instantAvailable={data.balance.instantAvailable}
          currency={currency}
          onClose={() => setWithdrawOpen(false)}
          onWithdraw={async (amount, method) => {
            setData(await service.requestPlatformPayout({ amount, method }));
            showToast(`${money(amount, currency)} is on its way to your bank.`);
          }}
        />
      )}
    </MobileScreen>
  );
}

function Row({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: string;
}) {
  return (
    <div
      className={`flex justify-between gap-3 ${strong ? "font-bold text-[#F0F1F5]" : "text-[#8C92A0]"}`}
    >
      <span>{label}</span>
      <span className={tone || ""}>{value}</span>
    </div>
  );
}

function OrgRow({
  org,
  defaultBps,
  defaultSms,
  fees,
  currency,
  onOverride,
  onSmsCap,
}: {
  org: PlatformOverview["organizations"][number];
  defaultBps: number;
  defaultSms: number;
  fees: number;
  currency: string;
  onOverride: (bps: number | null) => Promise<void>;
  onSmsCap: (segments: number | null) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [percent, setPercent] = useState(
    org.feeOverrideBps != null ? String(org.feeOverrideBps / 100) : "",
  );
  const [texts, setTexts] = useState(org.smsCapOverride != null ? String(org.smsCapOverride) : "");
  const smsCap = org.smsCapOverride ?? defaultSms;
  const status = {
    ready: { label: "Payouts on", tone: "text-emerald-300" },
    onboarding: { label: "Setting up", tone: "text-amber-200" },
    restricted: { label: "Needs info", tone: "text-red-300" },
    not_connected: { label: "Not connected", tone: "text-white/40" },
  }[org.status];
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-[#F0F1F5]">{org.name}</p>
          <p className="text-[11px] text-[#8C92A0]">
            <span className={status.tone}>{status.label}</span> · fee{" "}
            {org.feeOverrideBps != null
              ? `${org.feeOverrideBps / 100}% (custom)`
              : `${defaultBps / 100}% (standard)`}{" "}
            · {money(fees, currency)} earned · texts{" "}
            {org.smsOwnAccount
              ? `${org.smsUsedThisMonth.toLocaleString()} (own Twilio)`
              : `${org.smsUsedThisMonth.toLocaleString()} of ${smsCap.toLocaleString()}`}
            {org.smsCredits ? ` · ${org.smsCredits.toLocaleString()} bought left` : ""}
            {org.smsPausedThisMonth ? ` · ${org.smsPausedThisMonth.toLocaleString()} paused` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="text-[11px] font-semibold text-[#F5A524]"
        >
          {editing ? "Close" : "Custom fee & texts"}
        </button>
      </div>
      {editing && (
        <div className="flex gap-2">
          <input
            type="number"
            min="0"
            max="30"
            step="0.1"
            value={percent}
            placeholder={`${defaultBps / 100}`}
            onChange={(e) => setPercent(e.target.value)}
            className="co-input py-1.5"
            aria-label={`Custom fee percent for ${org.name}`}
          />
          <Button
            variant="secondary"
            onClick={async () => {
              const value = percent.trim() === "" ? null : Math.round(Number(percent) * 100);
              if (value != null && (!Number.isFinite(value) || value < 0 || value > 3000)) return;
              await onOverride(value);
              setEditing(false);
            }}
          >
            Save
          </Button>
          {org.feeOverrideBps != null && (
            <Button
              variant="ghost"
              onClick={async () => {
                await onOverride(null);
                setPercent("");
                setEditing(false);
              }}
            >
              Reset
            </Button>
          )}
        </div>
      )}
      {editing && (
        <div className="flex gap-2">
          <input
            type="number"
            min="0"
            step="100"
            value={texts}
            placeholder={`${defaultSms}`}
            onChange={(e) => setTexts(e.target.value)}
            className="co-input py-1.5"
            aria-label={`Monthly texts for ${org.name}`}
          />
          <Button
            variant="secondary"
            onClick={async () => {
              const value = texts.trim() === "" ? null : Math.round(Number(texts));
              if (value != null && (!Number.isFinite(value) || value < 0 || value > 10000000))
                return;
              await onSmsCap(value);
              setEditing(false);
            }}
          >
            Save texts
          </Button>
          {org.smsCapOverride != null && (
            <Button
              variant="ghost"
              onClick={async () => {
                await onSmsCap(null);
                setTexts("");
                setEditing(false);
              }}
            >
              Reset
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function PlatformWithdraw({
  available,
  instantAvailable,
  currency,
  onClose,
  onWithdraw,
}: {
  available: number;
  instantAvailable: number;
  currency: string;
  onClose: () => void;
  onWithdraw: (amount: number, method: "standard" | "instant") => Promise<void>;
}) {
  const [amount, setAmount] = useState(available);
  const [method, setMethod] = useState<"standard" | "instant">("standard");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const max = method === "instant" ? Math.min(instantAvailable, available) : available;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Withdraw fees"
    >
      <div className="w-full space-y-4 rounded-t-3xl border-t border-white/10 bg-[#13151B] p-5 md:max-w-md md:rounded-2xl md:border">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-bold text-[#F0F1F5]">Withdraw your fees</h3>
          <button type="button" aria-label="Close" onClick={onClose} className="text-[#8C92A0]">
            <X size={18} />
          </button>
        </div>
        <input
          type="number"
          min="1"
          step="0.01"
          max={max}
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value))}
          className="co-input text-[18px] font-bold"
          aria-label="Amount"
        />
        <div className="grid grid-cols-2 gap-2">
          {(["standard", "instant"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              disabled={m === "instant" && instantAvailable <= 0}
              onClick={() => setMethod(m)}
              className={`rounded-xl border px-3 py-2 text-[12px] font-semibold disabled:opacity-40 ${method === m ? "border-[#F5A524]/50 text-[#F5A524]" : "border-white/[0.08] text-[#8C92A0]"}`}
            >
              {m === "standard" ? "Standard · free" : "Instant · small fee"}
            </button>
          ))}
        </div>
        {error && <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300">{error}</p>}
        <Button
          variant="gold"
          className="co-action-gold w-full"
          disabled={busy || amount < 1 || amount > max + 0.001}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onWithdraw(Math.round(amount * 100) / 100, method);
              onClose();
            } catch (cause) {
              setError(
                cause instanceof Error ? cause.message : "The withdrawal didn't go through.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Sending…" : `Withdraw ${money(amount > 0 ? amount : 0, currency)}`}
        </Button>
      </div>
    </div>
  );
}

/** The postal address in every marketing email footer (US anti-spam law requires one). */
function PostalAddressCard({
  value,
  onSave,
  onError,
}: {
  value: string;
  onSave: (address: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(value), [value]);
  return (
    <Card className="space-y-2">
      <p className="text-[13px] font-bold text-[#F0F1F5]">Postal address for marketing emails</p>
      <p className="text-[12px] leading-5 text-[#8C92A0]">
        Every campaign email shows this address and an unsubscribe link, as US law requires.
        {value ? "" : " Add it before promoters send marketing emails."}
      </p>
      <textarea
        aria-label="Postal address"
        rows={2}
        maxLength={300}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="EventLink, 123 Main St, City, ST 00000"
        className="co-input resize-none text-[13px]"
      />
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || draft.trim() === value.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            await onSave(draft.trim());
          } catch (cause) {
            onError(cause instanceof Error ? cause.message : "Couldn't save the address.");
          } finally {
            setBusy(false);
          }
        }}
      >
        Save address
      </Button>
    </Card>
  );
}
