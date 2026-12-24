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

export const metadata: Metadata = { title: "Email delivery" };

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

export default function AdminDeliveryPage(props: PageProps<"/admin/delivery">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/delivery">) {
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
        title="Email delivery"
        description="Notifications always appear inside Handy Ceylon. Channels that are on also send them outside it."
      />
      <Panel title="Channels">
        <ul className="grid gap-3 sm:grid-cols-2">
          {channelNames.map((name) => {
            const c = channels[name];
            return (
              <li key={name} className="space-y-3 rounded-md border p-3.5">
                <div className="flex items-center gap-3">
                  <IconTile icon={channelIcons[name]} tone={c.state === "ready" ? "leaf" : c.state === "problem" ? "urgent" : "sand"} />
                  <p className="flex-1 font-medium text-foreground">{channelLabels[name]}</p>
                  <Pill tone={states[c.state].tone}>{states[c.state].label}</Pill>
                </div>
                {c.problems.length > 0 ? (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                    {c.problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : null}
                {name === "email" && c.state === "off" ? (
                  <p className="text-sm text-muted-foreground">
                    No emails are sent. To turn them on, follow “Email and other channels” in the README.
                  </p>
                ) : null}
                {name === "email" && c.state === "ready" ? (
                  <>
                    {dispatchSecret ? null : (
                      <p className="text-sm text-muted-foreground">
                        CRON_SECRET isn&apos;t set, so failed emails are retried only while people are using the site.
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
        label="Filter messages"
        basePath="/admin/delivery"
        params={params}
        param="status"
        current={filter}
        options={deliveryFilters.map((f) => ({ value: f, label: filterLabels[f], count: f === "all" ? undefined : counts?.[f] }))}
      />
      {result === null ? (
        <SectionError>We couldn&apos;t load messages. Refresh the page to try again.</SectionError>
      ) : (
        <>
          <AdminTable
            caption="Messages sent outside the app"
            columns={[{ label: "Message" }, { label: "To" }, { label: "Status" }, { label: "Created" }, { label: "" }]}
            rows={result.items.map((d) => ({
              key: d.id,
              cells: [
                <Stack key="t" main={d.title} sub={channelLabels[d.channel]} />,
                d.recipientName,
                <Stack
                  key="s"
                  main={<Pill tone={statusTones[d.status]}>{deliveryStatusLabels[d.status]}</Pill>}
                  sub={[
                    d.lastError,
                    d.nextAttemptAt && d.attempts > 0 ? `Next try after ${formatDateTime(new Date(d.nextAttemptAt))}.` : null,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />,
                <When key="when" at={d.createdAt} />,
                d.status === "failed" ? (
                  <ActionForm key="r" action={retryDeliveryAction} values={{ id: d.id }} openLabel="Try again" title="Send this email again" submitLabel="Send now" tone="outline" />
                ) : null,
              ],
            }))}
            empty={{
              title: filter === "all" ? "Nothing sent yet" : "Nothing here",
              description: "Messages are listed once a channel is on and something happens that people are told about.",
            }}
          />
          <Pager basePath="/admin/delivery" params={params} page={page} result={result} noun="messages" />
        </>
      )}
    </div>
  );
}
