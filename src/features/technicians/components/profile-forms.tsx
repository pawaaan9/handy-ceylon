"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { MAX_INSPECTION_FEE_LKR, sriLankaDistricts } from "@/features/bookings/schemas";
import type { ActionResult } from "@/lib/action-result";

import {
  technicianAboutSchema,
  technicianContactSchema,
  technicianCredentialsSchema,
  technicianServicesSchema,
  type TechnicianAboutFormValues,
  type TechnicianAboutInput,
  type TechnicianContactFormValues,
  type TechnicianContactInput,
  type TechnicianCredentialsFormValues,
  type TechnicianCredentialsInput,
  type TechnicianServicesFormValues,
  type TechnicianServicesInput,
} from "../schemas";
import {
  updateTechnicianAboutAction,
  updateTechnicianContactAction,
  updateTechnicianCredentialsAction,
  updateTechnicianServicesAction,
} from "../server/actions";
import { MAX_CERTIFICATIONS, MAX_TRAVEL_RADIUS_KM, languageLabels, languages } from "../types";

function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/** Calls the action, maps field errors back onto the form, and closes the pop-up on success. */
function useSectionSubmit<V extends FieldValues>(form: UseFormReturn<V, unknown, unknown>) {
  const router = useRouter();
  const dialog = useFormDialog();
  const [error, setError] = useState<string | null>(null);
  async function submit(run: () => Promise<ActionResult>) {
    setError(null);
    let result: ActionResult;
    try {
      result = await run();
    } catch {
      result = { ok: false, error: "We couldn't reach Handy Ceylon. Check your connection and try again." };
    }
    if (!result.ok) {
      setError(result.error);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(name as Path<V>, { message });
      }
      return;
    }
    dialog?.close();
    toast.success("Your profile has been saved.");
    router.refresh();
  }
  return { error, submit };
}

function SectionFooter({ error, pending }: { error: string | null; pending: boolean }) {
  return (
    <>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending}>Save changes</FormDialogFooter>
    </>
  );
}

/** An "Edit" button beside a section of the profile, opening its form in a pop-up. */
function EditSection({ title, description, size, children }: { title: string; description?: string; size?: "default" | "lg" | "xl"; children: React.ReactNode }) {
  return (
    <FormDialog
      title={title}
      description={description}
      size={size}
      trigger={
        <Button type="button" variant="outline" size="lg" aria-label={title}>
          <Pencil data-icon="inline-start" aria-hidden="true" />
          Edit
        </Button>
      }
    >
      {children}
    </FormDialog>
  );
}

// ── Personal and contact details ────────────────────────────────────────────

export function EditContact({ defaultValues }: { defaultValues: TechnicianContactFormValues }) {
  return (
    <EditSection title="Edit contact details">
      <ContactForm defaultValues={defaultValues} />
    </EditSection>
  );
}

function ContactForm({ defaultValues }: { defaultValues: TechnicianContactFormValues }) {
  const form = useForm<TechnicianContactFormValues, unknown, TechnicianContactInput>({
    resolver: zodResolver(technicianContactSchema),
    defaultValues,
    mode: "onTouched",
  });
  const { error, submit } = useSectionSubmit(form);
  return (
    <form onSubmit={form.handleSubmit((v) => submit(() => updateTechnicianContactAction(v)))} noValidate className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="fullName"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="fullName">Full name</FieldLabel>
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
              <FieldLabel htmlFor="phoneNumber">Mobile number</FieldLabel>
              <Input {...field} id="phoneNumber" type="tel" autoComplete="tel" aria-invalid={fieldState.invalid} />
              <FieldDescription>Shared with a customer only while you&apos;re assigned to their job.</FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </div>
      <SectionFooter error={error} pending={form.formState.isSubmitting} />
    </form>
  );
}

// ── About you ───────────────────────────────────────────────────────────────

export function EditAbout({ defaultValues }: { defaultValues: TechnicianAboutFormValues }) {
  return (
    <EditSection title="Edit about you" description="Customers see this when they compare technicians." size="lg">
      <AboutForm defaultValues={defaultValues} />
    </EditSection>
  );
}

