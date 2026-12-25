"use client";

import { MailCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useT } from "#i18n";

import { authErrorMessage } from "../client/errors";
import { sendVerification } from "../client/emails";
import { useClientAuth } from "./firebase-auth-provider";

export function VerifyEmailPanel({ email, next }: { email: string; next: string | null }) {
  const t = useT();
  const router = useRouter();
  const clientAuth = useClientAuth();
  const [busy, setBusy] = useState<"resend" | "check" | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const ready = clientAuth.status === "ready";

  async function resend() {
    if (clientAuth.status !== "ready") return;
    setBusy("resend");
    setMessage(null);
    try {
      const result = await sendVerification(clientAuth.user, next);
      setMessage(
        result.ok
          ? { tone: "success", text: t("We've sent a new verification link to {email}.", { email }) }
          : { tone: "error", text: result.error },
      );
    } catch (error) {
      setMessage({ tone: "error", text: authErrorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  async function check() {
    if (clientAuth.status !== "ready") return;
    setBusy("check");
    setMessage(null);
    try {
      await clientAuth.user.reload();
      if (clientAuth.user.emailVerified) {
        await clientAuth.user.getIdToken(true);
        // The server re-checks Firebase Auth directly; refresh to show the result.
        router.refresh();
      } else {
        setMessage({
          tone: "info",
          text: t("We haven't received your confirmation yet. Open the link in the email, then try again."),
        });
      }
    } catch (error) {
      setMessage({ tone: "error", text: authErrorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex gap-3 rounded-md border bg-muted/50 p-4 text-sm">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="leading-relaxed text-muted-foreground">
          {t.rich("We sent a verification link to <b>{email}</b>. Open it on any device, then come back here.", { b: (text) => <strong className="text-foreground">{text}</strong> }, { email })}
        </p>
      </div>
      {clientAuth.status === "error" ? <FormAlert tone="error">{clientAuth.message}</FormAlert> : null}
      {message ? <FormAlert tone={message.tone}>{message.text}</FormAlert> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button size="xl" className="flex-1" onClick={check} disabled={!ready || busy !== null}>
          {busy === "check" ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
          {t("I've verified my email")}
        </Button>
        <Button size="xl" variant="outline" className="flex-1" onClick={resend} disabled={!ready || busy !== null}>
          {busy === "resend" ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
          {t("Resend email")}
        </Button>
      </div>
    </div>
  );
}
