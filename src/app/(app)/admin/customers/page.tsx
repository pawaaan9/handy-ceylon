import type { Metadata } from "next";
import { Suspense } from "react";

import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { countCustomers, customerFilters, listCustomersPage } from "@/features/admin/server/queries";
import { requireRole } from "@/features/auth/server/dal";
import { formatDate, formatLocalMobile } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Customers" };

export default function AdminCustomersPage(props: PageProps<"/admin/customers">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/customers">) {
  const user = await requireRole(["admin"], { from: "/admin/customers" });
  const params = await searchParams;
  const filter = customerFilters.find((f) => f === params.status) ?? "all";
  const page = parsePageRequest(params);
  const [result, counts] = await Promise.all([
    listCustomersPage(user, filter, page).catch((error) => {
      console.error("[admin] customer list failed", error);
      return null;
    }),
    countCustomers(user).catch(() => null),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Customers" description="Everyone who has signed up, newest first." />
      <FilterChips
        label="Filter customers"
        basePath="/admin/customers"
        params={params}
        param="status"
        current={filter}
        options={customerFilters.map((f) => ({
          value: f,
          label: f === "all" ? "All" : f[0].toUpperCase() + f.slice(1),
          count: counts?.[f],
        }))}
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load customers. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Customers"
            columns={[{ label: "Customer" }, { label: "Phone" }, { label: "Address saved" }, { label: "Account" }, { label: "Joined" }]}
            rows={result.items.map((c) => ({
              key: c.uid,
              cells: [
                <Stack key="n" main={c.displayName} sub={c.email ?? "Mobile sign-in"} />,
                c.phoneNumber ? formatLocalMobile(c.phoneNumber) : "—",
                c.hasDefaultAddress ? "Yes" : <span key="a" className="text-muted-foreground">Not yet</span>,
                <Pill key="s" tone={c.accountStatus === "active" ? "green" : "red"}>{c.accountStatus}</Pill>,
                c.createdAt ? formatDate(c.createdAt) : "—",
              ],
            }))}
            empty={{
              title: "No customers found",
              description: result.partial ? "None in this stretch. Use “Keep looking” below to search further." : "New sign-ups appear here.",
            }}
          />
          <Pager basePath="/admin/customers" params={params} page={page} result={result} noun="customers" />
        </>
      )}
    </div>
  );
}
