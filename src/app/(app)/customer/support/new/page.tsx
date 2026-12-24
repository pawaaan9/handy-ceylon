import { ArrowLeft, Briefcase } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/app-shell/states";
import { EvidenceForm } from "@/features/attachments/components/evidence-form";
import { requireRole } from "@/features/auth/server/dal";
import { listBookingsPage } from "@/features/bookings/server/repository";
import { openCaseAction } from "@/features/support/server/actions";
import { MAX_SUPPORT_FILES, supportCategories, supportCategoryLabels } from "@/features/support/types";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Report an issue" };

export default function NewCasePage(props: PageProps<"/customer/support/new">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/customer/support/new">) {
  const user = await requireRole(["customer"], { from: "/customer/support/new" });
  const { booking } = await searchParams;
  const bookings = (await listBookingsPage({ role: "customer", uid: user.uid }, "all", { after: null, trail: [] }, 50)).items;
  // The server checks again that the booking is theirs; this only pre-selects it.
  const chosen = bookings.find((b) => b.id === booking);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link href="/customer/support" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Help and support
      </Link>
      <PageHeader title="Report an issue" description="Only Handy Ceylon sees this. The technician isn't told that you wrote to us." />
      {bookings.length === 0 ? (
        <EmptyState icon={Briefcase} title="No bookings yet">
          <p>You can report an issue about a booking once a technician has taken your job.</p>
        </EmptyState>
      ) : (
        <Panel>
          <EvidenceForm
            action={openCaseAction}
            uid={user.uid}
            fields={[
              {
                name: "bookingId",
                label: "Which booking?",
                type: "select",
                defaultValue: chosen?.id ?? bookings[0].id,
                options: bookings.map((b) => ({ value: b.id, label: `${b.title} (${formatDate(b.createdAt)})` })),
              },
              {
                name: "category",
                label: "What is it about?",
                type: "select",
                options: supportCategories.map((value) => ({ value, label: supportCategoryLabels[value] })),
              },
              {
                name: "description",
                label: "What happened?",
                type: "textarea",
                maxLength: 2000,
                description: "Include dates, amounts and what you'd like us to do. Never include card numbers or passwords.",
              },
            ]}
            maxFiles={MAX_SUPPORT_FILES}
            submitLabel="Send to Handy Ceylon"
            doneBase="/customer/support"
          />
          <p className="mt-5 text-sm text-muted-foreground">
            Reporting an issue doesn&apos;t cancel the job or start a refund by itself. We read it and reply on the case.
          </p>
        </Panel>
      )}
    </div>
  );
}