function AboutForm({ defaultValues }: { defaultValues: TechnicianAboutFormValues }) {
  const form = useForm<TechnicianAboutFormValues, unknown, TechnicianAboutInput>({
    resolver: zodResolver(technicianAboutSchema),
    defaultValues,
    mode: "onTouched",
  });
  const { error, submit } = useSectionSubmit(form);
  return (
    <form
      onSubmit={form.handleSubmit((v) => submit(() => updateTechnicianAboutAction({ ...v, skills: v.skills.join(", ") })))}
      noValidate
      className="space-y-5"
    >
      <Controller
        control={form.control}
        name="bio"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="bio">Biography</FieldLabel>
            <Textarea {...field} id="bio" rows={5} aria-invalid={fieldState.invalid} aria-describedby="bio-hint" />
            <FieldDescription id="bio-hint">
              What you do and the jobs you&apos;re best at. Customers see this when comparing technicians (50–1000
              characters).
            </FieldDescription>
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <div className="grid gap-5 sm:grid-cols-3">
        <Controller
          control={form.control}
          name="yearsOfExperience"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="years">Years of experience</FieldLabel>
              <Input
                {...field}
                value={String(field.value ?? "")}
                id="years"
                type="number"
                inputMode="numeric"
                min={0}
                max={60}
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="district"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="district">Home district</FieldLabel>
              <NativeSelect {...field} id="district" aria-invalid={fieldState.invalid}>
                <option value="" disabled>
                  Select a district
                </option>
                {sriLankaDistricts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </NativeSelect>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="city"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="city">City or town</FieldLabel>
              <Input {...field} id="city" autoComplete="address-level2" aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </div>
      <Controller
        control={form.control}
        name="languages"
        render={({ field, fieldState }) => (
          <FieldSet data-invalid={fieldState.invalid}>
            <FieldLegend variant="label">Languages you speak with customers</FieldLegend>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {languages.map((lang) => (
                <Field key={lang} orientation="horizontal" className="w-auto">
                  <Checkbox
                    id={`lang-${lang}`}
                    checked={field.value.includes(lang)}
                    onCheckedChange={() => field.onChange(toggle(field.value, lang))}
                  />
                  <FieldLabel htmlFor={`lang-${lang}`} className="font-normal">
                    {languageLabels[lang]}
                  </FieldLabel>
                </Field>
              ))}
            </div>
            <FieldError errors={[fieldState.error]} />
          </FieldSet>
        )}
      />
      <Controller
        control={form.control}
        name="skills"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="skills">Skills</FieldLabel>
            <Input
              {...field}
              value={typeof field.value === "string" ? field.value : ""}
              id="skills"
              placeholder="e.g. PPR pipe fitting, inverter AC servicing"
              aria-invalid={fieldState.invalid}
              aria-describedby="skills-hint"
            />
            <FieldDescription id="skills-hint">Separate skills with commas.</FieldDescription>
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <SectionFooter error={error} pending={form.formState.isSubmitting} />
    </form>
  );
}

// ── Services and areas ──────────────────────────────────────────────────────

export type CategoryOption = { id: string; name: string; services: { id: string; name: string }[] };

type ServicesFormProps = {
  /** Active categories (and their active services) from the catalogue. */
  categories: CategoryOption[];
  defaultValues: TechnicianServicesFormValues;
};

export function EditServices(props: ServicesFormProps) {
  return (
    <EditSection title="Edit services and area" description="Requests are matched on these categories, services and districts." size="xl">
      <ServicesForm {...props} />
    </EditSection>
  );
}

function ServicesForm({ categories, defaultValues }: ServicesFormProps) {
  const form = useForm<TechnicianServicesFormValues, unknown, TechnicianServicesInput>({
    resolver: zodResolver(technicianServicesSchema),
    defaultValues,
    mode: "onTouched",
  });
  const { error, submit } = useSectionSubmit(form);
  const selected = useWatch({ control: form.control, name: "categoryIds" });

  function onSubmit(values: TechnicianServicesInput) {
    // Only send services that still belong to a selected category.
    const allowed = new Set(categories.filter((c) => values.categoryIds.includes(c.id)).flatMap((c) => c.services.map((s) => s.id)));
    return submit(() =>
      updateTechnicianServicesAction({ ...values, serviceIds: values.serviceIds.filter((id) => allowed.has(id)) }),
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
      <Controller
        control={form.control}
        name="categoryIds"
        render={({ field, fieldState }) => (
          <FieldSet data-invalid={fieldState.invalid}>
            <FieldLegend variant="label">Service categories</FieldLegend>
            <FieldDescription>You receive requests in these categories only.</FieldDescription>
            <div className="mt-2 grid gap-x-4 gap-y-3 sm:grid-cols-2">
              {categories.map((c) => (
                <Field key={c.id} orientation="horizontal">
                  <Checkbox
                    id={`category-${c.id}`}
                    checked={field.value.includes(c.id)}
                    onCheckedChange={() => field.onChange(toggle(field.value, c.id))}
                  />
                  <FieldLabel htmlFor={`category-${c.id}`} className="font-normal">
                    {c.name}
                  </FieldLabel>
                </Field>
              ))}
            </div>
            <FieldError errors={[fieldState.error]} />
          </FieldSet>
        )}
      />

      {categories.filter((c) => selected.includes(c.id) && c.services.length > 0).length > 0 ? (
        <Controller
          control={form.control}
          name="serviceIds"
          render={({ field, fieldState }) => (
            <FieldSet data-invalid={fieldState.invalid}>
              <FieldLegend variant="label">Specific services (optional)</FieldLegend>
              <FieldDescription>
                Leave a category with nothing ticked to receive all of its requests. Tick services to receive only those.
              </FieldDescription>
              <div className="mt-2 space-y-4">
                {categories
                  .filter((c) => selected.includes(c.id) && c.services.length > 0)
                  .map((c) => {
                    const chosen = c.services.filter((s) => field.value.includes(s.id)).length;
                    return (
                      <fieldset key={c.id} className="rounded-lg border p-4">
                        <legend className="px-1 text-sm font-semibold text-foreground">
                          {c.name}{" "}
                          <span className="font-normal text-muted-foreground">
                            · {chosen === 0 ? "all services" : `${chosen} selected`}
                          </span>
                        </legend>
                        <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
                          {c.services.map((s) => (
                            <Field key={s.id} orientation="horizontal">
                              <Checkbox
                                id={`service-${s.id}`}
                                checked={field.value.includes(s.id)}
                                onCheckedChange={() => field.onChange(toggle(field.value, s.id))}
                              />
                              <FieldLabel htmlFor={`service-${s.id}`} className="font-normal">
                                {s.name}
                              </FieldLabel>
                            </Field>
                          ))}
                        </div>
                      </fieldset>
                    );
                  })}
              </div>
              <FieldError errors={[fieldState.error]} />
            </FieldSet>
          )}
        />
      ) : null}

      <Controller
        control={form.control}
        name="serviceDistricts"
        render={({ field, fieldState }) => (
          <FieldSet data-invalid={fieldState.invalid}>
            <FieldLegend variant="label">Service area: districts you travel to</FieldLegend>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
              {sriLankaDistricts.map((d) => (
                <Field key={d} orientation="horizontal">
                  <Checkbox
                    id={`area-${d}`}
                    checked={field.value.includes(d)}
                    onCheckedChange={() => field.onChange(toggle(field.value, d))}
                  />
                  <FieldLabel htmlFor={`area-${d}`} className="font-normal">
                    {d}
                  </FieldLabel>
                </Field>
              ))}
            </div>
            <FieldError errors={[fieldState.error]} />
          </FieldSet>
        )}
      />

      <div className="grid gap-5 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="travelRadiusKm"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="travelRadius">
                Travel radius (km) <span className="font-normal text-muted-foreground">(optional)</span>
              </FieldLabel>
              <Input
                id="travelRadius"
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={String(field.value ?? "")}
                onChange={(e) => field.onChange(e.target.value)}
                inputMode="numeric"
                aria-invalid={fieldState.invalid}
                aria-describedby="travel-hint"
              />
              <FieldDescription id="travel-hint">How far from your home town you travel (1–{MAX_TRAVEL_RADIUS_KM} km).</FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          control={form.control}
          name="baseVisitFeeLkr"
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="baseFee">
                Usual visit fee (LKR) <span className="font-normal text-muted-foreground">(optional)</span>
              </FieldLabel>
              <Input
                id="baseFee"
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                value={String(field.value ?? "")}
                onChange={(e) => field.onChange(e.target.value)}
                inputMode="numeric"
                aria-invalid={fieldState.invalid}
                aria-describedby="fee-hint"
              />
              <FieldDescription id="fee-hint">
                Whole rupees, 0 for free visits, up to {MAX_INSPECTION_FEE_LKR.toLocaleString("en-LK")}. Pre-fills your
                offers; you can change it per job. Repair charges are always quoted separately.
              </FieldDescription>
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
      </div>
      <SectionFooter error={error} pending={form.formState.isSubmitting} />
    </form>
  );
}

// ── Qualifications and certifications ───────────────────────────────────────

export function EditCredentials({ defaultValues }: { defaultValues: TechnicianCredentialsFormValues }) {
  return (
    <EditSection title="Edit qualifications and certifications" size="xl">
      <CredentialsForm defaultValues={defaultValues} />
    </EditSection>
  );
}

function CredentialsForm({ defaultValues }: { defaultValues: TechnicianCredentialsFormValues }) {
  const form = useForm<TechnicianCredentialsFormValues, unknown, TechnicianCredentialsInput>({
    resolver: zodResolver(technicianCredentialsSchema),
    defaultValues,
    mode: "onTouched",
  });
  const { error, submit } = useSectionSubmit(form);
  const certifications = useFieldArray({ control: form.control, name: "certifications" });
  return (
    <form onSubmit={form.handleSubmit((v) => submit(() => updateTechnicianCredentialsAction(v)))} noValidate className="space-y-6">
      <Controller
        control={form.control}
        name="qualifications"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="qualifications">Qualifications</FieldLabel>
            <Textarea
              id="qualifications"
              name={field.name}
              ref={field.ref}
              onBlur={field.onBlur}
              value={String(field.value ?? "")}
              onChange={(e) => field.onChange(e.target.value)}
              rows={3}
              placeholder="NVQ level, VTA courses, apprenticeships, licences"
              aria-invalid={fieldState.invalid}
            />
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
      <FieldSet>
        <FieldLegend variant="label">Certifications</FieldLegend>
        <FieldDescription>
          Shown as you enter them. Upload the certificate in Documents so our team can check it.
        </FieldDescription>
        <FieldGroup className="mt-3 gap-4">
          {certifications.fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">No certifications added.</p>
          ) : null}
          {certifications.fields.map((item, index) => (
            <div key={item.id} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[2fr_1.5fr_6rem_auto] sm:items-start">
              <Controller
                control={form.control}
                name={`certifications.${index}.name`}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={`cert-name-${index}`}>Certificate</FieldLabel>
                    <Input {...field} id={`cert-name-${index}`} aria-invalid={fieldState.invalid} />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name={`certifications.${index}.issuer`}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={`cert-issuer-${index}`}>Issued by</FieldLabel>
                    <Input
                      id={`cert-issuer-${index}`}
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={String(field.value ?? "")}
                      onChange={(e) => field.onChange(e.target.value)}
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                control={form.control}
                name={`certifications.${index}.year`}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={`cert-year-${index}`}>Year</FieldLabel>
                    <Input
                      id={`cert-year-${index}`}
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={String(field.value ?? "")}
                      onChange={(e) => field.onChange(e.target.value)}
                      inputMode="numeric"
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="sm:mt-6"
                onClick={() => certifications.remove(index)}
                aria-label={`Remove certification ${index + 1}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          ))}
          {certifications.fields.length < MAX_CERTIFICATIONS ? (
            <div>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => certifications.append({ name: "", issuer: "", year: "" })}
              >
                <Plus data-icon="inline-start" aria-hidden="true" />
                Add certification
              </Button>
            </div>
          ) : null}
        </FieldGroup>
      </FieldSet>
      <SectionFooter error={error} pending={form.formState.isSubmitting} />
    </form>
  );
}
