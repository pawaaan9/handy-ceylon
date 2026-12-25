import { appActions } from "@/features/apps/server/actions";
import { asAppCaller } from "@/features/apps/server/caller";
import { refuse, respond, turnAway } from "@/features/apps/server/respond";

/** Forms are text; photos and files go to Cloud Storage. The longest quotation is far below this. */
const MAX_BODY = 200_000;

/** The phone apps' way to the website's Server Actions. See features/apps/server/actions.ts for what is open to them. */
export async function POST(request: Request, { params }: RouteContext<"/api/apps/v1/actions/[name]">) {
  return asAppCaller(request, async () => {
    const { name } = await params;
    if (!Object.hasOwn(appActions, name)) return refuse("not_found");
    const { access, run } = appActions[name];
    const refused = await turnAway(access);
    if (refused) return refused;

    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return refuse("too_large");
    const body = await request.text();
    if (body.length > MAX_BODY) return refuse("too_large");
    let values: unknown;
    try {
      values = body ? JSON.parse(body) : undefined;
    } catch {
      return refuse("invalid");
    }
    return respond(() => run(values));
  });
}
