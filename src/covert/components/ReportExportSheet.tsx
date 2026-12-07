import React, { useMemo, useState } from "react";
import {
  Check,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  FileText,
  Share2,
  Sheet,
  Table2,
  X,
} from "lucide-react";
import {
  canShareFiles,
  copyText,
  downloadBlob,
  shareFile,
  toCsv,
  toTsv,
  xlsx,
  zip,
  type ExportTable,
} from "../exportFiles";
import { hapticFeedback } from "../haptics";
import { Button } from "./MobileShell";

export type ExportSection = {
  id: string;
  label: string;
  description: string;
  table: ExportTable;
};

type Format = "pdf" | "xlsx" | "csv" | "sheets";
type Destination = "download" | "share";

const FORMATS: { id: Format; label: string; detail: string; icon: typeof FileText }[] = [
  {
    id: "pdf",
    label: "PDF report",
    detail: "A formatted report to read, print or send",
    icon: FileText,
  },
  {
    id: "xlsx",
    label: "Excel workbook",
    detail: "One sheet per section (.xlsx)",
    icon: FileSpreadsheet,
  },
  { id: "csv", label: "CSV", detail: "Plain spreadsheet files for any app", icon: Table2 },
  {
    id: "sheets",
    label: "Google Sheets",
    detail: "Copies the data, then opens a new sheet to paste",
    icon: Sheet,
  },
];

/**
 * Export the report: pick what goes in it, the format, and where it goes (download, or on phones
 * the share sheet for Files, Mail, Drive, AirDrop…). Every option uses the report's current filters.
 */
