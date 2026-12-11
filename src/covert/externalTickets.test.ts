import { describe, expect, it } from "vitest";
import {
  eventbriteTicket,
  isEventLinkCredential,
  parseCsv,
  poshGuestsFromCsv,
  scannedMatchesBarcode,
} from "../../supabase/functions/_shared/externalTickets";

describe("scanned codes", () => {
  it("tells an EventLink credential from a plain barcode", () => {
    expect(isEventLinkCredential("eyJhbGciOiJFUzI1NiJ9.eyJ0aWNrZXRJZCI6IngifQ.MEUCIQDabcdefghijklmnop")).toBe(true);
    expect(isEventLinkCredential("1234567890123456789001")).toBe(false);
    expect(isEventLinkCredential("https://posh.vip/t/abc")).toBe(false);
  });

  it("matches an Eventbrite barcode whole or inside the QR", () => {
    expect(scannedMatchesBarcode("1234567890123456789001", "1234567890123456789001")).toBe(true);
    expect(scannedMatchesBarcode("EB:1234567890123456789001:x", "1234567890123456789001")).toBe(true);
    expect(scannedMatchesBarcode("99912345", "123")).toBe(false); // short barcodes must match exactly
    expect(scannedMatchesBarcode("", "1234567890")).toBe(false);
  });
});

describe("Eventbrite attendees", () => {
  it("maps an attendee to a door ticket", () => {
    expect(
      eventbriteTicket(
        {
          id: "att-1",
          order_id: "ord-9",
          event_id: "eb-ev",
          ticket_class_name: "VIP",
          status: "Attending",
          profile: { name: "Fay Fan", email: "FAY@example.com", cell_phone: "+15550100" },
          barcodes: [{ barcode: "111222333444", status: "unused" }],
        },
        "eb-ev",
      ),
    ).toEqual({
      platform: "eventbrite",
      externalEventRef: "eb-ev",
      externalOrderRef: "ord-9",
      externalAttendeeRef: "att-1",
      barcode: "111222333444",
      holderName: "Fay Fan",
      email: "fay@example.com",
      phone: "+15550100",
      ticketType: "VIP",
      admissions: 1,
      status: "valid",
    });
  });

  it("marks refunded and cancelled attendees", () => {
    expect(eventbriteTicket({ id: "a", barcodes: [{ barcode: "1", status: "refunded" }] }, "e")?.status).toBe("refunded");
    expect(eventbriteTicket({ id: "a", cancelled: true }, "e")?.status).toBe("cancelled");
    expect(eventbriteTicket({ id: "a", status: "Not Attending" }, "e")?.status).toBe("cancelled");
    expect(eventbriteTicket({}, "e")).toBeNull();
  });

  it("builds the name from first and last when there's no full name", () => {
    expect(eventbriteTicket({ id: "a", profile: { first_name: "Dee", last_name: "Lee" } }, "e")?.holderName).toBe("Dee Lee");
  });
});

describe("Posh guest list CSV", () => {
  it("parses quotes, commas and line breaks inside quotes", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\r\n"line\nbreak",z\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["line\nbreak", "z"],
    ]);
  });

  it("reads an Event Report export: one ticket per order, admitting its number of tickets", () => {
    const csv = [
      "﻿Order Number,First Name,Last Name,Email,Phone Number,# of Tickets,Order Status",
      "P-100,Fay,Fan,FAY@example.com,+15550100,3,Complete",
      "P-101,Dee,Lee,dee@example.com,,1,Refunded",
      ",No,Order,x@example.com,,1,Complete",
      "P-102,Cy,Cee,cy@example.com,,0,Canceled",
    ].join("\n");
    const result = poshGuestsFromCsv(csv, "posh-ev");
    expect(result.missing).toEqual([]);
    expect(result.warnings).toEqual(["Row 4 has no order number, so it was skipped."]);
    expect(result.rows.map((r) => [r.externalOrderRef, r.holderName, r.email, r.admissions, r.status])).toEqual([
      ["P-100", "Fay Fan", "fay@example.com", 3, "valid"],
      ["P-101", "Dee Lee", "dee@example.com", 1, "refunded"],
      ["P-102", "Cy Cee", "cy@example.com", 1, "cancelled"],
    ]);
    expect(result.rows[0]).toMatchObject({ platform: "posh", barcode: null, externalEventRef: "posh-ev" });
  });

  it("accepts other header names and says what's missing", () => {
    expect(poshGuestsFromCsv("Order ID,Name,Tickets Purchased\nA1,Kai Door,2").rows[0]).toMatchObject({
      externalOrderRef: "A1",
      holderName: "Kai Door",
      admissions: 2,
    });
    expect(poshGuestsFromCsv("Email,Phone\nx@y.z,1").missing).toEqual(["Order Number", "First Name or Name"]);
  });

  it("keeps the last row when an order appears twice", () => {
    const result = poshGuestsFromCsv("Order Number,Name\nA1,First\nA1,Second");
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.holderName).toBe("Second");
    expect(result.warnings).toEqual(["Order A1 appears more than once; the last row was used."]);
  });
});
