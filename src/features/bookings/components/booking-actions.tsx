"use client";

import { CheckCircle2, Hammer, MapPinCheck, Navigation, PencilLine, ThumbsDown, ThumbsUp, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { FormDialog } from "@/components/forms/form-dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { formatLkr } from "@/lib/format";
import { useT } from "#i18n";

import type { BookingStep } from "../schemas";
import { bookingStepAction, cancelBookingAction, decideQuotationAction } from "../server/actions";
import type { BookingView } from "../views";
import { QuotationForm } from "./quotation-form";

const stepButtons: Record<BookingStep, { label: string; icon: typeof Navigation }> = {
  confirm_visit: { label: "Confirm visit", icon: CheckCircle2 },
  start_travel: { label: "I'm on my way", icon: Navigation },
  arrive: { label: "I've arrived", icon: MapPinCheck },
  start_work: { label: "Start work", icon: Hammer },
};

/**
 * Only the actions the server listed in `booking.allowed` are rendered, and
 * the server re-checks each one, so a stale page can't skip a step.
 */
export function BookingActions({ booking, audience }: { booking: BookingView; audience: "customer" | "technician" }) {
  const t = useT();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { allowed } = booking;

  function run(key: string, action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    setBusy(key);
    startTransition(async () => {
      let result;
      try {
        result = await action();
      } catch {
        result = { ok: false, error: t("We couldn't reach Handy Ceylon. Check your connection and try again.") };
      }
      setBusy(null);
      if (!result.ok) {
        setError(result.error ?? t("Something went wrong."));
        router.refresh();
        return;
      }
      router.refresh();
    });
  }

  const step = (s: BookingStep) => run(s, () => bookingStepAction({ bookingId: booking.id, step: s }));
  const otherSteps = allowed.steps.filter((s) => s !== "confirm_visit");

  return (
    <div className="space-y-4">
      {allowed.steps.includes("confirm_visit") ? (
        <div className="rounded-md border border-primary/30 bg-brand-soft p-4">
          <p className="font-semibold text-foreground">
            {booking.inspectionFeeLkr > 0
              ? t("Inspection fee: {inspectionFee}", { inspectionFee: formatLkr(booking.inspectionFeeLkr) })
              : t("Free inspection — no visit fee")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {[
              booking.etaMinutes ? t("The technician can arrive in about {etaMinutes} minutes.", { etaMinutes: booking.etaMinutes }) : null,
              t("They'll inspect and send you an itemized quotation. No repair work starts until you approve it."),
              booking.inspectionFeeLkr > 0 ? t("If you don't approve it, you pay only the inspection fee.") : null,
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
          <Button className="mt-4" size="lg" disabled={pending} onClick={() => step("confirm_visit")}>
            {busy === "confirm_visit" ? (
              <Spinner data-icon="inline-start" aria-hidden="true" />
            ) : (
              <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
            )}
            {booking.inspectionFeeLkr > 0 ? t("Confirm visit and {inspectionFee} fee", { inspectionFee: formatLkr(booking.inspectionFeeLkr) }) : t("Confirm visit")}
          </Button>
        </div>
      ) : null}

      {allowed.decideQuotationId ? (
        <div className="rounded-md border border-urgent/30 bg-urgent-soft p-4">
          <p className="font-semibold text-foreground">
            {allowed.quotationIsPriceChange ? t("Approve the revised price?") : t("Approve this quotation?")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Approving confirms the job at {total}. {value}", { total: formatLkr(booking.quotations[0]?.totalLkr ?? 0), value: allowed.quotationIsPriceChange
              ? t("Until you approve, the technician may not do the extra work; your earlier approved quotation stays on record.")
              : t("The technician starts paid work only after you approve.") })}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              size="lg"
              disabled={pending}
              onClick={() =>
                run("approve", () =>
                  decideQuotationAction({ quotationId: allowed.decideQuotationId, decision: "approve", reason: "" }),
                )
              }
            >
              {busy === "approve" ? (
                <Spinner data-icon="inline-start" aria-hidden="true" />
              ) : (
                <ThumbsUp data-icon="inline-start" aria-hidden="true" />
              )}
              {t("Approve and confirm")}
            </Button>
            <ActionForm
              action={decideQuotationAction}
              values={{ quotationId: allowed.decideQuotationId, decision: "request_revision" }}
              fields={[
                {
                  name: "reason",
                  label: t("What should the technician change?"),
                  type: "textarea",
                  placeholder: t("e.g. Can you use a local brand of pipe to bring the materials cost down?"),
                },
              ]}
              openLabel={t("Request a revision")}
              openIcon={<PencilLine data-icon="inline-start" aria-hidden="true" />}
              submitLabel={t("Ask for a revision")}
              tone="outline"
            />
            <ActionForm
              action={decideQuotationAction}
              values={{ quotationId: allowed.decideQuotationId, decision: "reject" }}
              fields={[
                {
                  name: "reason",
                  label: t("Why are you rejecting it?"),
                  type: "textarea",
                  placeholder: t("e.g. The price is more than I can spend right now."),
                },
              ]}
              openLabel={t("Reject")}
              openIcon={<ThumbsDown data-icon="inline-start" aria-hidden="true" />}
              title={t("Reject this quotation")}
              submitLabel={t("Reject and cancel job")}
              tone="destructive"
              intro={t("Rejecting cancels the job.{value}", { value: allowed.cancel?.inspectionFeeDue
                  ? t(" The agreed visit fee of {inspectionFee} is still due because the technician has inspected.", { inspectionFee: formatLkr(booking.inspectionFeeLkr) })
                  : "" })}
            />
          </div>
        </div>
      ) : null}

      {allowed.submitQuotation && audience === "technician" ? (
        <div className="rounded-md border p-4">
          <p className="font-semibold text-foreground">
            {allowed.quotationIsPriceChange
              ? t("Scope or price changed? Send a revised quotation")
              : booking.status === "quote_rejected"
                ? t("Send a revised quotation")
                : t("Inspection findings and quotation")}
          </p>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">
            {allowed.quotationIsPriceChange
              ? t("The accepted quotation stays on record. Explain what's different on site and itemize the full revised price; the customer must approve it before you do any extra paid work.")
              : t("Itemize labour, materials and any additional charges. Don't start repairs until the customer approves.")}
            {booking.inspectionFeeLkr > 0
              ? t(" The agreed visit fee ({inspectionFee}) is added automatically.", { inspectionFee: formatLkr(booking.inspectionFeeLkr) })
              : ""}
          </p>
          <FormDialog
            size="xl"
            title={allowed.quotationIsPriceChange || booking.status === "quote_rejected" ? t("Revised quotation") : t("Findings and quotation")}
            description={t("The customer sees this and has to approve it before any paid work.")}
            trigger={
              <Button size="lg" variant={allowed.quotationIsPriceChange ? "outline" : "default"}>
                <PencilLine data-icon="inline-start" aria-hidden="true" />
                {allowed.quotationIsPriceChange || booking.status === "quote_rejected" ? t("Write a revised quotation") : t("Write the quotation")}
              </Button>
            }
          >
            <QuotationForm
              bookingId={booking.id}
              inspectionFeeLkr={booking.inspectionFeeLkr}
              priceChange={allowed.quotationIsPriceChange}
            />
          </FormDialog>
        </div>
      ) : null}

      {otherSteps.length > 0 || allowed.cancel ? (
        <div className="flex flex-wrap gap-2">
          {otherSteps.map((s) => {
            const { label, icon: Icon } = stepButtons[s];
            return (
              <Button key={s} size="lg" disabled={pending} onClick={() => step(s)}>
                {busy === s ? <Spinner data-icon="inline-start" aria-hidden="true" /> : <Icon data-icon="inline-start" aria-hidden="true" />}
                {t(label)}
              </Button>
            );
          })}
          {allowed.cancel ? (
            <CancelBookingDialog
              booking={booking}
              audience={audience}
              disabled={pending}
              onCancelled={() => router.refresh()}
            />
          ) : null}
        </div>
      ) : null}

      {error ? <FormAlert tone="error">{error}</FormAlert> : null}
    </div>
  );
}

function CancelBookingDialog({
  booking,
  audience,
  disabled,
  onCancelled,
}: {
  booking: BookingView;
  audience: "customer" | "technician";
  disabled: boolean;
  onCancelled: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const outcome = booking.allowed.cancel!;

  function confirm() {
    setError(null);
    if (reason.trim().length < 5) {
      setError(t("Tell us briefly why (at least 5 characters)"));
      return;
    }
    startTransition(async () => {
      const result = await cancelBookingAction({ bookingId: booking.id, reason }).catch(() => ({
        ok: false as const,
        error: t("We couldn't reach Handy Ceylon. Check your connection and try again."),
      }));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(false);
      onCancelled();
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="lg" className="text-destructive hover:text-destructive" disabled={disabled}>
          <XCircle data-icon="inline-start" aria-hidden="true" />
          {audience === "technician" && outcome.reopensRequest ? t("Withdraw from job") : t("Cancel job")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {audience === "technician" && outcome.reopensRequest ? t("Withdraw from this job?") : t("Cancel this job?")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {outcome.reopensRequest
              ? t("The request reopens so another available technician can accept it.")
              : t("This closes the job and its request. It can't be undone.")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {outcome.inspectionFeeDue ? (
          <FormAlert tone="info">
            {t("The inspection has been done, so the agreed inspection fee of {inspectionFee} is still due.", { inspectionFee: formatLkr(booking.inspectionFeeLkr) })}
          </FormAlert>
        ) : null}
        <Field data-invalid={Boolean(error)}>
          <FieldLabel htmlFor="cancel-booking-reason">{t("Reason")}</FieldLabel>
          <Textarea
            id="cancel-booking-reason"
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={Boolean(error)}
          />
          {error ? <FieldError>{error}</FieldError> : null}
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("Keep job")}</AlertDialogCancel>
          <Button variant="destructive" disabled={pending} onClick={confirm} aria-busy={pending}>
            {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
            {audience === "technician" && outcome.reopensRequest ? t("Withdraw") : t("Cancel job")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
