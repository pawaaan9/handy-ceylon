"use client";

import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { FormAlert } from "@/components/forms/form-alert";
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
import { Radio } from "@/components/ui/radio";
import { Spinner } from "@/components/ui/spinner";
import { formatLkr } from "@/lib/format";
import { useT } from "#i18n";

import type { VisitSlot } from "../schemas";
import { selectRemoteQuotationAction, selectVisitOfferAction } from "../server/actions";
import { formatVisitSlot } from "./visit-slot";

type Result = { ok: true } | { ok: false; error: string };

/** Shared confirm-then-select flow. The server re-checks everything in a transaction. */
function SelectDialog({
  trigger,
  title,
  description,
  confirmLabel,
  disabled,
  onConfirm,
}: {
  trigger: string;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm: () => Promise<Result>;
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await onConfirm().catch(() => ({
        ok: false as const,
        error: t("We couldn't reach Handy Ceylon. Check your connection and try again — you won't be booked twice."),
      }));
      if (!result.ok) {
        setError(result.error);
        router.refresh();
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={(v) => !pending && setOpen(v)}>
      <AlertDialogTrigger asChild>
        <Button size="lg" disabled={disabled}>
          <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
          {trigger}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>{t("Not yet")}</AlertDialogCancel>
          <Button disabled={pending} onClick={confirm} aria-busy={pending}>
            {pending ? <Spinner data-icon="inline-start" aria-hidden="true" /> : null}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Technician Visit: pick one of the technician's visit times, then select the offer. */
export function SelectOfferForm({
  requestId,
  technicianId,
  technicianName,
  proposedVisits,
  inspectionFeeLkr,
}: {
  requestId: string;
  technicianId: string;
  technicianName: string;
  proposedVisits: VisitSlot[];
  inspectionFeeLkr: number;
}) {
  const t = useT();
  const [picked, setPicked] = useState(0);
  // The list can get shorter while the page is open, when the technician edits their offer.
  const visitIndex = picked < proposedVisits.length ? picked : 0;
  const chosen = proposedVisits[visitIndex];
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="text-sm font-medium text-foreground">{t("Visit times offered")}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {proposedVisits.map((slot, i) => (
            <label
              key={`${slot.date}-${slot.timeSlot}`}
              className="flex cursor-pointer items-start gap-2 rounded-md border bg-card p-2.5 text-sm transition-colors duration-300 hover:border-primary/40 has-[:checked]:border-primary has-[:checked]:bg-brand-soft has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
            >
              <Radio name={`visit-${technicianId}`} checked={visitIndex === i} onChange={() => setPicked(i)} />
              {formatVisitSlot(slot, t)}
            </label>
          ))}
        </div>
      </fieldset>
      <SelectDialog
        trigger={t("Choose {technicianName}", { technicianName })}
        title={t("Book a visit with {technicianName}?", { technicianName })}
        confirmLabel={t("Book visit")}
        description={
          <>
            <p>
              {t.rich("Visit: <b>{chosen}</b>", { b: (text) => <strong>{text}</strong> }, { chosen: chosen ? formatVisitSlot(chosen, t) : "—" })}
            </p>
            <p>
              {t.rich("Visit fee: <b>{inspectionFee}</b>. This covers the visit and inspection only — repairs are quoted separately after the inspection, and nothing starts until you approve that quotation.", { b: (text) => <strong>{text}</strong> }, { inspectionFee: inspectionFeeLkr > 0 ? formatLkr(inspectionFeeLkr) : t("Free") })}
            </p>
            <p>{t("Other technicians' offers will be closed.")}</p>
          </>
        }
        onConfirm={async () => {
          // Sent as shown here, so an offer changed in the meantime is refused rather than booked.
          const r = await selectVisitOfferAction({ requestId, technicianId, visit: chosen, inspectionFeeLkr });
          return r.ok ? { ok: true } : { ok: false, error: r.error };
        }}
      />
    </div>
  );
}

/** Quote Online: select one quotation, confirming the job at its price. */
export function SelectQuotationButton({
  quotationId,
  technicianName,
  totalLkr,
  disabled,
}: {
  quotationId: string;
  technicianName: string;
  totalLkr: number;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <SelectDialog
      trigger={t("Select this quotation")}
      title={t("Select {technicianName}'s quotation?", { technicianName })}
      confirmLabel={t("Confirm job at {total}", { total: formatLkr(totalLkr) })}
      disabled={disabled}
      description={
        <>
          <p>
            {t.rich("This confirms the job at <b>{total}</b> for the scope described in the quotation.", { b: (text) => <strong>{text}</strong> }, { total: formatLkr(totalLkr) })}
          </p>
          <p>
            {t("If the technician finds different conditions on site, they must send a revised quotation with a reason, and no extra paid work happens until you approve it.")}
          </p>
          <p>{t("Other quotations will be closed.")}</p>
        </>
      }
      onConfirm={async () => {
        const r = await selectRemoteQuotationAction({ quotationId });
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      }}
    />
  );
}
