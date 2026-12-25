"use client";

import { CalendarClock, Check, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { timeSlotLabels, timeSlots } from "@/features/requests/types";
import { addDays, colomboToday } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import { rescheduleStatusLabels } from "../reschedule";
import { MAX_VISIT_DAYS_AHEAD } from "../schemas";
import { requestRescheduleAction, respondRescheduleAction, withdrawRescheduleAction } from "../server/actions";
import type { BookingView, RescheduleView } from "../views";
import { formatVisitSlot } from "./visit-slot";

type Result = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };
const offline: Result = { ok: false, error: "We couldn't reach Handy Ceylon. Check your connection and try again." };

/**
 * Asking to move a booked visit, and answering the other party's request.
 * Only what the server listed in `booking.allowed` is offered, and every
 * action is re-checked on the server.
 */
export function ReschedulePanel({ booking, audience }: { booking: BookingView; audience: "customer" | "technician" | "admin" }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const { allowed } = booking;
  const pendingRequest = booking.reschedules.find((r) => r.status === "pending") ?? null;
  const other = audience === "customer" ? t("the technician") : t("the customer");

  function run(action: () => Promise<Result>) {
    setError(null);
    startTransition(async () => {
      const result: Result = await action().catch(() => offline);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  const hasHistory = booking.reschedules.length > 0;
  if (!allowed.requestReschedule && !pendingRequest && !hasHistory) return null;

  return (
    <div className="space-y-4">
      {pendingRequest ? (
        <div className="rounded-md border border-urgent/30 bg-urgent-soft p-4">
          <p className="font-semibold text-foreground">
            {pendingRequest.requestedBy === audience
              ? t("You asked to move the visit — waiting for {other}", { other })
              : t("{value} asked to move the visit", { value: pendingRequest.requestedBy === "customer" ? t("The customer") : t("The technician") })}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {pendingRequest.from ? `${formatVisitSlot(pendingRequest.from, t)} → ` : ""}
            <span className="font-medium text-foreground">{formatVisitSlot(pendingRequest.to, t)}</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">“{pendingRequest.reason}”</p>

          {allowed.respondRescheduleId ? (
            <div className="mt-4 space-y-3">
              <Field>
                <FieldLabel htmlFor="reschedule-note">{t("Note (optional)")}</FieldLabel>
                <Textarea id="reschedule-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="lg"
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      respondRescheduleAction({ bookingId: booking.id, rescheduleId: pendingRequest.id, decision: "approve", note }),
                    )
                  }
                >
                  {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Check data-icon="inline-start" aria-hidden="true" />}
                  {t("Approve new time")}
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      respondRescheduleAction({ bookingId: booking.id, rescheduleId: pendingRequest.id, decision: "decline", note }),
                    )
                  }
                >
                  <X data-icon="inline-start" aria-hidden="true" />
                  {t("Keep current time")}
                </Button>
              </div>
            </div>
          ) : null}

          {allowed.withdrawRescheduleId ? (
            <Button
              className="mt-4"
              variant="outline"
              size="lg"
              disabled={pending}
              onClick={() => run(() => withdrawRescheduleAction({ bookingId: booking.id, rescheduleId: pendingRequest.id }))}
            >
              {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Undo2 data-icon="inline-start" aria-hidden="true" />}
              {t("Withdraw request")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {allowed.requestReschedule && audience !== "admin" ? (
        <FormDialog
          title={booking.scheduledVisit ? t("Ask to move the visit") : t("Propose a visit time")}
          description={
            audience === "customer"
              ? t("The technician approves or keeps the current time. Until then, the current time stands.")
              : t("Only times within your working hours are accepted. The customer approves or keeps the current time.")
          }
          trigger={
            <Button variant="outline" size="lg">
              <CalendarClock data-icon="inline-start" aria-hidden="true" />
              {booking.scheduledVisit ? t("Ask to move the visit") : t("Propose a visit time")}
            </Button>
          }
        >
          <RescheduleForm bookingId={booking.id} />
        </FormDialog>
      ) : null}

      {error ? <FormAlert tone="error">{error}</FormAlert> : null}

      {hasHistory ? <RescheduleHistory reschedules={booking.reschedules} /> : null}
    </div>
  );
}

function RescheduleForm({ bookingId }: { bookingId: string }) {
  const t = useT();
  const router = useRouter();
  const dialog = useFormDialog();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const today = colomboToday();
  const dateError = fieldErrors["to.date"] ?? fieldErrors.to;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { date, timeSlot, reason } = Object.fromEntries(new FormData(event.currentTarget));
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result: Result = await requestRescheduleAction({ bookingId, to: { date, timeSlot }, reason }).catch(() => offline);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        dialog?.refreshOnClose();
        return;
      }
      dialog?.close();
      router.refresh();
    });
  }

  return (
    <form className="space-y-4" onSubmit={submit} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={Boolean(dateError)}>
          <FieldLabel htmlFor={`${id}-date`}>{t("New date")}</FieldLabel>
          <Input id={`${id}-date`} name="date" type="date" min={today} max={addDays(today, MAX_VISIT_DAYS_AHEAD)} aria-invalid={Boolean(dateError)} />
          {dateError ? <FieldError>{dateError}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-slot`}>{t("Time")}</FieldLabel>
          <NativeSelect id={`${id}-slot`} name="timeSlot" defaultValue="morning">
            {timeSlots.map((s) => (
              <option key={s} value={s}>
                {t(timeSlotLabels[s])}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field data-invalid={Boolean(fieldErrors.reason)}>
        <FieldLabel htmlFor={`${id}-reason`}>{t("Why?")}</FieldLabel>
        <Textarea id={`${id}-reason`} name="reason" rows={2} maxLength={300} aria-invalid={Boolean(fieldErrors.reason)} />
        {fieldErrors.reason ? <FieldError>{fieldErrors.reason}</FieldError> : null}
      </Field>
      {error && !Object.values(fieldErrors).includes(error) ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending}>{t("Send request")}</FormDialogFooter>
    </form>
  );
}

function RescheduleHistory({ reschedules }: { reschedules: RescheduleView[] }) {
  const t = useT();
  const past = reschedules.filter((r) => r.status !== "pending");
  if (past.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-medium text-foreground">{t("Earlier requests")}</p>
      <ul className="mt-2 space-y-2">
        {past.map((r) => (
          <li key={r.id} className="rounded-md border px-3 py-2 text-sm">
            <p className="text-foreground">
              {t("{value} asked for {to} ", { value: r.requestedBy === "customer" ? t("Customer") : t("Technician"), to: formatVisitSlot(r.to, t) })}
              <span
                className={cn(
                  "ml-1 rounded-sm px-2 py-0.5 text-xs font-semibold",
                  r.status === "approved" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
                )}
              >
                {t(rescheduleStatusLabels[r.status])}
              </span>
            </p>
            <p className="text-muted-foreground">
              {formatDateTime(new Date(r.createdAt), t.locale)} · “{r.reason}”
              {r.responseNote ? t(" · Reply: “{responseNote}”", { responseNote: r.responseNote }) : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
