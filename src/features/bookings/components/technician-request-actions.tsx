"use client";

import { PencilLine, Plus, Power, Send, Trash2, Undo2, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog, FormDialogFooter, useFormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { timeSlotLabels, timeSlots, type TimeSlot } from "@/features/requests/types";
import { addDays, colomboToday } from "@/lib/dates";
import { useT } from "#i18n";

import { MAX_INSPECTION_FEE_LKR, MAX_PROPOSED_VISITS, MAX_VISIT_DAYS_AHEAD, type VisitSlot } from "../schemas";
import {
  acceptUrgentRequestAction,
  declineRequestAction,
  setAvailabilityAction,
  submitVisitOfferAction,
  withdrawRemoteQuotationAction,
  withdrawVisitOfferAction,
} from "../server/actions";

/** Stored availability; only "online" technicians can accept urgent requests. */
export function AvailabilityToggle({ availability }: { availability: "online" | "offline" }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const saved = availability === "online";
  // The slider moves on the tap and goes back if saving fails.
  const [online, setOnline] = useState(saved);
  const [loaded, setLoaded] = useState(saved);
  if (loaded !== saved) {
    setLoaded(saved);
    setOnline(saved);
  }

  function toggle() {
    if (pending) return;
    const next = !online;
    setError(null);
    setOnline(next);
    startTransition(async () => {
      const result = await setAvailabilityAction({ availability: next ? "online" : "offline" }).catch(() => ({
        ok: false as const,
        error: t("We couldn't reach Handy Ceylon. Try again."),
      }));
      if (!result.ok) {
        setError(result.error);
        setOnline(!next);
      }
      router.refresh();
    });
  }

  const side = "relative z-10 flex items-center justify-center gap-2 text-sm font-semibold transition-colors duration-500";
  return (
    <div className="space-y-3">
      <button
        type="button"
        role="switch"
        aria-checked={online}
        aria-label={t("Online for urgent jobs")}
        aria-busy={pending}
        onClick={toggle}
        className={cn(
          "group relative grid h-14 w-full max-w-md cursor-pointer grid-cols-2 rounded-lg border p-1 transition-colors duration-500 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          online ? "border-primary bg-primary" : "border-muted-foreground/40 bg-muted",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-md transition-[translate,background-color,scale] duration-500 ease-spring group-active:scale-x-[0.97] motion-reduce:transition-none",
            online ? "translate-x-full bg-white" : "bg-navy",
          )}
        />
        <span className={cn(side, online ? "text-white" : "text-navy-foreground")}>
          <Power className="size-4" aria-hidden="true" />
          {t("Offline")}
        </span>
        <span className={cn(side, online ? "text-primary" : "text-muted-foreground")}>
          {pending ? <Spinner className="size-4" aria-hidden="true" /> : <Zap className="size-4" aria-hidden="true" />}
          {t("Online")}
        </span>
      </button>
      <p className="flex items-center gap-2 text-sm font-medium text-foreground" aria-live="polite">
        <span className="relative flex size-2.5" aria-hidden="true">
          {online ? <span className="absolute inset-0 animate-ping rounded-[3px] bg-success/60 motion-reduce:animate-none" /> : null}
          <span className={cn("relative size-2.5 rounded-[3px]", online ? "bg-success" : "bg-muted-foreground/50")} />
        </span>
        {online ? t("You're online for urgent jobs") : t("You're offline")}
      </p>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}

const etaOptions = [15, 30, 45, 60, 90, 120, 180, 240];

type Outcome = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };
const unreachable = { ok: false as const, error: "We couldn't reach Handy Ceylon. Check your connection and try again." };

/** Accept (with inspection fee and arrival time) or decline one urgent request. */
export function RequestResponse({
  requestId,
  title,
  canAccept,
  suggestedFeeLkr = null,
}: {
  requestId: string;
  /** What the request is for, as the heading of the pop-up. */
  title: string;
  canAccept: boolean;
  /** The technician's usual visit fee from their profile. */
  suggestedFeeLkr?: number | null;
}) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function decline() {
    setError(null);
    startTransition(async () => {
      const result: Outcome = await declineRequestAction({ requestId }).catch(() => unreachable);
      if (!result.ok) setError(result.error);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap gap-2">
        <FormDialog
          title={t("Accept: {title}", { title })}
          description={t("The customer sees your fee and arrival time before confirming the visit. Quote the repair only after inspecting, and don't start work until they approve it.")}
          trigger={
            <Button size="lg" variant="urgent" disabled={pending || !canAccept}>
              {t("Accept job")}
            </Button>
          }
        >
          <AcceptForm requestId={requestId} suggestedFeeLkr={suggestedFeeLkr} />
        </FormDialog>
        <Button size="lg" variant="ghost" disabled={pending} onClick={decline}>
          {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
          {t("Decline")}
        </Button>
      </div>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}

function AcceptForm({ requestId, suggestedFeeLkr }: { requestId: string; suggestedFeeLkr: number | null }) {
  const t = useT();
  const router = useRouter();
  const dialog = useFormDialog();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { inspectionFeeLkr, etaMinutes, message } = Object.fromEntries(new FormData(event.currentTarget));
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await acceptUrgentRequestAction({ requestId, inspectionFeeLkr, etaMinutes, message }).catch(() => unreachable);
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(("fieldErrors" in result ? result.fieldErrors : undefined) ?? {});
        // Someone else may have taken it: the list is updated once this message has been read.
        dialog?.refreshOnClose();
        return;
      }
      dialog?.close();
      router.push(`/technician/jobs/${result.data.bookingId}?status=accepted`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={Boolean(fieldErrors.inspectionFeeLkr)}>
          <FieldLabel htmlFor={`${id}-fee`}>{t("Inspection fee (LKR)")}</FieldLabel>
          <Input
            id={`${id}-fee`}
            name="inspectionFeeLkr"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={String(suggestedFeeLkr ?? 0)}
            aria-invalid={Boolean(fieldErrors.inspectionFeeLkr)}
            aria-describedby={`${id}-fee-hint`}
          />
          <FieldDescription id={`${id}-fee-hint`}>{t("0 = free. Max {MAX_INSPECTION_FEE_LKR}.", { MAX_INSPECTION_FEE_LKR: MAX_INSPECTION_FEE_LKR.toLocaleString("en-LK") })}</FieldDescription>
          {fieldErrors.inspectionFeeLkr ? <FieldError>{fieldErrors.inspectionFeeLkr}</FieldError> : null}
        </Field>
        <Field data-invalid={Boolean(fieldErrors.etaMinutes)}>
          <FieldLabel htmlFor={`${id}-eta`}>{t("Can arrive in")}</FieldLabel>
          <NativeSelect id={`${id}-eta`} name="etaMinutes" defaultValue="60">
            {etaOptions.map((m) => (
              <option key={m} value={m}>
                {m < 60 ? t("{m} minutes", { m }) : t.n(m / 60, "{n} hour", "{n} hours")}
              </option>
            ))}
          </NativeSelect>
          {fieldErrors.etaMinutes ? <FieldError>{fieldErrors.etaMinutes}</FieldError> : null}
        </Field>
      </div>
      <Field data-invalid={Boolean(fieldErrors.message)}>
        <FieldLabel htmlFor={`${id}-message`}>
          {t("Message")}{" "}<span className="font-normal text-muted-foreground">{t("(optional)")}</span>
        </FieldLabel>
        <Input id={`${id}-message`} name="message" maxLength={300} placeholder={t("e.g. I'll bring a replacement trap")} />
        {fieldErrors.message ? <FieldError>{fieldErrors.message}</FieldError> : null}
      </Field>
      {error && !Object.values(fieldErrors).includes(error) ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending}>{t("Accept job")}</FormDialogFooter>
    </form>
  );
}

type VisitOfferProps = {
  requestId: string;
  existing: { inspectionFeeLkr: number; proposedVisits: VisitSlot[]; message: string | null } | null;
  /** The technician's usual visit fee from their profile. */
  suggestedFeeLkr?: number | null;
};

/** Technician Visit: offer a visit fee (visit and inspection only) and up to three visit times. */
export function VisitOfferDialog(props: VisitOfferProps) {
  const t = useT();
  return (
    <FormDialog
      size="lg"
      title={props.existing ? t("Change your offer") : t("Offer a visit")}
      description={t("The customer compares visit fees, times and profiles, then chooses one technician.")}
      trigger={
        <Button size="lg" variant={props.existing ? "outline" : "default"}>
          {props.existing ? <PencilLine data-icon="inline-start" aria-hidden="true" /> : <Send data-icon="inline-start" aria-hidden="true" />}
          {props.existing ? t("Change offer") : t("Offer a visit")}
        </Button>
      }
    >
      <VisitOfferForm {...props} />
    </FormDialog>
  );
}

function VisitOfferForm({ requestId, existing, suggestedFeeLkr = null }: VisitOfferProps) {
  const t = useT();
  const router = useRouter();
  const dialog = useFormDialog();
  const [pending, startTransition] = useTransition();
  const [fee, setFee] = useState(String(existing?.inspectionFeeLkr ?? suggestedFeeLkr ?? 0));
  const [slots, setSlots] = useState<{ date: string; timeSlot: TimeSlot | "" }[]>(
    existing?.proposedVisits.length ? existing.proposedVisits : [{ date: "", timeSlot: "" }],
  );
  const [message, setMessage] = useState(existing?.message ?? "");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const today = colomboToday();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result: Outcome = await submitVisitOfferAction({
        requestId,
        inspectionFeeLkr: fee,
        proposedVisits: slots,
        message,
      }).catch(() => unreachable);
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

  const slotError = (i: number) => fieldErrors[`proposedVisits.${i}.date`] ?? fieldErrors[`proposedVisits.${i}.timeSlot`];

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field data-invalid={Boolean(fieldErrors.inspectionFeeLkr)}>
        <FieldLabel htmlFor="offer-fee">{t("Visit fee (LKR)")}</FieldLabel>
        <Input id="offer-fee" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} aria-invalid={Boolean(fieldErrors.inspectionFeeLkr)} />
        <FieldDescription>
          {t("Covers the visit and inspection only — quote repairs separately after inspecting. 0 = free, max {MAX_INSPECTION_FEE_LKR}.", { MAX_INSPECTION_FEE_LKR: MAX_INSPECTION_FEE_LKR.toLocaleString("en-LK") })}
        </FieldDescription>
        {fieldErrors.inspectionFeeLkr ? <FieldError>{fieldErrors.inspectionFeeLkr}</FieldError> : null}
      </Field>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-foreground">{t("When can you visit?")}</legend>
        {slots.map((slot, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[11rem_1fr_auto] sm:items-start">
            <div>
              <label htmlFor={`slot-date-${i}`} className="sr-only">{t("Visit {i} date", { i: i + 1 })}</label>
              <Input
                id={`slot-date-${i}`}
                type="date"
                min={today}
                max={addDays(today, MAX_VISIT_DAYS_AHEAD)}
                value={slot.date}
                onChange={(e) => setSlots((s) => s.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))}
                aria-invalid={Boolean(slotError(i))}
              />
            </div>
            <div>
              <label htmlFor={`slot-time-${i}`} className="sr-only">{t("Visit {i} time", { i: i + 1 })}</label>
              <NativeSelect
                id={`slot-time-${i}`}
                value={slot.timeSlot}
                onChange={(e) => setSlots((s) => s.map((x, j) => (j === i ? { ...x, timeSlot: e.target.value as TimeSlot } : x)))}
              >
                <option value="" disabled>{t("Select a time")}</option>
                {timeSlots.map((each) => (
                  <option key={each} value={each}>{t(timeSlotLabels[each])}</option>
                ))}
              </NativeSelect>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={slots.length === 1}
              onClick={() => setSlots((s) => s.filter((_, j) => j !== i))}
              aria-label={t("Remove visit time {i}", { i: i + 1 })}
            >
              <Trash2 aria-hidden="true" />
            </Button>
            {slotError(i) ? <FieldError className="sm:col-span-3">{slotError(i)}</FieldError> : null}
          </div>
        ))}
        {fieldErrors.proposedVisits ? <FieldError>{fieldErrors.proposedVisits}</FieldError> : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={slots.length >= MAX_PROPOSED_VISITS}
          onClick={() => setSlots((s) => [...s, { date: "", timeSlot: "" }])}
        >
          <Plus data-icon="inline-start" aria-hidden="true" />
          {t("Add another time")}
        </Button>
      </fieldset>

      <Field>
        <FieldLabel htmlFor="offer-msg">
          {t("Message")}{" "}<span className="font-normal text-muted-foreground">{t("(optional)")}</span>
        </FieldLabel>
        <Input id="offer-msg" maxLength={300} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t("e.g. I'll bring a moisture meter to check the wall")} />
      </Field>

      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
      <FormDialogFooter pending={pending}>{existing ? t("Update offer") : t("Send offer")}</FormDialogFooter>
    </form>
  );
}

/** Withdraw a pending visit offer or a pending online quotation. */
export function WithdrawResponseButton({ requestId, quotationId }: { requestId?: string; quotationId?: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="ghost"
        size="lg"
        className="text-destructive hover:text-destructive"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result: Outcome = await (quotationId
              ? withdrawRemoteQuotationAction({ quotationId })
              : withdrawVisitOfferAction({ requestId })
            ).catch(() => unreachable);
            if (!result.ok) setError(result.error);
            router.refresh();
          })
        }
      >
        {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Undo2 data-icon="inline-start" aria-hidden="true" />}
        {quotationId ? t("Withdraw quotation") : t("Withdraw offer")}
      </Button>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}

/** Pass on a request so it leaves your list. */
export function DeclineRequestButton({ requestId }: { requestId: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="ghost"
        size="lg"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result: Outcome = await declineRequestAction({ requestId }).catch(() => unreachable);
            if (!result.ok) {
              setError(result.error);
              return;
            }
            router.push("/technician/requests");
          })
        }
      >
        {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
        {t("Not for me")}
      </Button>
      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}
