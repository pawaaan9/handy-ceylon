import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMessagingConfig, readyChannels } from "./messaging.server";

const settings = {
  EMAIL_PROVIDER: "smtp",
  SMTP_HOST: "smtp.example.com",
  SMTP_PORT: "",
  SMTP_USER: "user",
  SMTP_PASSWORD: "hunter2-secret",
  EMAIL_FROM: "Handy Ceylon <no-reply@example.com>",
  APP_PUBLIC_URL: "https://www.example.com/some/path",
  CRON_SECRET: "",
  SMS_PROVIDER: "",
  WHATSAPP_PROVIDER: "",
  PUSH_PROVIDER: "",
};
const set = (values: Record<string, string>) => {
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
};
beforeEach(() => set(settings));
afterEach(() => vi.unstubAllEnvs());

describe("getMessagingConfig", () => {
  it("is all off by default", () => {
    set({ ...Object.fromEntries(Object.keys(settings).map((k) => [k, ""])) });
    const { channels, smtp } = getMessagingConfig();
    expect(Object.values(channels).map((c) => c.state)).toEqual(["off", "off", "off", "off"]);
    expect(Object.values(channels).flatMap((c) => c.problems)).toEqual([]);
    expect(smtp).toBeNull();
    expect(readyChannels()).toEqual([]);
  });

  it("turns email on when every setting is there", () => {
    const config = getMessagingConfig();
    expect(readyChannels()).toEqual(["email"]);
    expect(config.smtp).toMatchObject({ port: 587, secure: false, requireTls: true });
    expect(config.publicUrl).toBe("https://www.example.com");
    set({ SMTP_PORT: "465" });
    expect(getMessagingConfig().smtp).toMatchObject({ port: 465, secure: true });
  });

  it.each([
    [{ SMTP_HOST: "" }, "SMTP_HOST"],
    [{ SMTP_USER: "" }, "SMTP_USER"],
    [{ SMTP_USER: "", SMTP_PASSWORD: "" }, "SMTP_USER"],
    [{ SMTP_PORT: "mail" }, "SMTP_PORT"],
    [{ EMAIL_FROM: "" }, "EMAIL_FROM"],
    [{ EMAIL_FROM: "a@example.com, b@example.com" }, "EMAIL_FROM"],
    [{ EMAIL_FROM: "Handy\r\nBcc: x@example.com <a@example.com>" }, "EMAIL_FROM"],
    [{ APP_PUBLIC_URL: "" }, "APP_PUBLIC_URL"],
    [{ APP_PUBLIC_URL: "http://www.example.com" }, "APP_PUBLIC_URL"],
    [{ EMAIL_PROVIDER: "sendgrid" }, "EMAIL_PROVIDER"],
  ])("stays off with %j, and names the setting without its value", (change, name) => {
    set(change as unknown as Record<string, string>);
    const { email } = getMessagingConfig().channels;
    expect(email.state).toBe("problem");
    expect(email.problems.join(" ")).toContain(name);
    expect(email.problems.join(" ")).not.toContain("hunter2");
    expect(readyChannels()).toEqual([]);
  });

  it("allows a mail server without TLS or login only on this machine and only in development", () => {
    set({ SMTP_HOST: "127.0.0.1", SMTP_USER: "", SMTP_PASSWORD: "", APP_PUBLIC_URL: "http://localhost:3000" });
    expect(readyChannels()).toEqual(["email"]);
    expect(getMessagingConfig().smtp).toMatchObject({ requireTls: false, auth: null });
    vi.stubEnv("NODE_ENV", "production");
    expect(readyChannels()).toEqual([]);
  });

  it("keeps the other channels separate and honest about having no provider", () => {
    set({ SMS_PROVIDER: "twilio" });
    const { channels } = getMessagingConfig();
    expect(channels.sms).toMatchObject({ state: "problem", problems: [expect.stringContaining("no provider")] });
    expect(channels.whatsapp.state).toBe("off");
    expect(readyChannels()).toEqual(["email"]);
  });

  it("ignores a scheduler secret that is too short to be safe", () => {
    set({ CRON_SECRET: "x".repeat(31) });
    expect(getMessagingConfig().dispatchSecret).toBeNull();
    set({ CRON_SECRET: "x".repeat(32) });
    expect(getMessagingConfig().dispatchSecret).toBe("x".repeat(32));
  });
});
