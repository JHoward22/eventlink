import type { Cell } from "./exportFiles";
import type { DoorPlatform, ScanLogEntry, ScanResult } from "./types";
import { PLATFORM_LABEL } from "./doorOutcome";

export const RESULT_LABEL: Record<ScanResult, string> = {
  accepted: "Admitted",
  duplicate: "Already in",
  revoked: "Cancelled/refunded",
  wrong_event: "Wrong event",
  invalid: "Not on any list",
  reversed: "Undone",
};

export type ScanLogFilter = {
  platform: DoorPlatform | "all";
  result: "all" | "admitted" | "refused";
};

/** Admitted = a check-in that let someone in; refused = every other check-in decision. */
export function filterScanLog(entries: ScanLogEntry[], filter: ScanLogFilter): ScanLogEntry[] {
  return entries.filter((entry) => {
    if (filter.platform !== "all" && entry.platform !== filter.platform) return false;
    if (filter.result === "admitted")
      return entry.action === "check_in" && entry.result === "accepted";
    if (filter.result === "refused")
      return entry.action === "check_in" && entry.result !== "accepted";
    return true;
  });
}

/** The scan log as rows for CSV or Excel: header first, then one row per scan. */
export function scanLogTable(entries: ScanLogEntry[]): Cell[][] {
  return [
    [
      "Time",
      "Platform",
      "Result",
      "Name",
      "Order number",
      "Code scanned",
      "How",
      "Staff",
      "Device",
      "Offline",
    ],
    ...entries.map((entry) => [
      entry.occurredAt,
      PLATFORM_LABEL[entry.platform] || entry.platform,
      entry.action === "reversal" ? "Undone" : RESULT_LABEL[entry.result] || entry.result,
      entry.holderName,
      entry.orderRef,
      entry.code,
      entry.method === "manual" ? "By name" : "Scanned",
      entry.staff,
      entry.device,
      entry.offline ? "Yes" : "No",
    ]),
  ];
}

/** "2 of 3 admitted", or "Checked in" / "Not checked in" for single tickets. */
export function admissionsLabel(admitted: number, admissions: number): string {
  if (admissions > 1) return `${admitted} of ${admissions} admitted`;
  return admitted > 0 ? "Checked in" : "Not checked in";
}
