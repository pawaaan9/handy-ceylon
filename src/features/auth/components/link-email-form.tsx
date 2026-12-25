"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { EmailAuthProvider, linkWithCredential } from "firebase/auth";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { FormAlert } from "@/components/forms/form-alert";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useT } from "#i18n";

import { authErrorMessage } from "../client/errors";
import { sendVerification } from "../client/emails";
import { linkEmailSchema, type LinkEmailFormValues } from "../schemas";
import { syncLinkedEmailAction } from "../server/actions";
import { useClientAuth } from "./firebase-auth-provider";

/**
 * Adds email + password sign-in to a mobile-only account (Firebase account
 * linking), then sends a verification email. The server copies the email
 * from Firebase Auth — never from this form.
 */
export function LinkEmailForm({ returnTo }: { returnTo?: string }) {
  const t = useT();
  const router = useRouter();
  const clientAuth = useClientAuth();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ email: string; sent: boolean } | null>(null);
  const form = useForm<LinkEmailFormValues>({
    resolver: zodResolver(linkEmailSchema),
    defaultValues: { email: "", password: "", confirmPassword: "" },
    mode: "onTouched",
  });

  async function onSubmit(values: LinkEmailFormValues) {
    if (clientAuth.status !== "ready") return;
    setError(null);
    try {
      const email = values.email.trim().toLowerCase();
      const credential = EmailAuthProvider.credential(email, values.password);
      const { user } = await linkWithCredential(clientAuth.user, credential);
      const sent = await sendVerification(user, returnTo).then(
        (result) => result.ok,
        () => false,
      );
      const synced = await syncLinkedEmailAction();
      if (!synced.ok) throw new Error(synced.error);
      setDone({ email, sent });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error && !(e as { code?: string }).code ? e.message : authErrorMessage(e));
    }
  }

  if (done) {
    return (
      <FormAlert tone="success" title={t("Email added")}>
        {done.sent
          ? t("We sent a verification link to {email}. Open it to finish, then refresh this page.", { email: done.email })
          : t("We couldn't send a verification link to {email} yet. Refresh this page, then choose Resend email.", { email: done.email })}
      </FormAlert>
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <FieldGroup className="gap-5">
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
        {clientAuth.status === "error" ? <FormAlert tone="error">{clientAuth.message}</FormAlert> : null}
        <Controller
          control={form.control}
          name="email"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="link-email">{t("Email address")}</FieldLabel>
              <Input {...field} id="link-email" type="email" autoComplete="email" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="password"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="link-password">{t("Create a password")}</FieldLabel>
              <PasswordInput {...field} id="link-password" autoComplete="new-password" aria-invalid={fieldState.invalid} />
              <FieldDescription>{t("Lets you log in with email too. At least 8 characters with upper- and lowercase and a number.")}</FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="confirmPassword"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="link-confirm">{t("Confirm password")}</FieldLabel>
              <PasswordInput {...field} id="link-confirm" autoComplete="new-password" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <SubmitButton
          pending={form.formState.isSubmitting}
          pendingLabel={t("Adding email…")}
          disabled={clientAuth.status !== "ready"}
          className="w-full sm:w-auto"
        >
          {t("Add email")}
        </SubmitButton>
      </FieldGroup>
    </form>
  );
}
