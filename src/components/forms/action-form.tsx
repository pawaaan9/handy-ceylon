"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";

export type ActionField = {
  name: string;
  label: string;
  type?: "text" | "rupees" | "textarea" | "select";
  description?: string;
  defaultValue?: string;
  options?: { value: string; label: string }[];
};

/**
 * A small form behind a button, for actions that need a confirmation, reason,
 * amount or reference. The server validates everything again. One submission key is
 * kept per opening, so a double-click or retry can't act twice.
 */
export function ActionForm({
  action,
  values = {},
  fields = [],
  openLabel,
  submitLabel,
  intro,
  tone = "default",
}: {
  action: (values: unknown) => Promise<ActionResult>;
  /** Fixed values sent with the form. */
  values?: Record<string, string | number | boolean>;
  fields?: ActionField[];
  openLabel: string;
  submitLabel: string;
  intro?: React.ReactNode;
  tone?: "default" | "destructive" | "outline";
}) {
  const router = useRouter();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [submissionKey, setSubmissionKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = Object.fromEntries(new FormData(event.currentTarget));
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await action({ ...entered, ...values, submissionKey }).catch(() => ({
        ok: false as const,
        error: "We couldn't reach Handy Ceylon. Check your connection and try again.",
        fieldErrors: undefined,
      }));
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
      } else {
        setSubmissionKey(null);
      }
      router.refresh();
    });
  }

  if (!submissionKey) {
    return (
      <Button type="button" size="lg" variant={tone === "default" ? "default" : "outline"} onClick={() => setSubmissionKey(crypto.randomUUID())}>
        {openLabel}
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="w-full space-y-3 rounded-lg border p-4" noValidate>
      {intro ? <div className="text-sm text-muted-foreground">{intro}</div> : null}
      {fields.map((f) => {
        const id = `${formId}-${f.name}`;
        const invalid = Boolean(fieldErrors[f.name]);
        const common = { id, name: f.name, defaultValue: f.defaultValue, "aria-invalid": invalid };
        return (
          <Field key={f.name} data-invalid={invalid}>
            <FieldLabel htmlFor={id}>{f.label}</FieldLabel>
            {f.type === "textarea" ? (
              <Textarea {...common} rows={3} maxLength={500} />
            ) : f.type === "select" ? (
              <NativeSelect {...common}>
                {f.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            ) : (
              <Input {...common} type="text" inputMode={f.type === "rupees" ? "numeric" : undefined} autoComplete="off" />
            )}
            {f.description ? <FieldDescription>{f.description}</FieldDescription> : null}
            {invalid ? <FieldError>{fieldErrors[f.name]}</FieldError> : null}
          </Field>
        );
      })}
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" variant={tone === "destructive" ? "destructive" : "default"} disabled={pending}>
          {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
          {submitLabel}
        </Button>
        <Button type="button" size="lg" variant="ghost" disabled={pending} onClick={() => setSubmissionKey(null)}>
          Close
        </Button>
      </div>
    </form>
  );
}
