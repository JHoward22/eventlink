import { describe, expect, it } from "vitest";
import {
  eventbriteTicket,
  moneyToMinor,
  poshGuestsFromCsv,
  withTicketPrices,
} from "../../supabase/functions/_shared/externalTickets";
import {
  firstAppUrl,
  unsubscribeLinks,
  withUnsubscribe,
} from "../../supabase/functions/_shared/unsubscribe";

describe("amounts from other platforms", () => {
  it("reads money the way people write it", () => {
    expect(moneyToMinor("$1,234.50")).toBe(123450);
    expect(moneyToMinor("25")).toBe(2500);
    expect(moneyToMinor("25.5")).toBe(2550);
    expect(moneyToMinor("1.234,50")).toBe(123450);
    expect(moneyToMinor("USD 40.00")).toBe(4000);
  });

  it("ignores anything that isn't an amount", () => {
    expect(moneyToMinor("")).toBeNull();
    expect(moneyToMinor("free")).toBeNull();
    expect(moneyToMinor("-5.00")).toBeNull();
  });

  it("keeps what an Eventbrite attendee paid (cents)", () => {
    expect(
      eventbriteTicket({ id: "a1", costs: { gross: { currency: "usd", value: 2599 } } }, "e1"),
    ).toMatchObject({ amountMinor: 2599, currency: "USD" });
    expect(eventbriteTicket({ id: "a2" }, "e1")).not.toHaveProperty("amountMinor");
    expect(
      eventbriteTicket({ id: "a3", costs: { gross: { currency: "USD", value: "12.5" } } }, "e1"),
    ).not.toHaveProperty("amountMinor");
  });

  it("reads a Posh order total when the export has one", () => {
    const csv =
      "Order Number,First Name,Last Name,Email,# of Tickets,Total\n" +
      'P-1,Tasha,Greene,t@example.com,3,"$75.00"\nP-2,Omar,Haddad,o@example.com,1,\n';
    const { rows } = poshGuestsFromCsv(csv);
    expect(rows[0]).toMatchObject({ externalOrderRef: "P-1", amountMinor: 7500, currency: "USD" });
    expect(rows[1]).not.toHaveProperty("amountMinor");
  });
});

describe("Posh amounts by ticket type", () => {
  const csv =
    "Order Number,Name,Email,Ticket Type,# of Tickets,Ticket Price\n" +
    "P-1,Tasha Greene,t@example.com,VIP,2,$50.00\n" +
    "P-2,Omar Haddad,o@example.com,General,3,\n" +
    "P-3,Kim Lee,k@example.com,General,1,\n";

  it("lists each ticket type with its tickets and the price from the file", () => {
    const parsed = poshGuestsFromCsv(csv);
    expect(parsed.rows[0]).toMatchObject({ ticketType: "VIP", admissions: 2 });
    expect(parsed.ticketTypes).toEqual([
      { name: "VIP", orders: 1, tickets: 2, priceMinor: 5000 },
      { name: "General", orders: 2, tickets: 4 },
    ]);
  });

  it("works out what each guest paid: price × tickets", () => {
    const { rows } = poshGuestsFromCsv(csv);
    const priced = withTicketPrices(rows, { VIP: 5000, General: 2500 });
    expect(priced.map((r) => r.amountMinor)).toEqual([10000, 7500, 2500]);
    expect(priced.every((r) => r.currency === "USD")).toBe(true);
  });

  it("leaves the amount out when a type has no price, and keeps an order total from the file", () => {
    const { rows } = poshGuestsFromCsv(csv);
    expect(withTicketPrices(rows, { VIP: 5000 })[1]).not.toHaveProperty("amountMinor");
    const withTotal = { ...rows[0]!, amountMinor: 9000 };
    expect(withTicketPrices([withTotal], { VIP: 5000 })[0]!.amountMinor).toBe(9000);
  });
});

describe("marketing email footer", () => {
  const links = unsubscribeLinks(
    "https://app.example.com/",
    "https://ref.supabase.co/functions/v1",
    "a".repeat(48),
  );

  it("points the link at the app's confirm page and one-click at the function", () => {
    expect(links.pageUrl).toBe(`https://app.example.com/unsubscribe?t=${"a".repeat(48)}`);
    expect(links.oneClickUrl).toBe(
      `https://ref.supabase.co/functions/v1/ticketing-unsubscribe?t=${"a".repeat(48)}`,
    );
  });

  it("names the promoter, carries the postal address and the one-click headers", () => {
    const out = withUnsubscribe(
      { text: "Hello", html: "<p>Hello</p>" },
      { organizationName: "Alpha <Events>", postalAddress: "1 Main St, Buffalo NY", links },
    );
    expect(out.text).toContain(
      "Unsubscribe from Alpha <Events> emails: https://app.example.com/unsubscribe?t=",
    );
    expect(out.text).toContain("1 Main St, Buffalo NY");
    expect(out.html).toContain("Alpha &lt;Events&gt;");
    expect(out.html).not.toContain("<Events>");
    expect(out.headers).toEqual({
      "List-Unsubscribe": `<${links.oneClickUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("uses the first valid app address", () => {
    expect(firstAppUrl("not a url, https://app.example.com/x, https://b.example.com")).toBe(
      "https://app.example.com",
    );
    expect(firstAppUrl("")).toBeNull();
  });
});
