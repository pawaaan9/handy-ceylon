import { BellRing, Mail, MessageCircle, MessageSquareText, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { IconTile } from "@/components/app-shell/dashboard-kit";
import { FilterChips } from "@/components/app-shell/filter-chips";
import { PageHeader, PageSkeleton, Panel } from "@/components/app-shell/page-header";
import { Pager, SectionError } from "@/components/app-shell/states";
import { ActionForm } from "@/components/forms/action-form";
import { getMessagingConfig } from "@/config/messaging.server";
import { AdminTable, Pill, Stack, When } from "@/features/admin/components/admin-ui";
import { requireRole } from "@/features/auth/server/dal";
import { TestEmailButton } from "@/features/notifications/components/test-email-button";
import { retryDeliveryAction } from "@/features/notifications/server/actions";
import { countDeliveries, deliveryFilters, listDeliveriesPage } from "@/features/notifications/server/deliveries";
import { channelLabels, channelNames, deliveryStatusLabels, type DeliveryStatus } from "@/features/notifications/types";
import { formatDateTime } from "@/lib/format";
import { parsePageRequest } from "@/lib/pagination";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Email delivery") };
}

const states = {
  ready: { tone: "green", label: "On" },
  problem: { tone: "red", label: "Not working" },
  off: { tone: "grey", label: "Off" },
} as const;
const channelIcons = { email: Mail, sms: MessageSquareText, whatsapp: MessageCircle, push: BellRing } as const satisfies Record<(typeof channelNames)[number], LucideIcon>;
const statusTones: Record<DeliveryStatus, "green" | "blue" | "orange" | "grey" | "red"> = {
  queued: "orange",
  sending: "blue",
  sent: "green",
  failed: "red",
  skipped: "grey",
};
const filterLabels = { all: "All", failed: "Failed", waiting: "Waiting", sent: "Accepted", skipped: "Not sent" } as const;

export default function AdminDeliveryPage(props: PageProps<"/[lang]/admin/delivery">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/[lang]/admin/delivery">) {
  const t = await getT();
  const user = await requireRole(["admin"], { from: "/admin/delivery" });
  const params = await searchParams;
  const filter = deliveryFilters.find((f) => f === params.status) ?? "all";
  const page = parsePageRequest(params);
  const { channels, dispatchSecret } = getMessagingConfig();
  const [result, counts] = await Promise.all([
    listDeliveriesPage(user, filter, page).catch((error) => {
      console.error("[admin] delivery list failed", error);
      return null;
    }),
    countDeliveries(user).catch(() => null),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("Email delivery")}
        description={t("Notifications always appear inside Handy Ceylon. Channels that are on also send them outside it.")}
      />
      <Panel title={t("Channels")}>
        <ul className="grid gap-3 sm:grid-cols-2">
          {channelNames.map((name) => {
            const c = channels[name];
            return (
              <li key={name} className="space-y-3 rounded-md border p-3.5">
                <div className="flex items-center gap-3">
                  <IconTile icon={channelIcons[name]} tone={c.state === "ready" ? "leaf" : c.state === "problem" ? "urgent" : "sand"} />
                  <p className="flex-1 font-medium text-foreground">{t(channelLabels[name])}</p>
                  <Pill tone={states[c.state].tone}>{t(states[c.state].label)}</Pill>
                </div>
                {c.problems.length > 0 ? (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {c.problems.map((p) => (
                      <li key={p}>{t.message(p)}</li>
                    ))}
                  </ul>
                ) : null}
                {name === "email" && c.state === "off" ? (
                  <p className="text-sm text-muted-foreground">
                    {t("No emails are sent. To turn them on, follow “Email and other channels” in the README.")}
                  </p>
                ) : null}
                {name === "email" && c.state === "ready" ? (
                  <>
                    {dispatchSecret ? null : (
                      <p className="text-sm text-muted-foreground">
                        {t("CRON_SECRET isn't set, so failed emails are retried only while people are using the site.")}
                      </p>
                    )}
                    <TestEmailButton />
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Panel>
      <FilterChips
        label={t("Filter messages")}
        basePath="/admin/delivery"
        params={params}
        param="status"
        current={filter}
        options={deliveryFilters.map((f) => ({ value: f, label: filterLabels[f], count: f === "all" ? undefined : counts?.[f] }))}
      />
      {result === null ? (
        <SectionError>{t("We couldn't load messages. Refresh the page to try again.")}</SectionError>
      ) : (
        <>
          <AdminTable
            caption={t("Messages sent outside the app")}
            columns={[{ label: t("Message") }, { label: t("To#recipient") }, { label: t("Status") }, { label: t("Created") }, { label: "" }]}
            rows={result.items.map((d) => ({
              key: d.id,
              cells: [
                <Stack key="t" main={t.message(d.title)} sub={t(channelLabels[d.channel])} />,
                d.recipientName,
                <Stack
                  key="s"
                  main={<Pill tone={statusTones[d.status]}>{t(deliveryStatusLabels[d.status])}</Pill>}
                  sub={[
                    d.lastError && t.message(d.lastError),
                    d.nextAttemptAt && d.attempts > 0 ? t("Next try after {nextAttemptAt}.", { nextAttemptAt: formatDateTime(new Date(d.nextAttemptAt), t.locale) }) : null,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />,
                <When key="when" at={d.createdAt} />,
                d.status === "failed" ? (
                  <ActionForm key="r" action={retryDeliveryAction} values={{ id: d.id }} openLabel={t("Try again")} title={t("Send this email again")} submitLabel={t("Send now")} tone="outline" />
                ) : null,
              ],
            }))}
            empty={{
              title: filter === "all" ? t("Nothing sent yet") : t("Nothing here"),
              description: t("Messages are listed once a channel is on and something happens that people are told about."),
            }}
          />
          <Pager basePath="/admin/delivery" params={params} page={page} result={result} noun={t("messages")} />
        </>
      )}
    </div>
  );
}
