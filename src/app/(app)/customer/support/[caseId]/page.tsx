import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { requireRole } from "@/features/auth/server/dal";
import { BookingStatusBadge } from "@/features/bookings/components/booking-display";
import { CaseStatusBadge, CaseTimeline, caseTopic } from "@/features/support/components/case-ui";
import { ReplyForm } from "@/features/support/components/reply-form";
import { caseIdSchema } from "@/features/support/schemas";
import { withdrawCaseAction } from "@/features/support/server/actions";
import { getCase } from "@/features/support/server/repository";
import { caseResolutionLabels } from "@/features/support/types";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Support case" };

export default function CustomerCasePage(props: PageProps<"/customer/support/[caseId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/customer/support/[caseId]">) {
  const { caseId } = await params;
  const user = await requireRole(["customer"], { from: `/customer/support/${caseId}` });
  const id = caseIdSchema.safeParse(caseId);
  // Someone else's case is indistinguishable from a missing one.
  const found = id.success ? await getCase({ uid: user.uid, role: "customer" }, id.data) : null;
  if (!found) notFound();
  const shared = found.kind === "completion_dispute";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/customer/support" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> All cases
      </Link>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{caseTopic(found)}</h1>
          <CaseStatusBadge status={found.status} forCustomer />
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <Link href={`/customer/bookings/${found.bookingId}`} className="font-medium text-primary hover:underline">
            {found.title}
          </Link>
          {found.bookingStatus ? <BookingStatusBadge status={found.bookingStatus} /> : null}
        </p>
      </div>

      {found.status === "resolved" && found.resolution ? (
        <FormAlert tone="success" title={caseResolutionLabels[found.resolution]}>
          <p className="break-words whitespace-pre-line">{found.resolutionNote}</p>
          {found.resolvedAt ? <p className="mt-1 text-xs">{formatDateTime(new Date(found.resolvedAt))}</p> : null}
        </FormAlert>
      ) : shared ? (
        <FormAlert tone="info" title="The job stays open until this is settled">
          The technician can put it right and ask you to check again, or you can confirm the job on its{" "}
          <Link href={`/customer/bookings/${found.bookingId}`} className="font-medium underline">
            booking page
          </Link>
          . If you can&apos;t agree, Handy Ceylon decides.
        </FormAlert>
      ) : null}

      <Panel
        title="What happened"
        description={shared ? "The technician sees everything here too." : "Between you and Handy Ceylon. The technician can't see it."}
      >
        <CaseTimeline events={found.events} />
      </Panel>

      {found.allowed.reply ? (
        <Panel>
          <div className="space-y-6">
            <ReplyForm caseId={found.id} uid={user.uid} sharedWith={shared ? "the technician and Handy Ceylon" : "Handy Ceylon only"} />
            {found.allowed.withdraw ? (
              <ActionForm
                action={withdrawCaseAction}
                values={{ caseId: found.id }}
                openLabel="I don't need help any more"
                title="Close this case?"
                submitLabel="Close the case"
                intro="We'll stop looking into it. You can always open a new case."
                tone="outline"
              />
            ) : null}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
