"use client";

import { Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SwitchRow } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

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

type ActionFormProps = {
  action: (values: unknown) => Promise<ActionResult>;
  /** Fixed values sent with the form. */
  values?: Record<string, string | number | boolean>;
  fields?: ActionField[];
  submitLabel: string;
  tone?: "default" | "destructive" | "outline";
};

/**
 * A button that opens a small form in a pop-up, for actions that need a
 * confirmation, reason, amount or reference. The server validates everything
 * again. One submission key is kept per opening, so a double-click or retry
 * can't act twice.
 */
export function ActionForm({
  openLabel,
  openSize = "lg",
  openIcon,
  title = openLabel,
  intro,
  ...form
}: ActionFormProps & {
  openLabel: string;
  openSize?: "sm" | "lg";
  openIcon?: React.ReactNode;
  /** Heading of the pop-up, when the button's own words don't say enough. */
  title?: string;
  intro?: React.ReactNode;
}) {
  return (
    <FormDialog
      title={title}
      description={intro}
      trigger={
        <Button
          type="button"
          size={openSize}
          variant={(form.tone ?? "default") === "default" ? "default" : "outline"}
          // Tells several "Edit" buttons on one page apart.
          aria-label={title !== openLabel && title.startsWith(openLabel) ? title : undefined}
        >
          {openIcon}
          {openLabel}
        </Button>
      }
    >
      <ActionFormBody {...form} />
    </FormDialog>
  );
}

function ActionFormBody({ action, values = {}, fields = [], submitLabel, tone }: ActionFormProps) {
  const router = useRouter();
  const dialog = useFormDialog();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [submissionKey] = useState(() => crypto.randomUUID());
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
        dialog?.refreshOnClose();
        return;
      }
      dialog?.close();
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <ActionFields formId={formId} fields={fields} errors={fieldErrors} />
      {error && !Object.values(fieldErrors).includes(error) ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending} destructive={tone === "destructive"}>
        {submitLabel}
      </FormDialogFooter>
    </form>
  );
}

/** The inputs of an action form, each with its own error. Fields can be written in English: they are translated here. */
export function ActionFields({ formId, fields, errors }: { formId: string; fields: ActionField[]; errors: Record<string, string> }) {
  const t = useT();
  return fields.map((f) => {
    const id = `${formId}-${f.name}`;
    const invalid = Boolean(errors[f.name]);
    const common = { id, name: f.name, defaultValue: f.defaultValue, "aria-invalid": invalid };
    if (f.type === "rating") return <RatingField key={f.name} id={id} field={f} error={errors[f.name]} />;
    if (f.type === "checkbox") {
      return (
        <div key={f.name} className="space-y-1.5">
          <SwitchRow id={id} name={f.name} value="yes" aria-invalid={invalid} label={t(f.label)} />
          {invalid ? <FieldError>{errors[f.name]}</FieldError> : null}
        </div>
      );
    }
    return (
      <Field key={f.name} data-invalid={invalid}>
        <FieldLabel htmlFor={id}>{t(f.label)}</FieldLabel>
        {f.type === "textarea" ? (
          <Textarea {...common} rows={f.rows ?? 3} maxLength={f.maxLength ?? 500} placeholder={f.placeholder && t(f.placeholder)} />
        ) : f.type === "select" ? (
          <NativeSelect {...common}>
            {f.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <Input {...common} type="text" inputMode={f.type === "rupees" || f.type === "number" ? "numeric" : undefined} autoComplete="off" placeholder={f.placeholder && t(f.placeholder)} />
        )}
        {f.description ? <FieldDescription>{t(f.description)}</FieldDescription> : null}
        {invalid ? <FieldError>{errors[f.name]}</FieldError> : null}
      </Field>
    );
  });
}

/** One to five stars as ordinary radio buttons, so the keyboard and screen readers work as usual. */
function RatingField({ id, field, error }: { id: string; field: ActionField; error?: string }) {
  const t = useT();
  const [value, setValue] = useState(field.defaultValue ?? "");
  const options = field.options ?? [];
  const chosen = options.findIndex((o) => o.value === value);
  return (
    <fieldset aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-sm font-medium">{t(field.label)}</legend>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {options.map((o, i) => (
          <label
            key={o.value}
            className="cursor-pointer rounded-md p-1 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
            title={t(o.label)}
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
              {t("{value} out of {most}: {meaning}", { value: o.value, most: options.length, meaning: t(o.label) })}
            </span>
          </label>
        ))}
        <span className="ml-2 text-sm text-muted-foreground" aria-hidden="true">
          {chosen >= 0 ? t(options[chosen].label) : ""}
        </span>
      </div>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </fieldset>
  );
}
