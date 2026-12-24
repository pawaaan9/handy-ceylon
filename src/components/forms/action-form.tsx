"use client";

import { Star } from "lucide-react";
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
import { cn } from "@/lib/utils";

export type ActionField = {
  name: string;
  label: string;
  type?: "text" | "rupees" | "number" | "textarea" | "select" | "rating" | "checkbox";
  description?: string;
  defaultValue?: string;
  placeholder?: string;
  /** Longest text accepted, for textareas. */
  maxLength?: number;
  rows?: number;
  /** Choices of a select, or the meaning of each star of a rating. */
  options?: { value: string; label: string }[];
};

/** Turns an action that throws (no connection) into a normal failed result. */
export async function runFormAction<T>(action: (values: unknown) => Promise<ActionResult<T>>, values: unknown): Promise<ActionResult<T>> {
  return action(values).catch(() => ({
    ok: false as const,
    error: "We couldn't reach Handy Ceylon. Check your connection and try again.",
  }));
}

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
  openSize = "lg",
  submitLabel,
  intro,
  tone = "default",
}: {
  action: (values: unknown) => Promise<ActionResult>;
  /** Fixed values sent with the form. */
  values?: Record<string, string | number | boolean>;
  fields?: ActionField[];
  openLabel: string;
  openSize?: "sm" | "lg";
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
      const result = await runFormAction(action, { ...entered, ...values, submissionKey });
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
      <Button type="button" size={openSize} variant={tone === "default" ? "default" : "outline"} onClick={() => setSubmissionKey(crypto.randomUUID())}>
        {openLabel}
      </Button>
    );
  }
  return (
    <form onSubmit={submit} className="w-full space-y-3 rounded-lg border p-4" noValidate>
      {intro ? <div className="text-sm text-muted-foreground">{intro}</div> : null}
      <ActionFields formId={formId} fields={fields} errors={fieldErrors} />
      {error && !Object.values(fieldErrors).includes(error) ? <FormAlert tone="error">{error}</FormAlert> : null}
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

/** The inputs of an action form, each with its own error. */
export function ActionFields({ formId, fields, errors }: { formId: string; fields: ActionField[]; errors: Record<string, string> }) {
  return fields.map((f) => {
    const id = `${formId}-${f.name}`;
    const invalid = Boolean(errors[f.name]);
    const common = { id, name: f.name, defaultValue: f.defaultValue, "aria-invalid": invalid };
    if (f.type === "rating") return <RatingField key={f.name} id={id} field={f} error={errors[f.name]} />;
    if (f.type === "checkbox") {
      return (
        <div key={f.name}>
          <label htmlFor={id} className="flex items-start gap-2.5 text-sm text-foreground">
            <input id={id} type="checkbox" name={f.name} value="yes" aria-invalid={invalid} className="mt-0.5 size-4 shrink-0 accent-primary" />
            {f.label}
          </label>
          {invalid ? <FieldError>{errors[f.name]}</FieldError> : null}
        </div>
      );
    }
    return (
      <Field key={f.name} data-invalid={invalid}>
        <FieldLabel htmlFor={id}>{f.label}</FieldLabel>
        {f.type === "textarea" ? (
          <Textarea {...common} rows={f.rows ?? 3} maxLength={f.maxLength ?? 500} placeholder={f.placeholder} />
        ) : f.type === "select" ? (
          <NativeSelect {...common}>
            {f.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <Input {...common} type="text" inputMode={f.type === "rupees" || f.type === "number" ? "numeric" : undefined} autoComplete="off" placeholder={f.placeholder} />
        )}
        {f.description ? <FieldDescription>{f.description}</FieldDescription> : null}
        {invalid ? <FieldError>{errors[f.name]}</FieldError> : null}
      </Field>
    );
  });
}

/** One to five stars as ordinary radio buttons, so the keyboard and screen readers work as usual. */
function RatingField({ id, field, error }: { id: string; field: ActionField; error?: string }) {
  const [value, setValue] = useState(field.defaultValue ?? "");
  const options = field.options ?? [];
  const chosen = options.findIndex((o) => o.value === value);
  return (
    <fieldset aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-sm font-medium">{field.label}</legend>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {options.map((o, i) => (
          <label
            key={o.value}
            className="cursor-pointer rounded-md p-1 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            title={o.label}
          >
            <input
              type="radio"
              name={field.name}
              value={o.value}
              checked={value === o.value}
              onChange={() => setValue(o.value)}
              className="sr-only"
            />
            <Star className={cn("size-8", i <= chosen ? "fill-clay text-clay" : "text-muted-foreground/50")} aria-hidden="true" />
            <span className="sr-only">
              {o.value} out of {options.length}: {o.label}
            </span>
          </label>
        ))}
        <span className="ml-2 text-sm text-muted-foreground" aria-hidden="true">
          {chosen >= 0 ? options[chosen].label : ""}
        </span>
      </div>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}
