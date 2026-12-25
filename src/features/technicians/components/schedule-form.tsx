"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm, type Path } from "react-hook-form";
import { toast } from "sonner";

import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { CheckTile } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/format";
import { addDays, colomboToday } from "@/lib/dates";
import { useT } from "#i18n";

import {
  technicianScheduleSchema,
  type TechnicianScheduleFormValues,
  type TechnicianScheduleInput,
} from "../schemas";
import { updateTechnicianScheduleAction } from "../server/actions";
import { MAX_TIME_OFF_DATES, weekdayLabels, weekdays } from "../types";

function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/**
 * Working days, hours and days off. Visit offers outside these are refused
 * on the server, and customers can't book a time that has since become a
 * day off.
 */
export function EditSchedule({ defaultValues }: { defaultValues: TechnicianScheduleFormValues }) {
  const t = useT();
  return (
    <FormDialog
      size="lg"
      title={t("Edit working days and hours")}
      trigger={
        <Button type="button" variant="outline" size="lg" aria-label={t("Edit working days and hours")}>
          <Pencil data-icon="inline-start" aria-hidden="true" />
          {t("Edit")}
        </Button>
      }
    >
      <ScheduleForm defaultValues={defaultValues} />
    </FormDialog>
  );
}

function ScheduleForm({ defaultValues }: { defaultValues: TechnicianScheduleFormValues }) {
  const t = useT();
  const router = useRouter();
  const dialog = useFormDialog();
  const [error, setError] = useState<string | null>(null);
  const [newDate, setNewDate] = useState("");
  const form = useForm<TechnicianScheduleFormValues, unknown, TechnicianScheduleInput>({
    resolver: zodResolver(technicianScheduleSchema),
    defaultValues,
    mode: "onTouched",
  });
  const today = colomboToday();

  async function onSubmit(values: TechnicianScheduleInput) {
    setError(null);
    const result = await updateTechnicianScheduleAction(values).catch(() => ({
      ok: false as const,
      error: t("We couldn't reach Handy Ceylon. Check your connection and try again."),
      fieldErrors: undefined,
    }));
    if (!result.ok) {
      setError(result.error);
      for (const [name, message] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(name as Path<TechnicianScheduleFormValues>, { message });
      }
      return;
    }
    dialog?.close();
    toast.success(t("Your schedule has been saved."));
    router.refresh();
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
      <Controller
        control={form.control}
        name="workingDays"
        render={({ field, fieldState }) => (
          <FieldSet data-invalid={fieldState.invalid}>
            <FieldLegend variant="label">{t("Working days")}</FieldLegend>
            <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {weekdays.map((d) => (
                <CheckTile key={d} id={`day-${d}`} checked={field.value.includes(d)} onCheckedChange={() => field.onChange(toggle(field.value, d))}>
                  {t(weekdayLabels[d])}
                </CheckTile>
              ))}
            </div>
            <FieldError errors={[fieldState.error]} />
          </FieldSet>
        )}
      />

      <FieldSet>
        <FieldLegend variant="label">{t("Working hours")}</FieldLegend>
        <FieldDescription>
          {t("Visit times are morning (8–12), afternoon (12–4) and evening (4–8). You can offer a time that overlaps your hours.")}
        </FieldDescription>
        <div className="mt-2 grid max-w-md grid-cols-2 gap-4">
          <Controller
            control={form.control}
            name="workingHours.start"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="hoursStart">{t("Start")}</FieldLabel>
                <Input {...field} id="hoursStart" type="time" step={900} aria-invalid={fieldState.invalid} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Controller
            control={form.control}
            name="workingHours.end"
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="hoursEnd">{t("Finish")}</FieldLabel>
                <Input {...field} id="hoursEnd" type="time" step={900} aria-invalid={fieldState.invalid} />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
        </div>
      </FieldSet>

      <Controller
        control={form.control}
        name="unavailableDates"
        render={({ field, fieldState }) => (
          <FieldSet data-invalid={fieldState.invalid}>
            <FieldLegend variant="label">{t("Days off")}</FieldLegend>
            <FieldDescription>{t("Holidays or days you can't take visits. Up to {MAX_TIME_OFF_DATES}.", { MAX_TIME_OFF_DATES })}</FieldDescription>
            {field.value.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {[...field.value].sort().map((date) => (
                  <li key={date} className="inline-flex items-center gap-1 rounded-md border bg-card py-1 pr-1 pl-3 text-sm">
                    {formatDate(`${date}T12:00:00+05:30`, t.locale)}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => field.onChange(field.value.filter((d) => d !== date))}
                      aria-label={t("Remove day off {date}", { date })}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{t("No days off planned.")}</p>
            )}
            <div className="mt-3 flex max-w-md items-end gap-2">
              <Field className="flex-1">
                <FieldLabel htmlFor="newDayOff">{t("Add a day off")}</FieldLabel>
                <Input
                  id="newDayOff"
                  type="date"
                  min={today}
                  max={addDays(today, 365)}
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={!newDate || field.value.includes(newDate) || field.value.length >= MAX_TIME_OFF_DATES}
                onClick={() => {
                  field.onChange([...field.value, newDate]);
                  setNewDate("");
                }}
              >
                <Plus data-icon="inline-start" aria-hidden="true" />
                {t("Add")}
              </Button>
            </div>
            <FieldError errors={[fieldState.error]} />
          </FieldSet>
        )}
      />

      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={form.formState.isSubmitting}>{t("Save schedule")}</FormDialogFooter>
    </form>
  );
}
