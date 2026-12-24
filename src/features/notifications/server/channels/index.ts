import "server-only";

import type { UserRecord } from "firebase-admin/auth";

import { getMessagingConfig } from "@/config/messaging.server";

import type { ChannelName } from "../../types";
import { smtpProvider } from "./smtp";
import type { ChannelProvider } from "./types";

/** The configured provider for a channel, or null when it can't send. */
export function getChannelProvider(channel: ChannelName): ChannelProvider | null {
  const config = getMessagingConfig();
  if (config.channels[channel].state !== "ready") return null;
  if (channel === "email" && config.channels.email.provider === "smtp" && config.smtp) return smtpProvider(config.smtp);
  return null;
}

/**
 * Where to reach someone on a channel, from their sign-in record, or why
 * they can't be reached. Only a verified email is used: an unverified one may
 * belong to somebody else.
 */
export function channelAddress(channel: ChannelName, user: UserRecord | null): { to: string } | { skip: string } {
  if (!user) return { skip: "The account no longer exists." };
  if (user.disabled) return { skip: "The account is disabled." };
  if (channel === "email") {
    if (!user.email) return { skip: "No email address on the account." };
    return user.emailVerified ? { to: user.email } : { skip: "The email address isn't verified." };
  }
  if (channel === "sms" || channel === "whatsapp") {
    return user.phoneNumber ? { to: user.phoneNumber } : { skip: "No verified mobile number on the account." };
  }
  return { skip: "No device is registered for push notifications." };
}
