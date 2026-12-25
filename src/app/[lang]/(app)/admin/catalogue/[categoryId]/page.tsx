import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { SectionError } from "@/components/app-shell/states";
import { ActionForm } from "@/components/forms/action-form";
import { Pill } from "@/features/admin/components/admin-ui";
import { AuditList } from "@/features/admin/components/audit-list";
import { EditCategoryForm, EditServiceForm, NewServiceForm, VisibilityForm, usageText } from "@/features/admin/components/catalogue-forms";
import { Facts } from "@/features/admin/components/people-ui";
import { listAuditFor } from "@/features/admin/server/audit";
import { EvidenceForm } from "@/features/attachments/components/evidence-form";
import { requireRole } from "@/features/auth/server/dal";
import { CategoryMedia } from "@/features/catalogue/components/category-media";
import { removeCategoryImageAction, saveSubcategoryAction, setCategoryImageAction } from "@/features/catalogue/server/actions";
import { getAdminCategory, type Usage } from "@/features/catalogue/server/admin";
import { catalogueSlugSchema } from "@/features/catalogue/types";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Category") };
}

export default function AdminCategoryPage(props: PageProps<"/[lang]/admin/catalogue/[categoryId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

const NOT_USED: Usage = { openRequests: 0, activeJobs: 0 };

async function Content({ params }: PageProps<"/[lang]/admin/catalogue/[categoryId]">) {
  const t = await getT();
  const { categoryId } = await params;
  const user = await requireRole(["admin"], { from: `/admin/catalogue/${categoryId}` });
  const id = catalogueSlugSchema.safeParse(categoryId);
  const category = id.success ? await getAdminCategory(user, id.data) : null;
  if (!category) notFound();
  const history = await listAuditFor(user, [category.id, ...category.services.map((s) => s.id)]).catch((error) => {
    console.error("[admin] category history failed", error);
    return null;
  });
  const usageOf = (serviceId: string) => category.serviceUsage[serviceId] ?? NOT_USED;
  const subUsage = (subId: string) =>
    category.services
      .filter((s) => s.subcategoryId === subId)
      .map((s) => usageOf(s.id))
      .reduce((a, b) => ({ openRequests: a.openRequests + b.openRequests, activeJobs: a.activeJobs + b.activeJobs }), NOT_USED);
  const subFields = (name: string, order: number) => [
    { name: "name", label: t("Name"), defaultValue: name },
    { name: "sortOrder", label: t("Display order"), type: "number" as const, defaultValue: String(order) },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/admin/catalogue" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("All categories")}
      </Link>
      <PageHeader
        media={
          <CategoryMedia category={category} size="lg" className="border bg-card" />
        }
        title={category.name}
        description={category.description}
        actions={<Pill tone={category.active ? "green" : "grey"}>{category.active ? t("Live") : t("Hidden")}</Pill>}
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title={t("Details")}>
          <div className="space-y-5">
            <Facts
              items={[
                [t("Page address"), category.active ? <Link key="p" href={`/services/${category.id}`} className="font-medium text-primary hover:underline">{t("/services/{id}", { id: category.id })}</Link> : `/services/${category.id}`],
                [t("Search words"), category.keywords.join(", ") || t("None")],
                [t("Display order"), category.sortOrder],
                [t("In use now"), usageText(category.usage, t)],
                [t("Technicians"), t.n(category.technicians, "{n} offers this", "{n} offer this")],
              ]}
            />
            <div className="flex flex-wrap items-start gap-2">
              <EditCategoryForm category={category} />
              <VisibilityForm
                type="category"
                id={category.id}
                name={category.name}
                active={category.active}
                usage={category.usage}
                openSize="lg"
                note={t("Customers will see it with {count} live services.", { count: category.services.filter((s) => s.active).length })}
              />
            </div>
          </div>
        </Panel>

        <Panel title={t("Picture")} description={t("Shown instead of the icon on the public pages. A square photo works best.")}>
          <div className="flex flex-wrap items-start gap-2">
            <EvidenceForm
              action={setCategoryImageAction}
              uid={user.uid}
              values={{ categoryId: category.id }}
              fields={[]}
              maxFiles={1}
              photosOnly
              openLabel={category.imageURL ? t("Replace the picture") : t("Add a picture")}
              submitLabel={t("Use this picture")}
              tone="outline"
            />
            {category.imageURL ? (
              <ActionForm
                action={removeCategoryImageAction}
                values={{ categoryId: category.id }}
                openLabel={t("Remove")}
                title={t("Remove the picture")}
                submitLabel={t("Remove the picture")}
                tone="outline"
                intro={t("The icon is shown instead.")}
              />
            ) : null}
          </div>
        </Panel>
      </div>

      <Panel
        title={t("Subcategories")}
        description={t("Optional groups on the category's page. Hiding one hides its services too.")}
        action={<ActionForm
            action={saveSubcategoryAction}
            values={{ categoryId: category.id }}
            fields={subFields("", Math.max(0, ...category.subcategories.map((s) => s.sortOrder)) + 10)}
            openLabel={t("Add a subcategory")}
            submitLabel={t("Add subcategory")}
            tone="outline"
          />}
      >
        {category.subcategories.length > 0 ? (
          <ul className="divide-y text-sm">
            {category.subcategories.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2 py-3 first:pt-0">
                <span className="mr-auto flex items-center gap-2 font-medium text-foreground">
                  {s.name} <Pill tone={s.active ? "green" : "grey"}>{s.active ? t("Live") : t("Hidden")}</Pill>
                </span>
                <ActionForm
                  action={saveSubcategoryAction}
                  values={{ categoryId: category.id, subcategoryId: s.id }}
                  fields={subFields(s.name, s.sortOrder)}
                  openLabel={t("Edit")}
                  title={t("Edit {name}", { name: s.name })}
                  openSize="sm"
                  submitLabel={t("Save subcategory")}
                  tone="outline"
                />
                <VisibilityForm type="subcategory" id={s.id} name={s.name} categoryId={category.id} active={s.active} usage={subUsage(s.id)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("No subcategories yet.")}</p>
        )}
      </Panel>

      <Panel title={t("Services ({count})", { count: category.services.length })} description={t("In the order customers see them.")} action={<NewServiceForm category={category} />}>
        {category.services.length > 0 ? (
          <ul className="divide-y text-sm">
            {category.services.map((s) => {
              const group = category.subcategories.find((sub) => sub.id === s.subcategoryId);
              const reallyLive = s.active && category.active && group?.active !== false;
              return (
                <li key={s.id} className="space-y-3 py-4 first:pt-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-medium text-foreground">{s.name}</h3>
                      <p className="text-muted-foreground">{s.description}</p>
                      {s.requirements.length > 0 ? <p className="mt-1 text-muted-foreground">{t("Have ready: {requirements}", { requirements: s.requirements.join("; ") })}</p> : null}
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("{value}order {sortOrder} · {id}", { value: group ? `${group.name} · ` : "", sortOrder: s.sortOrder, id: usageText(usageOf(s.id), t) })}
                      </p>
                    </div>
                    <Pill tone={reallyLive ? "green" : "grey"}>{reallyLive ? t("Live") : s.active ? t("Hidden with its group") : t("Hidden")}</Pill>
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    <EditServiceForm category={category} service={s} />
                    <VisibilityForm type="service" id={s.id} name={s.name} active={s.active} usage={usageOf(s.id)} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("No services yet.")}</p>
        )}
      </Panel>

      <Panel title={t("History")} description={t("Changes to this category and its services.")}>
        {history === null ? <SectionError /> : <AuditList entries={history} showTarget />}
      </Panel>
    </div>
  );
}
