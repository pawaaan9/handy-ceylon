"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { runFormAction } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useT } from "#i18n";

import {
  customerProfileSchema,
  type CustomerProfileFormValues,
  type CustomerProfileInput,
} from "../schemas";
import { updateCustomerProfileAction } from "../server/actions";

export function EditCustomerProfile({ defaultValues }: { defaultValues: CustomerProfileFormValues }) {
  const t = useT();
  return (
    <FormDialog
      title={t("Edit contact details")}
      trigger={
        <Button type="button" variant="outline" size="lg" aria-label={t("Edit contact details")}>
          <Pencil data-icon="inline-start" aria-hidden="true" />
          {t("Edit")}
        </Button>
      }
    >
      <CustomerProfileForm defaultValues={defaultValues} />
    </FormDialog>
  );
}

function CustomerProfileForm({ defaultValues }: { defaultValues: CustomerProfileFormValues }) {
  const t = useT();
  const router = useRouter();
  const dialog = useFormDialog();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CustomerProfileFormValues, unknown, CustomerProfileInput>({
    resolver: zodResolver(customerProfileSchema),
    defaultValues,
    mode: "onTouched",
  });

  async function onSubmit(values: CustomerProfileInput) {
    setError(null);
    const result = await runFormAction(updateCustomerProfileAction, values);
    if (!result.ok) {
      setError(result.error);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(name as keyof CustomerProfileFormValues, { message });
      }
      return;
    }
    dialog?.close();
    toast.success(t("Your profile has been saved."));
    router.refresh();
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
      <FieldGroup className="gap-5 sm:grid sm:grid-cols-2">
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
          name="phoneNumber"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="phoneNumber">{t("Mobile number")}</FieldLabel>
              <Input
                {...field}
                id="phoneNumber"
                type="tel"
                autoComplete="tel"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </FieldGroup>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={form.formState.isSubmitting}>{t("Save changes")}</FormDialogFooter>
    </form>
  );
}
