import { useEffect, useMemo, useState } from "react";
import type { LegalDocumentVersion, LegalStatus, OrganizationSignupInput } from "../types";
import { getTicketingService } from "../services";

const pathFor = (document: LegalDocumentVersion["document"]) =>
  document === "promoter_agreement" ? "/legal/promoter-agreement" : "/legal/terms";

const slugFor = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");

function LegalChecks({
  documents,
  checked,
  onChange,
}: {
  documents: LegalDocumentVersion[];
  checked: Record<string, boolean>;
  onChange: (document: string, value: boolean) => void;
}) {
  return (
    <div className="space-y-2">
      {documents.map((document) => (
        <label
          key={document.document}
          className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-[12px] leading-5 text-white/80"
        >
          <input
            type="checkbox"
            className="mt-1"
            checked={Boolean(checked[document.document])}
            onChange={(event) => onChange(document.document, event.target.checked)}
          />
          <span>
            I accept the{" "}
            <a className="font-semibold text-[#F5A524] underline" href={pathFor(document.document)}>
              {document.title}
            </a>{" "}
            ({document.version}).
          </span>
        </label>
      ))}
    </div>
  );
}

export function OrganizationSetup({ onCreated }: { onCreated: () => void }) {
  const service = useMemo(() => getTicketingService(), []);
  const [documents, setDocuments] = useState<LegalDocumentVersion[]>([]);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void service
      .getLegalDocuments()
      .then((list) =>
        setDocuments(
          list.filter(
            (document) =>
              document.document === "promoter_agreement" || document.document === "platform_terms",
          ),
        ),
      )
      .catch((cause) =>
        setError(cause instanceof Error ? cause.message : "Couldn't load the agreements."),
      );
  }, [service]);

  const ready =
    name.trim().length > 0 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) &&
    slug.length >= 3 &&
    documents.length === 2 &&
    documents.every((document) => checked[document.document]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const versions = Object.fromEntries(
        documents.map((document) => [document.document, document.version]),
      ) as OrganizationSignupInput["documents"];
      await service.createOrganization({ name: name.trim(), slug, documents: versions });
      onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't create your organization.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5 py-10 text-foreground">
      <form
        className="w-full max-w-[440px] space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) void create();
        }}
      >
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#F5A524]">
            Sell with EventLink
          </p>
          <h1 className="mt-2 text-[22px] font-bold">Create your organization</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#8C92A0]">
            This creates your promoter workspace and public event page.
          </p>
        </div>
        <label className="block space-y-1">
          <span className="text-[12px] font-semibold text-white/60">Organization name</span>
          <input
            autoFocus
            className="co-input"
            maxLength={160}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (!slugEdited) setSlug(slugFor(event.target.value));
            }}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[12px] font-semibold text-white/60">Page address</span>
          <div className="flex items-center rounded-xl border border-white/[0.1] bg-[#111] pl-3 focus-within:border-[#F5A524]/50">
            <span className="text-[12px] text-white/35">eventlink.app/</span>
            <input
              aria-label="Page address"
              className="min-w-0 flex-1 bg-transparent px-1 py-3 text-[13px] outline-none"
              maxLength={48}
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(slugFor(event.target.value));
              }}
            />
          </div>
        </label>
        <LegalChecks
          documents={documents}
          checked={checked}
          onChange={(document, value) => setChecked((state) => ({ ...state, [document]: value }))}
        />
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={!ready || busy}
          className="min-h-11 w-full rounded-xl bg-[#F5A524] px-5 text-[13px] font-bold text-black disabled:opacity-40"
        >
          {busy ? "Creating…" : "Create organization"}
        </button>
      </form>
    </div>
  );
}

export function LegalAcceptancePrompt({
  status,
  onAccepted,
  onLater,
}: {
  status: LegalStatus;
  onAccepted: (status: LegalStatus) => void;
  onLater: () => void;
}) {
  const service = useMemo(() => getTicketingService(), []);
  const [documents, setDocuments] = useState<LegalDocumentVersion[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void service
      .getLegalDocuments()
      .then((list) =>
        setDocuments(
          list.filter(
            (document) =>
              document.document === "promoter_agreement" || document.document === "platform_terms",
          ),
        ),
      )
      .catch((cause) =>
        setError(cause instanceof Error ? cause.message : "Couldn't load the agreements."),
      );
  }, [service]);

  const ready = documents.length === 2 && documents.every((document) => checked[document.document]);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
      <div className="w-full max-w-[440px] space-y-4">
        <div>
          <h1 className="text-[20px] font-bold">Review EventLink's agreements</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#8C92A0]">
            Your organization can keep selling if you choose Later. We'll ask again next time.
          </p>
        </div>
        <LegalChecks
          documents={documents}
          checked={checked}
          onChange={(document, value) => setChecked((state) => ({ ...state, [document]: value }))}
        />
        {error && (
          <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={!ready || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const versions = Object.fromEntries(
                documents.map((document) => [document.document, document.version]),
              ) as OrganizationSignupInput["documents"];
              onAccepted(await service.acceptLegal(versions));
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Couldn't record your acceptance.");
            } finally {
              setBusy(false);
            }
          }}
          className="min-h-11 w-full rounded-xl bg-[#F5A524] px-5 text-[13px] font-bold text-black disabled:opacity-40"
        >
          {busy ? "Saving…" : "Accept and continue"}
        </button>
        <button
          type="button"
          onClick={onLater}
          className="w-full text-center text-[12px] font-semibold text-white/50"
        >
          Later
        </button>
        <p className="text-[11px] text-white/35">
          Pending: {status.missing.map((document) => document.title).join(", ")}.
        </p>
      </div>
    </div>
  );
}
