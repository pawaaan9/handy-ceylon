import "server-only";

import { channelNames, type ChannelName } from "@/features/notifications/types";

/**
 * Outside channels for notifications, read from server-only variables on
 * every call. Each channel is separate and off until its provider is named
 * and every setting it needs is present. Problems name variables, never values.
 */
export type SmtpSettings = {
  host: string;
  port: number;
  /** TLS from the first byte (465). Other ports must upgrade with STARTTLS. */
  secure: boolean;
  requireTls: boolean;
  auth: { user: string; pass: string } | null;
  from: string;
};

export type ChannelConfig = {
  channel: ChannelName;
  /** off = not requested; problem = requested but unusable; ready = messages can be sent. */
  state: "off" | "problem" | "ready";
  provider: string | null;
  problems: string[];
};

export type MessagingConfig = {
  channels: Record<ChannelName, ChannelConfig>;
  smtp: SmtpSettings | null;
  /** This site's address, for links in messages. */
  publicUrl: string | null;
  /** Lets a scheduler ask for due messages to be retried. */
  dispatchSecret: string | null;
};

const read = (name: string) => process.env[name]?.trim() || null;
const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

/** "name@example.com" or "Handy Ceylon <name@example.com>"; one address, no line breaks. */
const FROM_PATTERN = /^(?:[^<>\r\n,;"]{1,80}<[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+>|[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+)$/;
const MIN_SECRET_LENGTH = 32;

function parsePublicUrl(): { url: string | null; problem: string | null } {
  const value = read("APP_PUBLIC_URL");
  if (!value) return { url: null, problem: "Set APP_PUBLIC_URL to this site's address, so links in messages work." };
  try {
    const url = new URL(value);
    const local = isLocal(url.hostname);
    if (url.protocol === "https:" || (local && url.protocol === "http:" && process.env.NODE_ENV !== "production")) {
      return { url: url.origin, problem: null };
    }
  } catch {
    // Reported below.
  }
  return { url: null, problem: "APP_PUBLIC_URL must be this site's public https address." };
}

function readSmtp(): { settings: SmtpSettings | null; problems: string[] } {
  const problems: string[] = [];
  const host = read("SMTP_HOST");
  const user = read("SMTP_USER");
  const pass = read("SMTP_PASSWORD");
  const from = read("EMAIL_FROM");
  const port = Number(read("SMTP_PORT") ?? "587");
  if (!host) problems.push("Set SMTP_HOST to your email provider's SMTP server.");
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push("SMTP_PORT must be a port number, usually 587 or 465.");
  // A mail server on this machine (used in development) needs neither a login nor TLS.
  const local = host !== null && isLocal(host) && process.env.NODE_ENV !== "production";
  if (Boolean(user) !== Boolean(pass) || (!user && !local)) problems.push("Set SMTP_USER and SMTP_PASSWORD together.");
  if (!from) problems.push("Set EMAIL_FROM to the sender address your provider has verified.");
  else if (!FROM_PATTERN.test(from)) problems.push('EMAIL_FROM must look like "Handy Ceylon <no-reply@example.com>".');
  if (problems.length > 0) return { settings: null, problems };
  return {
    settings: {
      host: host!,
      port,
      secure: port === 465,
      requireTls: !local,
      auth: user && pass ? { user, pass } : null,
      from: from!,
    },
    problems,
  };
}

/** Channels whose providers aren't built in yet still have their own switch. */
const providerVariables: Record<ChannelName, string> = {
  email: "EMAIL_PROVIDER",
  sms: "SMS_PROVIDER",
  whatsapp: "WHATSAPP_PROVIDER",
  push: "PUSH_PROVIDER",
};
export const supportedProviders: Record<ChannelName, readonly string[]> = {
  email: ["smtp"],
  sms: [],
  whatsapp: [],
  push: [],
};

export function getMessagingConfig(): MessagingConfig {
  const site = parsePublicUrl();
  const smtp = readSmtp();
  const secret = read("CRON_SECRET");

  const channels = Object.fromEntries(
    channelNames.map((channel): [ChannelName, ChannelConfig] => {
      const variable = providerVariables[channel];
      const provider = read(variable);
      if (!provider) return [channel, { channel, state: "off", provider: null, problems: [] }];
      const problems: string[] = [];
      if (!supportedProviders[channel].includes(provider)) {
        const known = supportedProviders[channel];
        problems.push(
          known.length > 0
            ? `${variable} must be ${known.join(" or ")}, or empty.`
            : `${variable} is set, but this app has no provider for it yet. Leave it empty.`,
        );
      } else {
        if (site.problem) problems.push(site.problem);
        if (provider === "smtp") problems.push(...smtp.problems);
      }
      return [channel, { channel, state: problems.length > 0 ? "problem" : "ready", provider, problems }];
    }),
  ) as Record<ChannelName, ChannelConfig>;

  return {
    channels,
    smtp: smtp.settings,
    publicUrl: site.url,
    dispatchSecret: secret && secret.length >= MIN_SECRET_LENGTH ? secret : null,
  };
}

/** Channels that can really send right now. */
export function readyChannels(): ChannelName[] {
  const { channels } = getMessagingConfig();
  return channelNames.filter((c) => channels[c].state === "ready");
}
