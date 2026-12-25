import { ActionForm, type ActionField } from "@/components/forms/action-form";
import { categoryIconLabels, categoryIconNames } from "@/features/catalogue/icons";
import {
  createCategoryAction,
  createServiceAction,
  setCatalogueActiveAction,
  updateCategoryAction,
  updateServiceAction,
} from "@/features/catalogue/server/actions";
import type { AdminCategory, AdminService, Usage } from "@/features/catalogue/server/admin";
import type { Translator } from "@/i18n/translate";
import { useT } from "#i18n";

export const usageText = (u: Usage, t: Translator) =>
  `${t.n(u.openRequests, "{n} open request", "{n} open requests")}, ${t.n(u.activeJobs, "{n} job in progress", "{n} jobs in progress")}`;

const orderField = (value: number): ActionField => ({
  name: "sortOrder",
  label: "Display order",
  type: "number",
  defaultValue: String(value),
  description: "Lower numbers come first.",
});

function categoryFields(c: Pick<AdminCategory, "name" | "description" | "icon" | "keywords" | "sortOrder">): ActionField[] {
  return [
    { name: "name", label: "Name", defaultValue: c.name },
    { name: "description", label: "Description", type: "textarea", rows: 2, maxLength: 300, defaultValue: c.description },
    { name: "icon", label: "Icon", type: "select", defaultValue: c.icon, description: "Shown when there is no picture.", options: categoryIconNames.map((value) => ({ value, label: categoryIconLabels[value] })) },
    { name: "keywords", label: "Search words", type: "textarea", rows: 2, maxLength: 1000, defaultValue: c.keywords.join(", "), description: "Other words customers might type, separated by commas." },
    orderField(c.sortOrder),
  ];
}

export const NewCategoryForm = ({ nextOrder }: { nextOrder: number }) => {
  const t = useT();
  return (
  <ActionForm
    action={createCategoryAction}
    fields={categoryFields({ name: "", description: "", icon: categoryIconNames[0], keywords: [], sortOrder: nextOrder })}
    openLabel={t("New category")}
    submitLabel={t("Create category")}
    intro={t("It starts hidden, so you can add its services first.")}
  />
);
};

export const EditCategoryForm = ({ category }: { category: AdminCategory }) => {
  const t = useT();
  return (
  <ActionForm
    action={updateCategoryAction}
    values={{ categoryId: category.id }}
    fields={categoryFields(category)}
    openLabel={t("Edit details")}
    title={t("Edit {name}", { name: category.name })}
    submitLabel={t("Save category")}
    tone="outline"
    intro={t("The new name shows on the public pages and on new requests. Existing requests and jobs keep the name they were made with.")}
  />
);
};

function serviceFields(category: AdminCategory, s: Pick<AdminService, "name" | "description" | "requirements" | "subcategoryId" | "sortOrder">): ActionField[] {
  return [
    { name: "name", label: "Name", defaultValue: s.name },
    { name: "description", label: "Description", type: "textarea", rows: 2, maxLength: 300, defaultValue: s.description },
    {
      name: "requirements",
      label: "What customers should have ready",
      type: "textarea",
      maxLength: 1000,
      defaultValue: s.requirements.join("\n"),
      placeholder: "Photos of the leak\nSomeone at home to open the door",
      description: "Optional. One per line, up to 8. Shown when a customer chooses this service.",
    },
    ...(category.subcategories.length > 0
      ? [
          {
            name: "subcategoryId",
            label: "Subcategory",
            type: "select" as const,
            defaultValue: s.subcategoryId ?? "",
            options: [{ value: "", label: "None" }, ...category.subcategories.map((sub) => ({ value: sub.id, label: sub.active ? sub.name : `${sub.name} (hidden)` }))],
          },
        ]
      : []),
    orderField(s.sortOrder),
  ];
}

export const NewServiceForm = ({ category }: { category: AdminCategory }) => {
  const t = useT();
  return (
  <ActionForm
    action={createServiceAction}
    values={{ categoryId: category.id }}
    fields={serviceFields(category, {
      name: "",
      description: "",
      requirements: [],
      subcategoryId: null,
      sortOrder: Math.max(0, ...category.services.map((s) => s.sortOrder)) + 10,
    })}
    openLabel={t("Add a service")}
    submitLabel={t("Create service")}
    intro={t("It starts hidden. Make it live when it's ready.")}
  />
);
};

export const EditServiceForm = ({ category, service }: { category: AdminCategory; service: AdminService }) => {
  const t = useT();
  return (
  <ActionForm
    action={updateServiceAction}
    values={{ serviceId: service.id }}
    fields={serviceFields(category, service)}
    openLabel={t("Edit")}
    title={t("Edit {name}", { name: service.name })}
    openSize="sm"
    submitLabel={t("Save service")}
    tone="outline"
  />
);
};

/** Shows or hides a category, subcategory or service. Hiding one that's in use has to be confirmed. */
export function VisibilityForm({
  type,
  id,
  name,
  categoryId,
  active,
  usage,
  openSize = "sm",
  note,
}: {
  type: "category" | "subcategory" | "service";
  id: string;
  name: string;
  categoryId?: string;
  active: boolean;
  usage: Usage;
  openSize?: "sm" | "lg";
  note?: string;
}) {
  const t = useT();
  const values = { type, id, active: !active, ...(categoryId ? { categoryId } : {}) };
  if (!active) {
    return (
      <ActionForm
        action={setCatalogueActiveAction}
        values={values}
        openLabel={t("Make live")}
        title={t("Make live: {name}", { name })}
        openSize={openSize}
        submitLabel={t("Make live")}
        tone="outline"
        intro={note ?? t("Customers can choose it straight away.")}
      />
    );
  }
  const busy = usage.openRequests + usage.activeJobs > 0;
  return (
    <ActionForm
      action={setCatalogueActiveAction}
      values={values}
      fields={[
        { name: "reason", label: t("Why is it being hidden?"), type: "textarea", rows: 2 },
        ...(busy ? [{ name: "acknowledged", label: t("Hide it although it's still in use"), type: "checkbox" as const }] : []),
      ]}
      openLabel={t("Hide")}
      title={t("Hide {name}", { name })}
      openSize={openSize}
      submitLabel={t("Hide this {type}", { type })}
      tone="destructive"
      intro={
        <>
          {t.rich("Customers can't choose it any more. Requests and jobs that already use it carry on, and keep its name. <b>{value}</b>", { b: (text) => <strong className="text-foreground">{text}</strong> }, { value: busy ? t("In use now: {usage}.", { usage: usageText(usage, t) }) : t("Nothing uses it now.") })}
        </>
      }
    />
  );
}
