import Link from "next/link";

import { Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { EvidenceForm } from "@/features/attachments/components/evidence-form";
import { FileList } from "@/features/attachments/components/file-list";
import { CaseStatusBadge, CaseTimeline } from "@/features/support/components/case-ui";
import { ReplyForm } from "@/features/support/components/reply-form";
import { getCase } from "@/features/support/server/repository";
import { formatDateTime, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getT } from "@/i18n/server";
import { useT } from "#i18n";

import { MAX_PROBLEM_FILES, completionPhotoKinds } from "../schemas";
import { confirmCompletionAction, decideCompletionAction, disputeCompletionAction, withdrawCompletionAction } from "../server/actions";
import { completionStatusLabels, type CompletionStatus } from "../types";
import type { BookingView, CompletionView } from "../views";
import { CompletionDialog } from "./completion-form";

const tones: Record<CompletionStatus, string> = {
  waiting: "bg-urgent-soft text-urgent",
  accepted: "bg-success/10 text-success",
  disputed: "bg-destructive/10 text-destructive",
  withdrawn: "bg-muted text-muted-foreground",
  closed: "bg-muted text-muted-foreground",
};
const deciders = { customer: "the customer", technician: "the technician", admin: "Handy Ceylon" };

/** Finishing the job: the technician's requests with their evidence, and what this person can do about them. */
export async function CompletionPanel({
  booking,
  audience,
  viewerUid,
}: {
  booking: BookingView;
  audience: "customer" | "technician" | "admin";
  viewerUid: string;
}) {
  const t = await getT();
  const { allowed, completions } = booking;
  if (!allowed.requestCompletion && completions.length === 0) return null;
  const disputed = booking.status === "completion_disputed";
  const price = booking.agreedTotalLkr;
  // The technician follows the disagreement here; customers and administrators have a page for it.
  const dispute =
    audience === "technician" && booking.disputeCaseId ? await getCase({ uid: viewerUid, role: "technician" }, booking.disputeCaseId) : null;

  return (
    <>
      <Panel
        title={disputed ? t("Problem with the finished work") : t("Finishing the job")}
        description={t("The job is completed only when the customer confirms it, or Handy Ceylon decides.")}
      >
        <div className="space-y-5">
          {allowed.answerCompletionId ? (
            <div className="space-y-4 rounded-md border border-urgent/30 bg-urgent-soft p-4">
              <div>
                <p className="font-semibold text-foreground">{disputed ? t("Has the problem been sorted out?") : t("Is the job finished?")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {disputed
                    ? t("The technician can put it right and ask you again. If you're happy with the work now, you can confirm it here.")
                    : price !== null
                      ? t("Check the work first. Confirming completes the job at the agreed {price} and makes anything left to pay due.", { price: formatLkr(price) })
                      : t("Check the work first. Confirming completes the job and makes anything left to pay due.")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionForm
                  action={confirmCompletionAction}
                  values={{ bookingId: booking.id, completionId: allowed.answerCompletionId }}
                  openLabel={t("Confirm it's finished")}
                  title={t("Is the job finished?")}
                  submitLabel={t("Yes, the job is finished")}
                  intro={t("This can't be undone. You can still ask Handy Ceylon for help with the job afterwards.")}
                />
                {disputed ? null : (
                  <EvidenceForm
                    action={disputeCompletionAction}
                    uid={viewerUid}
                    values={{ bookingId: booking.id, completionId: allowed.answerCompletionId }}
                    fields={[
                      {
                        name: "description",
                        label: t("What isn't right?"),
                        type: "textarea",
                        maxLength: 2000,
                        placeholder: t("e.g. The new tap still drips when it's fully closed."),
                      },
                    ]}
                    maxFiles={MAX_PROBLEM_FILES}
                    openLabel={t("Report a problem")}
                    submitLabel={t("Send")}
                    tone="outline"
                    intro={t("Your technician and Handy Ceylon will both see this and any photos. The job stays open and nothing more is due until it's settled.")}
                  />
                )}
              </div>
            </div>
          ) : null}

          {allowed.requestCompletion ? (
            <CompletionDialog bookingId={booking.id} uid={viewerUid} again={disputed} />
          ) : null}
          {allowed.withdrawCompletionId ? (
            <ActionForm
              action={withdrawCompletionAction}
              values={{ bookingId: booking.id, completionId: allowed.withdrawCompletionId }}
              openLabel={t("I'm still working on it")}
              title={t("Take back the completion request")}
              submitLabel={t("Take the request back")}
              intro={t("The job goes back to work in progress. Ask again when it's finished, or send a revised quotation if the scope changed.")}
              tone="outline"
            />
          ) : null}

          {allowed.decideCompletion ? <CompletionDecision bookingId={booking.id} /> : null}

          {booking.disputeCaseId && audience !== "technician" ? (
            <p className="text-sm">
              <Link
                href={audience === "admin" ? `/admin/support/${booking.disputeCaseId}` : `/customer/support/${booking.disputeCaseId}`}
                className="font-medium text-primary hover:underline"
              >
                {audience === "admin" ? t("Open the support case") : t("Follow the problem you reported")}
              </Link>
            </p>
          ) : null}

          {completions.length > 0 ? (
            <ol className="divide-y border-t" aria-label={t("Completion requests, newest first")}>
              {completions.map((c) => (
                <CompletionItem key={c.id} completion={c} />
              ))}
            </ol>
          ) : null}
        </div>
      </Panel>

      {dispute ? (
        <Panel title={t("What the customer reported")} description={t("The customer and Handy Ceylon see everything here.")}>
          <div className="space-y-5">
            <CaseStatusBadge status={dispute.status} />
            <CaseTimeline events={dispute.events} />
            {dispute.allowed.reply ? (
              <ReplyForm caseId={dispute.id} uid={viewerUid} sharedWith={t("the customer and Handy Ceylon")} />
            ) : null}
          </div>
        </Panel>
      ) : null}
    </>
  );
}

/** An administrator settles whether the job is finished. Used on the job and on its support case. */
export function CompletionDecision({ bookingId }: { bookingId: string }) {
  const t = useT();
  return (
    <ActionForm
      action={decideCompletionAction}
      values={{ bookingId }}
      openLabel={t("Decide what happens to the job")}
      submitLabel={t("Save decision")}
      intro={t("The customer and the technician both see your explanation. No money moves: refunds and price reductions are separate decisions.")}
      fields={[
        {
          name: "outcome",
          label: t("Decision"),
          type: "select",
          defaultValue: "return_to_work",
          options: [
            { value: "return_to_work", label: t("The technician carries on with the work") },
            { value: "completed", label: t("The job is finished") },
            { value: "cancelled", label: t("Cancel the job (nothing is charged)") },
          ],
        },
        { name: "note", label: t("Explanation"), type: "textarea", maxLength: 300 },
      ]}
    />
  );
}

function CompletionItem({ completion: c }: { completion: CompletionView }) {
  const t = useT();
  return (
    <li className="space-y-3 pt-4 pb-4 text-sm last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-foreground">
          {c.number > 1 ? t("Request {number}", { number: c.number }) : t("Completion request")}
          <span className="font-normal text-muted-foreground"> · {formatDateTime(new Date(c.requestedAt), t.locale)}</span>
        </p>
        <span className={cn("rounded-sm px-2.5 py-0.5 text-xs font-semibold", tones[c.status])}>{t(completionStatusLabels[c.status])}</span>
      </div>
      <p className="break-words whitespace-pre-line text-foreground">{c.notes}</p>
      <p className="text-muted-foreground">{t("Agreed price at the time: {agreedTotal}", { agreedTotal: formatLkr(c.agreedTotalLkr) })}</p>
      {completionPhotoKinds.map((kind) => {
        const photos = c.photos.filter((p) => p.kind === kind);
        return photos.length > 0 ? (
          <div key={kind} className="space-y-1.5">
            <p className="font-medium text-foreground">{kind === "before" ? t("Before") : t("After")}</p>
            <FileList files={photos} label={kind === "before" ? t("Photos before the work") : t("Photos after the work")} />
          </div>
        ) : null;
      })}
      {c.decisionNote && c.decidedByRole ? (
        <FormAlert tone="info" title={t("From {decider}", { decider: t(deciders[c.decidedByRole]) })}>
          <p className="break-words whitespace-pre-line">{c.decisionNote}</p>
        </FormAlert>
      ) : null}
    </li>
  );
}
