import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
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
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Support case") };
}

export default function CustomerCasePage(props: PageProps<"/[lang]/customer/support/[caseId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ params }: PageProps<"/[lang]/customer/support/[caseId]">) {
  const t = await getT();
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
        <ArrowLeft className="size-4" aria-hidden="true" />{" "}{t("All cases")}
      </Link>
      <PageHeader
        title={t(caseTopic(found))}
        description={
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link href={`/customer/bookings/${found.bookingId}`} className="font-medium text-primary hover:underline">
              {found.title}
            </Link>
            {found.bookingStatus ? <BookingStatusBadge status={found.bookingStatus} /> : null}
          </p>
        }
        actions={<CaseStatusBadge status={found.status} forCustomer />}
      />

      {found.status === "resolved" && found.resolution ? (
        <FormAlert tone="success" title={t(caseResolutionLabels[found.resolution])}>
          <p className="break-words whitespace-pre-line">{found.resolutionNote}</p>
          {found.resolvedAt ? <p className="mt-1 text-xs">{formatDateTime(new Date(found.resolvedAt), t.locale)}</p> : null}
        </FormAlert>
      ) : shared ? (
        <FormAlert tone="info" title={t("The job stays open until this is settled")}>
          {t.rich("The technician can put it right and ask you to check again, or you can confirm the job on its <a>booking page</a>. If you can't agree, Handy Ceylon decides.", { a: (text) => <Link href={`/customer/bookings/${found.bookingId}`} className="font-medium underline">{text}</Link> })}
        </FormAlert>
      ) : null}

      <Panel
        title={t("What happened")}
        description={shared ? t("The technician sees everything here too.") : t("Between you and Handy Ceylon. The technician can't see it.")}
      >
        <CaseTimeline events={found.events} />
      </Panel>

      {found.allowed.reply ? (
        <Panel>
          <div className="space-y-6">
            <ReplyForm caseId={found.id} uid={user.uid} sharedWith={shared ? t("the technician and Handy Ceylon") : t("Handy Ceylon only")} />
            {found.allowed.withdraw ? (
              <ActionForm
                action={withdrawCaseAction}
                values={{ caseId: found.id }}
                openLabel={t("I don't need help any more")}
                title={t("Close this case?")}
                submitLabel={t("Close the case")}
                intro={t("We'll stop looking into it. You can always open a new case.")}
                tone="outline"
              />
            ) : null}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
