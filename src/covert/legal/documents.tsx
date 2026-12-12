import type { LegalDocumentKey } from "../types";

const COPY: Record<LegalDocumentKey, { title: string; intro: string; sections: string[] }> = {
  promoter_agreement: {
    title: "Promoter Agreement",
    intro: "Placeholder agreement — final legal text will replace this version before launch.",
    sections: [
      "Promoters are responsible for event information, fulfillment, refunds, disputes, and compliance with applicable laws.",
      "EventLink provides ticketing, communication, and payment tools under the platform terms and published fee settings.",
      "Promoters must keep their organization and payout information accurate and respond promptly to buyers and disputes.",
    ],
  },
  platform_terms: {
    title: "Platform Terms",
    intro: "Placeholder terms — final legal text will replace this version before launch.",
    sections: [
      "Use EventLink only for lawful events and authorized communications.",
      "Account holders are responsible for access granted to their team and for protecting sign-in credentials.",
      "EventLink may suspend unsafe, fraudulent, or non-compliant use while issues are reviewed.",
    ],
  },
  buyer_terms: {
    title: "Buyer Terms",
    intro: "Placeholder buyer terms — final legal text will replace this version before launch.",
    sections: [
      "Your order is with the promoter named on the event page. Event-specific refund and transfer policies are shown before purchase.",
      "Tickets and passes may be limited, revoked after a valid refund, and checked at the venue.",
      "Payment is processed securely by Stripe. EventLink does not store your full card number.",
    ],
  },
};

export function LegalPage({ document }: { document: LegalDocumentKey }) {
  const copy = COPY[document];
  return (
    <main className="min-h-dvh bg-black px-5 py-10 text-white">
      <article className="mx-auto max-w-2xl space-y-6">
        <a href="/" className="text-sm font-semibold text-[#F5A524]">
          ← EventLink
        </a>
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#F5A524]">Legal</p>
          <h1 className="text-3xl font-extrabold tracking-tight">{copy.title}</h1>
          <p className="text-sm leading-6 text-white/55">{copy.intro}</p>
        </header>
        <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          {copy.sections.map((section) => (
            <p key={section} className="text-sm leading-7 text-white/75">
              {section}
            </p>
          ))}
        </div>
        <p className="text-xs text-white/35">Last updated December 2026 · Placeholder v1</p>
      </article>
    </main>
  );
}
