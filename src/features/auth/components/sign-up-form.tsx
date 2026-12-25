"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { FormAlert } from "@/components/forms/form-alert";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useT } from "#i18n";

import { authErrorMessage } from "../client/errors";
import { sendVerification } from "../client/emails";
import {
  establishServerSession,
  navigateAfterAuthChange,
  signInWithPassword,
} from "../client/session";
import { authRoutes } from "../redirects";
import { signUpSchema, type SignUpFormValues, type SignUpInput } from "../schemas";
import { signUpAction } from "../server/actions";

const fieldNames = ["fullName", "email", "phoneNumber", "password", "confirmPassword", "acceptTerms"] as const;

export function SignUpForm({ next }: { next: string | null }) {
  const t = useT();
  const [formError, setFormError] = useState<string | null>(null);
  const [stage, setStage] = useState<"idle" | "creating" | "signing-in" | "done">("idle");
  const form = useForm<SignUpFormValues, unknown, SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      fullName: "",
      email: "",
      phoneNumber: "",
      password: "",
      confirmPassword: "",
      acceptTerms: false,
    },
    mode: "onTouched",
  });

  async function onSubmit(values: SignUpInput) {
    setFormError(null);
    setStage("creating");
    const result = await signUpAction(values);
    if (!result.ok) {
      setStage("idle");
      setFormError(result.error);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        if ((fieldNames as readonly string[]).includes(name)) {
          form.setError(name as (typeof fieldNames)[number], { message });
        }
      }
      return;
    }

    // Account exists now; sign in and start the session.
    setStage("signing-in");
    const verifyPath = next
      ? `${authRoutes.verifyEmail}?next=${encodeURIComponent(next)}`
      : authRoutes.verifyEmail;
    try {
      const user = await signInWithPassword(values.email, values.password, false);
      const session = await establishServerSession(user, false, next);
      if (!session.ok) throw new Error(session.error);
      await sendVerification(user, next).catch(() => {
        // Non-fatal: the verify page offers a resend button.
      });
      setStage("done");
      navigateAfterAuthChange(verifyPath, { replace: true });
    } catch (error) {
      setStage("idle");
      setFormError(
        t("Your account was created, but we couldn't sign you in ({error}). Please log in.", { error: authErrorMessage(error) }),
      );
    }
  }

  const pending = stage !== "idle";
  const pendingLabel = stage === "creating" ? t("Creating account…") : t("Signing you in…");

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <FieldGroup className="gap-5">
        {formError ? <FormAlert tone="error">{formError}</FormAlert> : null}

        <Controller
          control={form.control}
          name="fullName"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="fullName">{t("Full name")}</FieldLabel>
              <Input {...field} id="fullName" autoComplete="name" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        <Controller
          control={form.control}
          name="email"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="email">{t("Email address")}</FieldLabel>
              <Input
                {...field}
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        <Controller
          control={form.control}
          name="phoneNumber"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="phoneNumber">{t("Mobile number")}</FieldLabel>
              <Input
                {...field}
                id="phoneNumber"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                placeholder="077 123 4567"
                aria-invalid={fieldState.invalid}
                aria-describedby="phoneNumber-hint"
              />
              <FieldDescription id="phoneNumber-hint">{t("Sri Lankan mobile number.")}</FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        <Controller
          control={form.control}
          name="password"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="password">{t("Password")}</FieldLabel>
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
              <FieldLabel htmlFor="confirmPassword">{t("Confirm password")}</FieldLabel>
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

        <Controller
          control={form.control}
          name="acceptTerms"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <div className="flex items-start gap-3">
                <Checkbox
                  id="acceptTerms"
                  className="mt-0.5"
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                  onBlur={field.onBlur}
                  aria-invalid={fieldState.invalid}
                />
                <FieldLabel htmlFor="acceptTerms" className="leading-relaxed font-normal">
                  <span>
                    {t.rich("I agree to the <a>Terms of Service</a> and <a2>Privacy Policy</a2>.", { a: (text) => <Link href="/terms" target="_blank" className="font-medium text-primary hover:underline">{text}</Link>, a2: (text) => <Link href="/privacy" target="_blank" className="font-medium text-primary hover:underline">{text}</Link> })}
                  </span>
                </FieldLabel>
              </div>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        <SubmitButton pending={pending} pendingLabel={pendingLabel} className="w-full">
          {t("Create account")}
        </SubmitButton>
      </FieldGroup>
    </form>
  );
}
