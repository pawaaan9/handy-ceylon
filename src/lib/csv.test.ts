import { describe, expect, it } from "vitest";

import { toCsv } from "./csv";

const line = (...cells: (string | number | null)[]) => toCsv(["h"], [cells]).split("\r\n")[1];

describe("toCsv", () => {
  it("writes a header, Windows line ends and a mark for Excel", () => {
    expect(toCsv(["Date", "Amount"], [["2026-12-24", 1500]])).toBe("\uFEFFDate,Amount\r\n2026-12-24,1500\r\n");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(line('Tap, "kitchen"', "two\nlines", null)).toBe('"Tap, ""kitchen""","two\nlines",');
  });

  it("never lets text run as a formula, but keeps negative numbers as numbers", () => {
    expect(line('=HYPERLINK("http://evil.example","Open")')).toBe(`"'=HYPERLINK(""http://evil.example"",""Open"")"`);
    expect(line("+94771234567", "-2+3", "@SUM(A1)", "  =1+1", "\t=1")).toBe("'+94771234567,'-2+3,'@SUM(A1),'  =1+1,'\t=1");
    expect(line(-1500, "INV-1500")).toBe("-1500,INV-1500");
  });
});
