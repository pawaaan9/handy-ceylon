import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { AdminTable, Pill, Stack } from "@/features/admin/components/admin-ui";
import { NewCategoryForm } from "@/features/admin/components/catalogue-forms";
import { RefreshCatalogueButton } from "@/features/admin/components/refresh-catalogue-button";
import { adminLinks } from "@/features/admin/links";
import { requireRole } from "@/features/auth/server/dal";
import { loadFullCatalogue } from "@/features/catalogue/server/admin";

export const metadata: Metadata = { title: "Service catalogue" };

export default function AdminCataloguePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const user = await requireRole(["admin"], { from: "/admin/catalogue" });
  const categories = await loadFullCatalogue(user).catch((error) => {
    console.error("[admin] catalogue load failed", error);
    return null;
  });
  const live = categories?.filter((c) => c.active) ?? [];
  const liveServices = live.reduce((n, c) => n + c.services.filter((s) => s.active).length, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Service catalogue"
        description={
          categories
            ? `${live.length} of ${categories.length} categories and ${liveServices} services are live. Changes made here show on the public pages straight away.`
            : "Categories and services customers can choose."
        }
        actions={categories ? <NewCategoryForm nextOrder={Math.max(0, ...categories.map((c) => c.sortOrder)) + 10} /> : undefined}
      />
      {categories === null ? (
        <FormAlert tone="error">The catalogue couldn&apos;t be read from Firestore. Check the database exists and try again.</FormAlert>
      ) : (
        <>
          <AdminTable
            caption="Categories"
            columns={[{ label: "Category" }, { label: "Services" }, { label: "Order", className: "text-right" }, { label: "Customers see it" }]}
            rows={categories.map((c) => ({
              key: c.id,
              href: adminLinks.category(c.id),
              cells: [
                <Stack key="n" main={c.name} sub={c.description} />,
                `${c.services.filter((s) => s.active).length} live of ${c.services.length}`,
                <span key="o" className="tabular-nums">{c.sortOrder}</span>,
                <Pill key="s" tone={c.active ? "green" : "grey"}>{c.active ? "Live" : "Hidden"}</Pill>,
              ],
            }))}
            empty={{ title: "The catalogue is empty", description: "Create a category here, or load the starting catalogue with npm run seed:catalogue." }}
          />
          <Panel title="After running the seed script" description="The script changes the database directly, so the public pages can lag up to 15 minutes. It leaves everything edited here alone.">
            <RefreshCatalogueButton />
          </Panel>
        </>
      )}
    </div>
  );
}