export function ReportExportSheet({
  sections,
  filename,
  title,
  buildPdf,
  onClose,
  initialChosen,
}: {
  sections: ExportSection[];
  /** Sections ticked when the sheet opens; all of them by default. */
  initialChosen?: string[] | undefined;
  filename: string;
  title: string;
  buildPdf: (tables: ExportTable[]) => Promise<Blob>;
  onClose: () => void;
}) {
  const shareable = useMemo(canShareFiles, []);
  const [format, setFormat] = useState<Format>("pdf");
  const [destination, setDestination] = useState<Destination>(shareable ? "share" : "download");
  const [chosen, setChosen] = useState<string[]>(() => initialChosen ?? sections.map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** A finished file waiting for a tap, when the phone refused to share after the build. */
  const [ready, setReady] = useState<{ blob: Blob; name: string } | null>(null);

  const selected = sections.filter((s) => chosen.includes(s.id));
  const toggle = (id: string) =>
    setChosen((current) =>
      current.includes(id) ? current.filter((c) => c !== id) : [...current, id],
    );

  const deliver = async (blob: Blob, name: string) => {
    if (destination === "share" && shareable) {
      try {
        const shared = await shareFile(blob, name, title);
        return shared ? "Shared." : null;
      } catch (cause) {
        // Building took long enough that the browser wants a fresh tap before sharing.
        if ((cause as { name?: string })?.name === "NotAllowedError") {
          setReady({ blob, name });
          return null;
        }
        throw cause;
      }
    }
    downloadBlob(blob, name);
    return `Downloaded ${name}.`;
  };

  const run = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    setReady(null);
    try {
      const tables = selected.map((s) => s.table);
      let message: string | null = null;
      if (format === "sheets") {
        await copyText(toTsv(tables));
        window.open("https://sheets.new", "_blank", "noopener");
        message = "Copied. In the new Google Sheet, tap cell A1 and paste.";
      } else if (format === "pdf") {
        message = await deliver(await buildPdf(tables), `${filename}.pdf`);
      } else if (format === "xlsx") {
        message = await deliver(xlsx(tables), `${filename}.xlsx`);
      } else if (selected.length === 1) {
        const section = selected[0]!;
        message = await deliver(
          new Blob([toCsv(section.table.rows)], { type: "text/csv;charset=utf-8" }),
          `${filename}-${section.id}.csv`,
        );
      } else {
        // Several CSVs travel together as one zip.
        message = await deliver(
          zip(
            selected.map((s) => ({ name: `${filename}-${s.id}.csv`, data: toCsv(s.table.rows) })),
          ),
          `${filename}-csv.zip`,
        );
      }
      if (message) {
        hapticFeedback("success");
        setDone(message);
      }
    } catch (cause) {
      hapticFeedback("error");
      setError(cause instanceof Error ? cause.message : "The export didn't finish. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const actionLabel =
    format === "sheets"
      ? "Copy for Google Sheets"
      : destination === "share" && shareable
        ? "Share export"
        : "Download export";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export report"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="safe-bottom max-h-[92dvh] w-full max-w-[520px] overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-[#15171D] p-5 md:rounded-3xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-[17px] font-bold text-[#F0F1F5]">Export report</p>
            <p className="mt-0.5 text-[12px] text-[#8C92A0]">
              Uses the event, dates and status you picked.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="text-white/45 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-[12px] font-semibold text-[#8C92A0]">Format</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Format">
              {FORMATS.map(({ id, label, detail, icon: Icon }) => {
                const on = format === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setFormat(id)}
                    className={`flex flex-col gap-1.5 rounded-2xl border p-3 text-left transition-colors ${
                      on
                        ? "border-[#F5A524]/60 bg-[#F5A524]/10"
                        : "border-white/[0.08] bg-[#0F1116] hover:bg-white/[0.03]"
                    }`}
                  >
                    <Icon size={18} className={on ? "text-[#F5A524]" : "text-white/55"} />
                    <span className="text-[13px] font-semibold text-[#F0F1F5]">{label}</span>
                    <span className="text-[11px] leading-snug text-[#8C92A0]">{detail}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2 text-[12px] font-semibold text-[#8C92A0]">Include</legend>
            <div className="divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0F1116]">
              {sections.map((section) => {
                const on = chosen.includes(section.id);
                const count = Math.max(section.table.rows.length - 1, 0);
                return (
                  <button
                    key={section.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(section.id)}
                    className="flex w-full items-center gap-3 px-3.5 py-3 text-left"
                  >
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-md border ${
                        on ? "border-[#F5A524] bg-[#F5A524] text-[#160F02]" : "border-white/25"
                      }`}
                    >
                      {on && <Check size={13} strokeWidth={3} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-[#F0F1F5]">
                        {section.label}
                      </span>
                      <span className="block text-[11px] text-[#8C92A0]">
                        {section.description}
                      </span>
                    </span>
                    <span className="text-[11px] tabular-nums text-white/35">{count}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {format !== "sheets" && (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-[12px] font-semibold text-[#8C92A0]">Send to</legend>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Send to">
                {(
                  [
                    {
                      id: "share",
                      label: "Share…",
                      detail: "Files, Mail, Drive, AirDrop",
                      icon: Share2,
                      show: shareable,
                    },
                    {
                      id: "download",
                      label: "Download",
                      detail: "Save to this device",
                      icon: Download,
                      show: true,
                    },
                  ] as const
                )
                  .filter((d) => d.show)
                  .map(({ id, label, detail, icon: Icon }) => {
                    const on = destination === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setDestination(id)}
                        className={`flex items-center gap-2.5 rounded-2xl border p-3 text-left ${
                          on
                            ? "border-[#F5A524]/60 bg-[#F5A524]/10"
                            : "border-white/[0.08] bg-[#0F1116]"
                        }`}
                      >
                        <Icon size={17} className={on ? "text-[#F5A524]" : "text-white/55"} />
                        <span>
                          <span className="block text-[13px] font-semibold text-[#F0F1F5]">
                            {label}
                          </span>
                          <span className="block text-[11px] text-[#8C92A0]">{detail}</span>
                        </span>
                      </button>
                    );
                  })}
              </div>
            </fieldset>
          )}

          {done && (
            <p
              className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-[12px] text-emerald-300"
              role="status"
            >
              <Check size={15} /> {done}
            </p>
          )}
          {error && (
            <p className="rounded-xl bg-red-500/10 p-3 text-[12px] text-red-300" role="alert">
              {error}
            </p>
          )}

          {ready && (
            <Button
              variant="gold"
              className="w-full"
              onClick={() =>
                void shareFile(ready.blob, ready.name, title)
                  .then((shared) => {
                    if (shared) {
                      hapticFeedback("success");
                      setDone("Shared.");
                      setReady(null);
                    }
                  })
                  .catch((cause) =>
                    setError(cause instanceof Error ? cause.message : "Sharing didn't work."),
                  )
              }
            >
              <Share2 size={16} /> Share now
            </Button>
          )}

          <Button
            variant={ready ? "outline" : "gold"}
            className="w-full"
            disabled={!selected.length || busy}
            onClick={() => void run()}
          >
            {format === "sheets" ? (
              <ClipboardCopy size={16} />
            ) : destination === "share" && shareable ? (
              <Share2 size={16} />
            ) : (
              <Download size={16} />
            )}
            {busy ? "Preparing…" : selected.length ? actionLabel : "Choose something to include"}
          </Button>
        </div>
      </div>
    </div>
  );
}
