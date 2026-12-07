import { describe, expect, it } from "vitest";
import { toCsv, toTsv, xlsx, zip } from "./exportFiles";

// jsdom's Blob has no arrayBuffer(); FileReader works everywhere.
const bytes = (blob: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
const text = async (blob: Blob) => new TextDecoder().decode(await bytes(blob));

describe("report export formats", () => {
  it("writes CSV that Excel opens safely", () => {
    const csv = toCsv([
      ["Name", "Total"],
      ['Pat "PJ" Lee', 12.5],
      ["=HYPERLINK(1)", -3],
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Pat ""PJ"" Lee","12.5"');
    // Text that looks like a formula is neutralised; real negative numbers are not.
    expect(csv).toContain(`"'=HYPERLINK(1)","-3"`);
  });

  it("writes tab-separated text for Google Sheets", () => {
    const tsv = toTsv([
      {
        name: "Orders",
        rows: [
          ["A", "B"],
          ["x\ty", 2],
        ],
      },
    ]);
    expect(tsv).toBe("Orders\nA\tB\nx y\t2");
  });

  it("bundles files in a zip", async () => {
    const data = await bytes(zip([{ name: "a.csv", data: "1,2" }]));
    expect(Array.from(data.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("builds an Excel workbook with one sheet per section", async () => {
    const book = xlsx([
      {
        name: "Summary",
        rows: [
          ["Metric", "Value"],
          ["Gross", 10],
        ],
      },
      { name: "Orders/Refunds", rows: [["Order"], ["A & B"]] },
    ]);
    const raw = await text(book);
    expect(book.type).toContain("spreadsheetml");
    expect(raw).toContain("xl/worksheets/sheet2.xml");
    expect(raw).toContain('name="Orders Refunds"');
    expect(raw).toContain("<v>10</v>");
    expect(raw).toContain("A &amp; B");
  });
});
