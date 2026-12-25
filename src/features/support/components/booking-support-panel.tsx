import Link from "next/link";

import { Panel } from "@/components/app-shell/page-header";
import { getT } from "@/i18n/server";

import { listCasesForBooking } from "../server/repository";
import { CaseStatusBadge, caseTopic } from "./case-ui";
import { ReportIssue } from "./report-issue";

/** The customer's cases about one booking, and the way to open another. */
export async function BookingSupportPanel({ bookingId, customerUid }: { bookingId: string; customerUid: string }) {
  const t = await getT();
  const cases = await listCasesForBooking(customerUid, bookingId).catch((error) => {
    console.error("[support] booking cases failed", error);
    return [];
  });
  return (
    <Panel title={t("Need help with this job?")} description={t("Tell Handy Ceylon about a problem with the booking, a payment or the technician.")}>
      <div className="space-y-4">
        {cases.length > 0 ? (
          <ul className="divide-y text-sm">
            {cases.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0">
                <Link href={`/customer/support/${c.id}`} className="font-medium text-primary hover:underline">
                  {t(caseTopic(c))}
                </Link>
                <CaseStatusBadge status={c.status} forCustomer />
              </li>
            ))}
          </ul>
        ) : null}
        <ReportIssue uid={customerUid} bookingId={bookingId} tone="outline" />
      </div>
    </Panel>
  );
}
