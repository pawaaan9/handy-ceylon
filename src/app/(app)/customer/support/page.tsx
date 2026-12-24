import { LifeBuoy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader, PageSkeleton } from "@/components/app-shell/page-header";
import { EmptyState, Pager, SectionError } from "@/components/app-shell/states";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/features/auth/server/dal";
import { CaseList } from "@/features/support/components/case-ui";
import { listOwnCases } from "@/features/support/server/repository";
import { parsePageRequest } from "@/lib/pagination";

export const metadata: Metadata = { title: "Help and support" };

export default function CustomerSupportPage(props: PageProps<"/customer/support">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/customer/support">) {
  const user = await requireRole(["customer"], { from: "/customer/support" });
  const params = await searchParams;
  const page = parsePageRequest(params);
  const result = await listOwnCases(user.uid, page).catch((error) => {
    console.error("[support] customer list failed", error);
    return null;
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Help and support"
        description="Problems you've reported to Handy Ceylon, and where each one stands."
        actions={
          <Button asChild size="lg">
            <Link href="/customer/support/new">Report an issue</Link>
          </Button>
        }
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load your cases. Refresh the page to try again.</SectionError>
      ) : result.items.length === 0 ? (
        <EmptyState icon={LifeBuoy} title="Nothing reported">
          <p>If something goes wrong with a booking, a payment or a technician, tell us and follow it here.</p>
        </EmptyState>
      ) : (
        <>
          <CaseList cases={result.items} />
          <Pager basePath="/customer/support" params={params} page={page} result={result} noun="cases" />
        </>
      )}
    </div>
  );
}
