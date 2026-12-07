"use client";

import { CalendarClock, Check, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { timeSlotLabels, timeSlots } from "@/features/requests/types";
import { addDays, colomboToday } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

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
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState(false);
  const [date, setDate] = useState("");
  const [timeSlot, setTimeSlot] = useState<string>("morning");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const { allowed } = booking;
  const pendingRequest = booking.reschedules.find((r) => r.status === "pending") ?? null;
  const other = audience === "customer" ? "the technician" : "the customer";

  function run(action: () => Promise<Result>, after?: () => void) {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result: Result = await action().catch(() => offline);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      after?.();
      router.refresh();
    });
  }

  const today = colomboToday();
  const hasHistory = booking.reschedules.length > 0;
  if (!allowed.requestReschedule && !pendingRequest && !hasHistory) return null;

  return (
    <div className="space-y-4">
      {pendingRequest ? (
        <div className="rounded-lg border border-urgent/30 bg-urgent-soft p-4">
          <p className="font-semibold text-foreground">
            {pendingRequest.requestedBy === audience
              ? `You asked to move the visit — waiting for ${other}`
              : `${pendingRequest.requestedBy === "customer" ? "The customer" : "The technician"} asked to move the visit`}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {pendingRequest.from ? `${formatVisitSlot(pendingRequest.from)} → ` : ""}
            <span className="font-medium text-foreground">{formatVisitSlot(pendingRequest.to)}</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">“{pendingRequest.reason}”</p>

          {allowed.respondRescheduleId ? (
            <div className="mt-4 space-y-3">
              <Field>
                <FieldLabel htmlFor="reschedule-note">Note (optional)</FieldLabel>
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
                  Approve new time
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
                  Keep current time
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
              Withdraw request
            </Button>
          ) : null}
        </div>
      ) : null}

      {allowed.requestReschedule && audience !== "admin" ? (
        asking ? (
          <form
            className="space-y-4 rounded-lg border p-4"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => requestRescheduleAction({ bookingId: booking.id, to: { date, timeSlot }, reason }),
                () => {
                  setAsking(false);
                  setReason("");
                },
              );
            }}
          >
            <p className="font-semibold text-foreground">
              {booking.scheduledVisit ? "Ask to move the visit" : "Propose a visit time"}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(fieldErrors["to.date"] ?? fieldErrors.to)}>
                <FieldLabel htmlFor="reschedule-date">New date</FieldLabel>
                <Input
                  id="reschedule-date"
                  type="date"
                  required
                  min={today}
                  max={addDays(today, MAX_VISIT_DAYS_AHEAD)}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  aria-invalid={Boolean(fieldErrors["to.date"] ?? fieldErrors.to)}
                />
                {fieldErrors["to.date"] ?? fieldErrors.to ? <FieldError>{fieldErrors["to.date"] ?? fieldErrors.to}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="reschedule-slot">Time</FieldLabel>
                <NativeSelect id="reschedule-slot" value={timeSlot} onChange={(e) => setTimeSlot(e.target.value)}>
                  {timeSlots.map((s) => (
                    <option key={s} value={s}>
                      {timeSlotLabels[s]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>
            <Field data-invalid={Boolean(fieldErrors.reason)}>
              <FieldLabel htmlFor="reschedule-reason">Why?</FieldLabel>
              <Textarea
                id="reschedule-reason"
                rows={2}
                maxLength={300}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-invalid={Boolean(fieldErrors.reason)}
              />
              <FieldDescription>
                {audience === "customer"
                  ? "The technician approves or keeps the current time. Until then, the current time stands."
                  : "Only times within your working hours are accepted. The customer approves or keeps the current time."}
              </FieldDescription>
              {fieldErrors.reason ? <FieldError>{fieldErrors.reason}</FieldError> : null}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="lg" disabled={pending}>
                {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
                Send request
              </Button>
              <Button type="button" variant="ghost" size="lg" disabled={pending} onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="outline" size="lg" onClick={() => setAsking(true)}>
            <CalendarClock data-icon="inline-start" aria-hidden="true" />
            {booking.scheduledVisit ? "Ask to move the visit" : "Propose a visit time"}
          </Button>
        )
      ) : null}

      {error ? <FormAlert tone="error">{error}</FormAlert> : null}

      {hasHistory ? <RescheduleHistory reschedules={booking.reschedules} /> : null}
    </div>
  );
}

function RescheduleHistory({ reschedules }: { reschedules: RescheduleView[] }) {
  const past = reschedules.filter((r) => r.status !== "pending");
  if (past.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-medium text-foreground">Earlier requests</p>
      <ul className="mt-2 space-y-2">
        {past.map((r) => (
          <li key={r.id} className="rounded-lg border px-3 py-2 text-sm">
            <p className="text-foreground">
              {r.requestedBy === "customer" ? "Customer" : "Technician"} asked for {formatVisitSlot(r.to)}{" "}
              <span
                className={cn(
                  "ml-1 rounded-full px-2 py-0.5 text-xs font-semibold",
                  r.status === "approved" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
                )}
              >
                {rescheduleStatusLabels[r.status]}
              </span>
            </p>
            <p className="text-muted-foreground">
              {formatDateTime(new Date(r.createdAt))} · “{r.reason}”
              {r.responseNote ? ` · Reply: “${r.responseNote}”` : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
