import { describe, expect, it } from "vitest";

import { greetingName, renderPasswordResetEmail, renderVerificationEmail } from "./email";
import { accountLink } from "./server/account-emails";

describe("greetingName", () => {
  it.each([
    ["Pawan Dhanapala", "Pawan"],
    ["  நிமல் பெரேரா", "நிமல்"],
    ["සුනිල්", "සුනිල්"],
    ["Anne-Marie O’Neil", "Anne-Marie"],
    // Someone can sign up with another person's address, so a "name" can't carry a message.
    ["evil.example/win", null],
    ["https://evil.example", null],
    ["www.evil.example click", null],
    ["You've-won!!", null],
    ["a".repeat(31), null],
    ["", null],
    [null, null],
  ])("%j → %j", (name, expected) => expect(greetingName(name)).toBe(expected));
});

describe("account emails", () => {
  const url = "https://handy.example/auth/action?mode=verifyEmail&oobCode=abc";

  it("put the link in the button, as an address to copy, and in the plain text", () => {
    for (const { html, text } of [renderVerificationEmail("Pawan", url), renderPasswordResetEmail("Pawan", url)]) {
      expect(html).toContain(`href="${url.replace(/&/g, "&amp;")}"`);
      expect(html.split("oobCode=abc")).toHaveLength(3);
      expect(text).toContain(url);
      expect(text).toContain("Hi Pawan,");
    }
  });

  it("don't repeat a name that isn't one", () => {
    const { html, text } = renderVerificationEmail("evil.example/win now", url);
    expect(html + text).not.toContain("evil");
    expect(text).toContain("Hello,");
  });
});

describe("accountLink", () => {
  const firebase = "https://demo.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=a_B-1&apiKey=key&lang=en";

  it("goes to this site's own page with only the one-time code", () => {
    expect(accountLink(firebase, "https://handy.example", "resetPassword")).toBe("https://handy.example/auth/action?mode=resetPassword&oobCode=a_B-1");
    const url = new URL(accountLink(firebase, "https://handy.example", "verifyEmail", "/verify-email?next=%2Ftechnician%2Fregister"));
    expect(url.searchParams.get("continueUrl")).toBe("https://handy.example/verify-email?next=%2Ftechnician%2Fregister");
  });

  it("refuses a link without a code", () => {
    expect(() => accountLink("https://demo.firebaseapp.com/?mode=verifyEmail", "https://handy.example", "verifyEmail")).toThrow();
  });
});
