import { describe, expect, it } from "vitest";

import { absoluteLink, renderEmail, renderLayout } from "./email";
import { emailArt, type EmailArt } from "./email-art";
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
    expect(html).not.toContain("<img src=x");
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

describe("the shared layout", () => {
  it("says what the button opens", () => {
    const button = (link: string) => />([^<]+)<\/a>/.exec(renderEmail({ title: "News", body: "", link }, site).html)?.[1];
    expect(
      ["/customer/bookings/b1#messages-c1", "/technician/jobs/b1", "/customer/requests/r1", "/admin/payments/b1", "/customer/support/s1", "/technician/application", "/technician/settings"].map(button),
    ).toEqual(["View booking", "View job", "View request", "View payment", "View case", "View application", "Open Handy Ceylon"]);
  });

  it("carries its own picture, and loads nothing from the internet", () => {
    for (const art of Object.keys(emailArt) as EmailArt[]) {
      const { html, images } = renderLayout({ art, subject: "S", eyebrow: "E", title: "T", paragraphs: ["P"], action: null, footer: "F" });
      expect(images).toHaveLength(1);
      expect(html).toContain(`src="cid:${images[0].cid}"`);
      expect(html.match(/src="|url\(|@import|<link|<script/g)).toEqual(['src="']);
      const png = Buffer.from(images[0].base64, "base64");
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 380]);
      expect(png.length).toBeLessThan(15_000);
    }
  });

  it("escapes every part", () => {
    const x = `<b title='"'>&`;
    const { html } = renderLayout({
      art: "account", subject: x, eyebrow: x, title: x, preview: x, paragraphs: [x], action: { label: x, url: `${site}/?a=1&b="2"` }, showAddress: true,
      points: { title: x, items: [x] }, note: x, footer: x,
    });
    expect(html).not.toContain("<b ");
    expect(html).toContain("?a=1&amp;b=&quot;2&quot;");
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
