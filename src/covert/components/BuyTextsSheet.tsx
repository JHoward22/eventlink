import { useState } from "react";
import { X } from "lucide-react";
import { MAX_TEXT_PACK, MIN_TEXT_PACK, TEXT_PACKS, textPackPriceMinor } from "../smsEstimate";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

/**
 * Buy more texts: pick how many (any amount from 500), see the price, pay by card on Stripe's page.
 * Bought texts are used after the month's included texts and don't expire.
 */
export function BuyTextsSheet({
  pricePerTextCenticents,
  onBuy,
  onClose,
}: {
  pricePerTextCenticents: number;
  onBuy: (segments: number) => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(String(TEXT_PACKS[1]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const segments = Math.floor(Number(amount));
  const valid =
    Number.isInteger(segments) && segments >= MIN_TEXT_PACK && segments <= MAX_TEXT_PACK;
  const price = valid ? textPackPriceMinor(segments, pricePerTextCenticents) : 0;
  const perText = `${(pricePerTextCenticents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}¢`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Buy more texts"
    >
      <div className="w-full space-y-4 rounded-t-3xl border-t border-white/10 bg-[#13151B] p-5 md:max-w-md md:rounded-2xl md:border">
        <div className="flex items-center justify-between">
          <h3 className="text-[16px] font-bold text-[#F0F1F5]">Buy more texts</h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="text-[#8C92A0] hover:text-[#F0F1F5]"
          >
            <X size={18} />
          </button>
        </div>
        <p className="text-[12px] text-[#8C92A0]">
          {perText} per text. Bought texts are used after your monthly texts and never expire. A
          long or emoji message can use more than one text per person.
        </p>
        <div
          className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1"
          role="radiogroup"
          aria-label="How many texts"
        >
          {TEXT_PACKS.map((pack) => (
            <button
              key={pack}
              type="button"
              role="radio"
              aria-checked={segments === pack}
              onClick={() => setAmount(String(pack))}
              className={`min-h-10 shrink-0 whitespace-nowrap rounded-xl border px-3 text-[12px] font-semibold ${
                segments === pack
                  ? "border-[#F5A524]/50 bg-[#F5A524]/10 text-[#F5A524]"
                  : "border-white/[0.08] text-white/60"
              }`}
            >
              {pack.toLocaleString()}
            </button>
          ))}
        </div>
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-[#8C92A0]">
            Or any amount (at least {MIN_TEXT_PACK})
          </span>
          <input
            type="number"
            min={MIN_TEXT_PACK}
            max={MAX_TEXT_PACK}
            step="100"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="co-input"
            aria-label="Number of texts"
          />
        </label>
        {error && (
          <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={!valid || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onBuy(segments);
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "The purchase couldn't start.");
              setBusy(false);
            }
          }}
          className="min-h-11 w-full rounded-xl bg-[#F5A524] px-5 text-[13px] font-bold text-black disabled:opacity-40"
        >
          {busy
            ? "Opening…"
            : valid
              ? `Buy ${segments.toLocaleString()} texts for ${money(price)}`
              : "Buy texts"}
        </button>
      </div>
    </div>
  );
}
