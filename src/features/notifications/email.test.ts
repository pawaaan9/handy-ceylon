import { describe, expect, it } from "vitest";

import { absoluteLink, renderEmail } from "./email";
import { describeSmtpError } from "./server/channels/smtp";
import { formatUnread } from "./types";

const site = "https://handy.example";

describe("renderEmail", () => {
  it("escapes what people typed and keeps the subject on one line", () => {
    const { subject, html, text } = renderEmail(
      { title: "Cancelled\r\nBcc: victim@example.com", body: `<img src=x onerror="alert(1)"> & more`, link: "/customer/bookings/b1" },
      site,
    );
    expect(subject).toBe("Cancelled Bcc: victim@example.com");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; more");
    expect(html).toContain(`href="${site}/customer/bookings/b1"`);
    expect(text).toContain(`${site}/customer/bookings/b1`);
  });

  it("links only to this site", () => {
    expect(absoluteLink("/customer/requests/r1", site)).toBe(`${site}/customer/requests/r1`);
    for (const link of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null]) {
      expect(absoluteLink(link, site)).toBeNull();
    }
    expect(renderEmail({ title: "Hello", body: "", link: "//evil.example" }, site).html).not.toContain("href");
  });
});

describe("describeSmtpError", () => {
  it.each([
    [{ code: "EAUTH", responseCode: 535 }, true],
    [{ code: "EENVELOPE", responseCode: 550 }, false],
    [{ code: "EENVELOPE", responseCode: 451 }, true],
    [{ code: "EMESSAGE", responseCode: 554 }, false],
    [{ code: "EENVELOPE" }, false],
    [{ code: "ETIMEDOUT" }, true],
    [{ code: "ESOCKET" }, true],
    [new Error("anything"), true],
    [null, true],
  ])("%j → retry: %s", (error, retryable) => {
    expect(describeSmtpError(error)).toMatchObject({ ok: false, retryable });
  });

  it("never repeats the server's text, which can hold an address", () => {
    const error = Object.assign(new Error("550 alice@example.com unknown"), { code: "EENVELOPE", responseCode: 550, response: "550 alice@example.com" });
    expect(JSON.stringify(describeSmtpError(error))).not.toContain("alice");
  });
});

describe("formatUnread", () => {
  it("caps at 99+", () => expect([1, 99, 100, 5000].map(formatUnread)).toEqual(["1", "99", "99+", "99+"]));
});
