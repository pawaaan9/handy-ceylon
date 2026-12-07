import { PageHeader } from "@/components/app-shell/page-header";
import { Pager } from "@/components/app-shell/states";
import { FormAlert } from "@/components/forms/form-alert";
import { parsePageRequest } from "@/lib/pagination";

import { listNotificationsPage } from "../server/notify";
import { NotificationList } from "./notification-list";

/** The signed-in user's notifications, a page at a time. Callers check the role. */
export async function NotificationsPageContent({
  uid,
  basePath,
  params,
  description,
}: {
  uid: string;
  basePath: string;
  params: Record<string, string | string[] | undefined>;
  description: string;
}) {
  const page = parsePageRequest(params);
  const result = await listNotificationsPage(uid, page).catch((error) => {
    console.error("[notifications] failed to load", error);
    return null;
  });
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Notifications" description={description} />
      {result === null ? (
        <FormAlert tone="error">We couldn&apos;t load your notifications. Refresh the page to try again.</FormAlert>
      ) : (
        <>
          <NotificationList notifications={result.items} />
          <Pager basePath={basePath} params={params} page={page} result={result} noun="notifications" />
        </>
      )}
    </div>
  );
}
