"use client";

import { MapPinPlus, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";

import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "#i18n";

import { addressValues } from "../form-values";
import type { AddressFormValues, AddressView } from "../schemas";
import { AddressForm } from "./address-form";

/** Adds an address: from the list of addresses, or while making a request. */
export function AddAddressDialog({
  defaultValues,
  label,
  tone = "default",
  onSaved,
}: {
  defaultValues: AddressFormValues;
  label?: string;
  tone?: "default" | "outline";
  /** Called with the new address instead of showing it in the list of addresses. */
  onSaved?: (addressId: string) => void;
}) {
  const t = useT();
  const router = useRouter();
  return (
    <FormDialog
      size="lg"
      title={t("Add an address")}
      description={t("Technicians use these details to reach you.")}
      trigger={
        <Button type="button" size="lg" variant={tone}>
          <MapPinPlus data-icon="inline-start" aria-hidden="true" />
          {label ?? t("Add address")}
        </Button>
      }
    >
      <AddressForm
        mode="create"
        defaultValues={defaultValues}
        onSaved={onSaved ?? (() => router.replace("/customer/addresses?status=created"))}
      />
    </FormDialog>
  );
}

export function EditAddressDialog({ address }: { address: AddressView }) {
  const t = useT();
  const router = useRouter();
  return (
    <FormDialog
      size="lg"
      title={t("Edit “{label}”", { label: address.label })}
      trigger={
        <Button type="button" variant="outline" size="lg" aria-label={t("Edit {label}", { label: address.label })}>
          <Pencil data-icon="inline-start" aria-hidden="true" />
          {t("Edit")}
        </Button>
      }
    >
      <AddressForm
        mode="edit"
        addressId={address.id}
        defaultValues={addressValues(address)}
        isDefault={address.isDefault}
        onSaved={() => router.replace("/customer/addresses?status=updated")}
      />
    </FormDialog>
  );
}
