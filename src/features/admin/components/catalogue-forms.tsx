import { ActionForm, type ActionField } from "@/components/forms/action-form";
import { categoryIconNames } from "@/features/catalogue/icons";
import {
  createCategoryAction,
  createServiceAction,
  setCatalogueActiveAction,
  updateCategoryAction,
  updateServiceAction,
} from "@/features/catalogue/server/actions";
import type { AdminCategory, AdminService, Usage } from "@/features/catalogue/server/admin";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const usageText = (u: Usage) => `${plural(u.openRequests, "open request", "open requests")}, ${plural(u.activeJobs, "job in progress", "jobs in progress")}`;

const orderField = (value: number): ActionField => ({
  name: "sortOrder",
  label: "Display order",
  type: "number",
  defaultValue: String(value),
  description: "Lower numbers come first.",
});

const iconLabel = (name: string) => name.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());

function categoryFields(c: Pick<AdminCategory, "name" | "description" | "icon" | "keywords" | "sortOrder">): ActionField[] {
  return [
    { name: "name", label: "Name", defaultValue: c.name },
    { name: "description", label: "Description", type: "textarea", rows: 2, maxLength: 300, defaultValue: c.description },
    { name: "icon", label: "Icon", type: "select", defaultValue: c.icon, description: "Shown when there is no picture.", options: categoryIconNames.map((value) => ({ value, label: iconLabel(value) })) },
    { name: "keywords", label: "Search words", type: "textarea", rows: 2, maxLength: 1000, defaultValue: c.keywords.join(", "), description: "Other words customers might type, separated by commas." },
    orderField(c.sortOrder),
  ];
}

export const NewCategoryForm = ({ nextOrder }: { nextOrder: number }) => (
  <ActionForm
    action={createCategoryAction}
    fields={categoryFields({ name: "", description: "", icon: categoryIconNames[0], keywords: [], sortOrder: nextOrder })}
    openLabel="New category"
    submitLabel="Create category"
    intro="It starts hidden, so you can add its services first."
  />
);

export const EditCategoryForm = ({ category }: { category: AdminCategory }) => (
  <ActionForm
    action={updateCategoryAction}
    values={{ categoryId: category.id }}
    fields={categoryFields(category)}
    openLabel="Edit details"
    title={`Edit ${category.name}`}
    submitLabel="Save category"
    tone="outline"
    intro="The new name shows on the public pages and on new requests. Existing requests and jobs keep the name they were made with."
  />
);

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

export const NewServiceForm = ({ category }: { category: AdminCategory }) => (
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
    openLabel="Add a service"
    submitLabel="Create service"
    intro="It starts hidden. Make it live when it's ready."
  />
);

export const EditServiceForm = ({ category, service }: { category: AdminCategory; service: AdminService }) => (
  <ActionForm
    action={updateServiceAction}
    values={{ serviceId: service.id }}
    fields={serviceFields(category, service)}
    openLabel="Edit"
    title={`Edit ${service.name}`}
    openSize="sm"
    submitLabel="Save service"
    tone="outline"
  />
);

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
  const values = { type, id, active: !active, ...(categoryId ? { categoryId } : {}) };
  if (!active) {
    return (
      <ActionForm
        action={setCatalogueActiveAction}
        values={values}
        openLabel="Make live"
        title={`Make live: ${name}`}
        openSize={openSize}
        submitLabel="Make live"
        tone="outline"
        intro={note ?? "Customers can choose it straight away."}
      />
    );
  }
  const busy = usage.openRequests + usage.activeJobs > 0;
  return (
    <ActionForm
      action={setCatalogueActiveAction}
      values={values}
      fields={[
        { name: "reason", label: "Why is it being hidden?", type: "textarea", rows: 2 },
        ...(busy ? [{ name: "acknowledged", label: "Hide it although it's still in use", type: "checkbox" as const }] : []),
      ]}
      openLabel="Hide"
      title={`Hide ${name}`}
      openSize={openSize}
      submitLabel={`Hide this ${type}`}
      tone="destructive"
      intro={
        <>
          Customers can&apos;t choose it any more. Requests and jobs that already use it carry on, and keep its name.{" "}
          <strong className="text-foreground">{busy ? `In use now: ${usageText(usage)}.` : "Nothing uses it now."}</strong>
        </>
      }
    />
  );
}
