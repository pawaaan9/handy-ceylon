"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from "firebase/auth";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { FormAlert } from "@/components/forms/form-alert";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { getFirebaseClient } from "@/lib/firebase/client";
import { useT } from "#i18n";

import { authErrorMessage } from "../client/errors";
import { authRoutes, safeNextPath } from "../redirects";
import { resetPasswordSchema, type ResetPasswordFormValues } from "../schemas";

type Props = { mode: string | null; oobCode: string | null; continueUrl: string | null };

const SLOW_MESSAGE = "This is taking longer than usual. Refresh the page to try again.";

/** Never leave the user on a spinner: give up waiting after 20 seconds. */
function withTimeout<T>(promise: Promise<T>, ms = 20_000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(SLOW_MESSAGE)), ms)),
  ]);
}

function messageFor(error: unknown): string {
  return error instanceof Error && error.message === SLOW_MESSAGE ? SLOW_MESSAGE : authErrorMessage(error);
}

/**
 * A code works once, so it's used once per page load. React runs effects twice
 * in development, and the second try would report a link that worked as used.
 */
const started = new Map<string, Promise<unknown>>();
function once<T>(oobCode: string, work: () => Promise<T>): Promise<T> {
  if (!started.has(oobCode)) started.set(oobCode, work());
  return started.get(oobCode) as Promise<T>;
}

/** Only same-origin continue URLs are followed. */
function sameOriginPath(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    return safeNextPath(`${parsed.pathname}${parsed.search}`);
  } catch {
    return null;
  }
}

/**
 * Custom Firebase email action handler. Every code is verified with Firebase
 * before anything is shown or changed.
 */
export function AuthActionHandler({ mode, oobCode, continueUrl }: Props) {
  const t = useT();
  if (!oobCode || !mode) {
    return <InvalidLink message={t("This link is incomplete. Please request a new one.")} />;
  }
  switch (mode) {
    case "resetPassword":
      return <ResetPassword oobCode={oobCode} />;
    case "verifyEmail":
      return <VerifyEmail oobCode={oobCode} continueUrl={continueUrl} />;
    case "recoverEmail":
      return <RecoverEmail oobCode={oobCode} />;
    default:
      return <InvalidLink message={t("This link isn't supported. Please request a new one.")} />;
  }
}

