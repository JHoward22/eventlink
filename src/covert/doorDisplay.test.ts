import { describe, expect, it } from "vitest";
import { describeDoorResult } from "./doorOutcome";
import { admissionsLabel, filterScanLog, scanLogTable } from "./scanLog";
import { matchExternalOffline, type ExternalManifestTicket } from "./services/offlineScanner";
import type { ScanLogEntry } from "./types";
import {
  admittedByPlatform,
  attendanceCsv,
  isEventLinkCredential,
  type AdmittedRow,
} from "../../supabase/functions/_shared/externalTickets";

const sha = async (value: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

describe("door result text", () => {
  it("shows how many on a group order are in", () => {
    expect(
      describeDoorResult({
        result: "accepted",
        platform: "posh",
        admitted: 2,
        admissions: 3,
        holderName: "Tasha",
      }),
    ).toMatchObject({ status: "success", title: "Admitted", subtitle: "2 of 3 admitted · Tasha" });
    expect(
      describeDoorResult({ result: "duplicate", platform: "posh", admitted: 3, admissions: 3 })
        .subtitle,
    ).toBe("All 3 on this order are already in.");
  });

  it("sends staff to the guest list for a code on no list", () => {
    expect(describeDoorResult({ result: "invalid", platform: "unknown" })).toMatchObject({
      title: "Not on any list",
      unknownCode: true,
    });
    expect(describeDoorResult({ result: "invalid", platform: "eventlink" }).unknownCode).toBe(
      false,
    );
  });

  it("explains refused tickets plainly", () => {
    expect(describeDoorResult({ result: "revoked", platform: "eventbrite" }).subtitle).toMatch(
      /cancelled or refunded/,
    );
    expect(describeDoorResult({ result: "wrong_event", platform: "eventlink" }).title).toBe(
      "Wrong event",
    );
  });
});

describe("scan log", () => {
  const entry = (patch: Partial<ScanLogEntry>): ScanLogEntry => ({
    id: Math.random().toString(),
    occurredAt: "2027-03-01T23:00:00Z",
    action: "check_in",
    result: "accepted",
    platform: "eventlink",
    method: "scan",
    offline: false,
    staff: "Dre",
    device: "Door 1",
    code: "",
    orderRef: "",
    holderName: "",
    ...patch,
  });
  const log = [
    entry({ platform: "eventbrite", holderName: "Kai", orderRef: "EB-1" }),
    entry({ platform: "posh", method: "manual", holderName: '=HYPERLINK("x")' }),
    entry({ platform: "unknown", result: "invalid", code: "https://posh.vip/t/1" }),
    entry({ platform: "posh", action: "reversal", result: "reversed" }),
  ];

  it("filters by platform and by admitted or refused", () => {
    expect(filterScanLog(log, { platform: "posh", result: "all" })).toHaveLength(2);
    expect(filterScanLog(log, { platform: "all", result: "admitted" })).toHaveLength(2);
    expect(filterScanLog(log, { platform: "all", result: "refused" })).toHaveLength(1);
  });

  it("exports a header and one row per scan", () => {
    const rows = scanLogTable(log);
    expect(rows[0]).toEqual([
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
    ]);
    expect(rows[1]).toEqual([
      "2027-03-01T23:00:00Z",
      "Eventbrite",
      "Admitted",
      "Kai",
      "EB-1",
      "",
      "Scanned",
      "Dre",
      "Door 1",
      "No",
    ]);
    expect(rows[2]?.[6]).toBe("By name");
    expect(rows[3]?.[2]).toBe("Not on any list");
    expect(rows[4]?.[2]).toBe("Undone");
  });

  it("labels group orders", () => {
    expect(admissionsLabel(2, 3)).toBe("2 of 3 admitted");
    expect(admissionsLabel(1, 1)).toBe("Checked in");
    expect(admissionsLabel(0, 1)).toBe("Not checked in");
  });
});

describe("offline matching of Eventbrite barcodes", () => {
  it("matches by hash, exactly or inside a longer QR, and never needs the barcode itself", async () => {
    const tickets: ExternalManifestTicket[] = [
      {
        id: "a",
        platform: "eventbrite",
        barcodeHash: await sha("1112223334445556667"),
        barcodeLength: 19,
        admissionsLeft: 1,
        status: "valid",
      },
      {
        id: "b",
        platform: "eventbrite",
        barcodeHash: await sha("SHORT1"),
        barcodeLength: 6,
        admissionsLeft: 1,
        status: "valid",
      },
    ];
    expect((await matchExternalOffline("1112223334445556667", tickets))?.id).toBe("a");
    expect((await matchExternalOffline("EB1112223334445556667X", tickets))?.id).toBe("a");
    expect((await matchExternalOffline("SHORT1", tickets))?.id).toBe("b");
    // Short barcodes only match exactly (the server's rule too).
    expect(await matchExternalOffline("xxSHORT1xx", tickets)).toBeUndefined();
    expect(await matchExternalOffline("nothing-here", tickets)).toBeUndefined();
  });

  it("tells EventLink credentials from plain codes", () => {
    expect(
      isEventLinkCredential(
        "eyJhbGciOiJFUzI1NiJ9.eyJ0aWNrZXRJZCI6IngifQ.c2lnbmF0dXJlc2lnbmF0dXJlMTIzNDU2",
      ),
    ).toBe(true);
    expect(isEventLinkCredential("1112223334445556667")).toBe(false);
    expect(isEventLinkCredential("https://posh.vip/t/abc")).toBe(false);
  });
});

describe("attendance report", () => {
  const row = (patch: Partial<AdmittedRow>): AdmittedRow => ({
    platform: "eventlink",
    occurredAt: "2027-03-01T23:00:00Z",
    holderName: "Fay",
    orderRef: "o1",
    ticketType: "GA",
    staff: "Dre",
    method: "scan",
    ...patch,
  });

  it("counts people let in per platform in a fixed order", () => {
    expect(
      admittedByPlatform([
        row({ platform: "posh" }),
        row({}),
        row({ platform: "posh" }),
        row({ platform: "eventbrite" }),
      ]),
    ).toEqual([
      { platform: "eventlink", label: "EventLink", count: 1 },
      { platform: "eventbrite", label: "Eventbrite", count: 1 },
      { platform: "posh", label: "Posh", count: 2 },
    ]);
  });

  it("writes a CSV Excel opens safely (no formulas from other platforms' names)", () => {
    const csv = attendanceCsv([row({ holderName: "=1+1", method: "manual", platform: "posh" })]);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe(
      '"Name","Platform","Order number","Ticket type","Time (UTC)","Staff","How"',
    );
    expect(lines[1]).toBe(
      '"\'=1+1","Posh","o1","GA","2027-03-01T23:00:00Z","Dre","Checked in by name"',
    );
  });
});
