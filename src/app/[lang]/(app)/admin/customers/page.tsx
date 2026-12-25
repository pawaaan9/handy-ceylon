import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { SearchForm } from "@/features/admin/components/search-form";
import { parseSearch } from "@/features/admin/filters";
import { adminLinks } from "@/features/admin/links";
import { countCustomers, customerFilters, listCustomersPage } from "@/features/admin/server/people";
import { requireRole } from "@/features/auth/server/dal";
import { formatDate } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Customers") };
}

export default function AdminCustomersPage(props: PageProps<"/[lang]/admin/customers">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/admin/customers">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/customers" });
  const params = await searchParams;
  const filter = customerFilters.find((f) => f === params.status) ?? "all";
  const search = parseSearch(params);
  const page = parsePageRequest(params);
  const [result, counts] = await Promise.all([
    listCustomersPage(user, { status: filter, ...search }, page).catch((error) => {
      console.error("[admin] customer list failed", error);
      return null;
    }),
    countCustomers(user).catch(() => null),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title={t("Customers")} description={t("Everyone who has signed up, newest first.")}>
        <FilterChips
          label={t("Filter customers")}
          basePath="/admin/customers"
          params={params}
          param="status"
          current={filter}
          options={customerFilters.map((f) => ({
            value: f,
            label: f === "all" ? t("All") : f === "active" ? t("Active") : t("Inactive"),
            count: counts?.[f],
          }))}
        />
      </PageHeader>
      <SearchForm
        action="/admin/customers"
        label={t("Search customers")}
        placeholder={t("Name, full email or mobile number")}
        value={search.rawQ}
        keep={{ status: filter === "all" ? null : filter }}
      />
      {result === null ? (
        <SectionError>{t("We couldn't load customers. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Customers")}
            columns={[{ label: t("Customer") }, { label: t("Phone") }, { label: t("Address saved") }, { label: t("Account") }, { label: t("Joined") }]}
            rows={result.items.map((c) => ({
              key: c.uid,
              href: adminLinks.customer(c.uid),
              cells: [
                <Stack key="n" main={c.displayName} sub={c.contact.email ?? t("Mobile sign-in")} />,
                c.contact.phoneNumber ?? "—",
                c.hasDefaultAddress ? t("Yes") : <span key="a" className="text-muted-foreground">{t("Not yet")}</span>,
                <Pill key="s" tone={c.active ? "green" : "red"}>{c.active ? t("Active") : t("Inactive")}</Pill>,
                c.createdAt ? formatDate(c.createdAt, t.locale) : "—",
              ],
            }))}
            empty={{
              title: t("No customers found"),
              description: result.partial ? t("None in this stretch. Use “Keep looking” below to search further.") : search.q ? t("Try a full email address or mobile number, or clear the search.") : t("New sign-ups appear here."),
            }}
          />
          <Pager basePath="/admin/customers" params={params} page={page} result={result} noun={t("customers")} />
        </>
      )}
    </div>
  );
}