function InvalidLink({ message, verifying = false }: { message: string; verifying?: boolean }) {
  const t = useT();
  if (message === SLOW_MESSAGE) {
    return (
      <div className="space-y-5">
        <FormAlert tone="info" title={t("Still working on it")}>
          {t(message)}
        </FormAlert>
        <Button size="xl" className="w-full" onClick={() => window.location.reload()}>
          {t("Try again")}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <FormAlert tone="error" title={t("Link can't be used")}>
        {message}
      </FormAlert>
      {verifying ? (
        // Often opened a second time: that page says if the address is confirmed, or sends a new link.
        <Button asChild size="xl" className="w-full">
          <Link href={authRoutes.verifyEmail}>{t("Check my email or get a new link")}</Link>
        </Button>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild size="xl" variant="outline" className="flex-1">
            <Link href={authRoutes.forgotPassword}>{t("Reset password")}</Link>
          </Button>
          <Button asChild size="xl" className="flex-1">
            <Link href={authRoutes.login}>{t("Log in")}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

function Checking({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner aria-hidden="true" /> {label}
    </p>
  );
}

function ResetPassword({ oobCode }: { oobCode: string }) {
  const t = useT();
  const [state, setState] = useState<
    { step: "checking" } | { step: "form"; email: string } | { step: "done" } | { step: "invalid"; message: string }
  >({ step: "checking" });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
    mode: "onTouched",
  });

  useEffect(() => {
    withTimeout(verifyPasswordResetCode(getFirebaseClient().auth, oobCode))
      .then((email) => setState({ step: "form", email }))
      .catch((error) => setState({ step: "invalid", message: messageFor(error) }));
  }, [oobCode]);

  async function onSubmit(values: ResetPasswordFormValues) {
    setFormError(null);
    try {
      await confirmPasswordReset(getFirebaseClient().auth, oobCode, values.password);
      setState({ step: "done" });
    } catch (error) {
      setFormError(authErrorMessage(error));
    }
  }

  if (state.step === "checking") return <Checking label={t("Checking your reset link…")} />;
  if (state.step === "invalid") return <InvalidLink message={state.message} />;
  if (state.step === "done") {
    return (
      <div className="space-y-5">
        <FormAlert tone="success" title={t("Password updated")}>
          {t("You can now log in with your new password.")}
        </FormAlert>
        <Button asChild size="xl" className="w-full">
          <Link href={authRoutes.login}>{t("Log in")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <FieldGroup className="gap-5">
        <p className="text-sm text-muted-foreground">
          {t.rich("Choose a new password for <b>{email}</b>.", { b: (text) => <strong className="text-foreground">{text}</strong> }, { email: state.email })}
        </p>
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}
        <Controller
          control={form.control}
          name="password"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="password">{t("New password")}</FieldLabel>
              <PasswordInput
                {...field}
                id="password"
                autoComplete="new-password"
                aria-invalid={fieldState.invalid}
                aria-describedby="password-hint"
              />
              <FieldDescription id="password-hint">
                {t("At least 8 characters with uppercase, lowercase and a number.")}
              </FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="confirmPassword"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="confirmPassword">{t("Confirm new password")}</FieldLabel>
              <PasswordInput
                {...field}
                id="confirmPassword"
                autoComplete="new-password"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <SubmitButton pending={form.formState.isSubmitting} pendingLabel={t("Saving…")} className="w-full">
          {t("Save new password")}
        </SubmitButton>
      </FieldGroup>
    </form>
  );
}

function VerifyEmail({ oobCode, continueUrl }: { oobCode: string; continueUrl: string | null }) {
  const t = useT();
  const [state, setState] = useState<"checking" | "done" | { error: string }>("checking");

  useEffect(() => {
    const { auth } = getFirebaseClient();
    withTimeout(once(oobCode, () => applyActionCode(auth, oobCode)))
      .then(async () => {
        // Refresh the local user so the new verified state is visible at once.
        if (auth.currentUser) {
          await auth.currentUser.reload();
          await auth.currentUser.getIdToken(true);
        }
        setState("done");
      })
      .catch((error) => setState({ error: messageFor(error) }));
  }, [oobCode, continueUrl]);

  if (state === "checking") return <Checking label={t("Verifying your email…")} />;
  if (typeof state === "object") return <InvalidLink message={state.error} verifying />;
  // Only reached after the client-side effect, so `window` is available.
  const next = sameOriginPath(continueUrl) ?? authRoutes.verifyEmail;
  return (
    <div className="space-y-5">
      <FormAlert tone="success" title={t("Email verified")}>
        {t("Thanks — your email address is confirmed.")}
      </FormAlert>
      <Button asChild size="xl" className="w-full">
        <Link href={next}>{t("Continue")}</Link>
      </Button>
    </div>
  );
}

function RecoverEmail({ oobCode }: { oobCode: string }) {
  const t = useT();
  const [state, setState] = useState<"checking" | { email: string } | { error: string }>("checking");

  useEffect(() => {
    const { auth } = getFirebaseClient();
    once(oobCode, async () => {
      const info = await checkActionCode(auth, oobCode);
      await applyActionCode(auth, oobCode);
      return info.data.email ?? t("your previous address");
    })
      .then((email) => setState({ email }))
      .catch((error) => setState({ error: authErrorMessage(error) }));
  }, [oobCode, t]);

  if (state === "checking") return <Checking label={t("Restoring your email address…")} />;
  if ("error" in state) return <InvalidLink message={state.error} />;
  return (
    <div className="space-y-5">
      <FormAlert tone="success" title={t("Email address restored")}>
        {t("Your sign-in email has been changed back to {email}. If you didn't request the change, reset your password now.", { email: state.email })}
      </FormAlert>
      <Button asChild size="xl" className="w-full">
        <Link href={authRoutes.forgotPassword}>{t("Reset password")}</Link>
      </Button>
    </div>
  );
}
