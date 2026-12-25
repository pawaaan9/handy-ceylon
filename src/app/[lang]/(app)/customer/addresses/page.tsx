import { MapPinned } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { AddressCard } from "@/features/addresses/components/address-card";
import { AddAddressDialog } from "@/features/addresses/components/address-dialog";
import { newAddressValues } from "@/features/addresses/form-values";
import { MAX_ADDRESSES } from "@/features/addresses/schemas";
import { listAddresses } from "@/features/addresses/server/repository";
import { requireRole } from "@/features/auth/server/dal";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Saved addresses") };
}

const messages: Record<string, string> = {
  created: "Address saved.",
  updated: "Address updated.",
  deleted: "Address deleted.",
  default: "Default address updated.",
};

export default function AddressesPage(props: PageProps<"/[lang]/customer/addresses">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AddressesPageContent {...props} />
    </Suspense>
  );
}

async function AddressesPageContent({ searchParams }: PageProps<"/[lang]/customer/addresses">) {
  const t = await getT();
  const user = await requireRole(["customer"], { from: "/customer/addresses" });
  const [addresses, { status }] = await Promise.all([listAddresses(user.uid), searchParams]);
  const message = typeof status === "string" ? messages[status] : undefined;
  const atLimit = addresses.length >= MAX_ADDRESSES;

  const addButton = <AddAddressDialog defaultValues={newAddressValues(user, addresses.length === 0 ? t("Home") : "")} />;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title={t("Saved addresses")}
        description={t("Where technicians come to work. Your default address is pre-selected when you book.")}
        actions={addresses.length > 0 && !atLimit ? addButton : undefined}
      />
      {message ? <FormAlert tone="success">{message}</FormAlert> : null}
      {atLimit ? (
        <FormAlert tone="info">
          {t("You've saved the maximum of {MAX_ADDRESSES} addresses. Delete one to add another.", { MAX_ADDRESSES })}
        </FormAlert>
      ) : null}

      {addresses.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed bg-card px-6 py-16 text-center">
          <span className="flex size-12 items-center justify-center rounded-md bg-brand-soft text-primary">
            <MapPinned className="size-6" aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-foreground">{t("No saved addresses yet")}</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {t("Add your home or office so booking a technician takes seconds.")}
          </p>
          <div className="mt-6">{addButton}</div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {addresses.map((address) => (
            <AddressCard key={address.id} address={address} />
          ))}
        </div>
      )}
    </div>
  );
}
