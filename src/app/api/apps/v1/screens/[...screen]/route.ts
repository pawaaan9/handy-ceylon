import type { NextRequest } from "next/server";

import { asAppCaller } from "@/features/apps/server/caller";
import { refuse, respondWith, turnAway } from "@/features/apps/server/respond";
import { appScreens, type Params } from "@/features/apps/server/screens";

/** What the phone apps show, one read per screen. See features/apps/server/screens.ts. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/apps/v1/screens/[...screen]">) {
  return asAppCaller(request, async () => {
    const name = (await params).screen.join("/");
    if (!Object.hasOwn(appScreens, name)) return refuse("not_found");
    const { access, keepSeconds, read } = appScreens[name];
    const refused = await turnAway(access);
    if (refused) return refused;

    const asked: Params = {};
    for (const key of new Set(request.nextUrl.searchParams.keys())) {
      const values = request.nextUrl.searchParams.getAll(key);
      asked[key] = values.length > 1 ? values : values[0];
    }
    return respondWith(() => read(asked), keepSeconds ? { "Cache-Control": `public, max-age=${keepSeconds}` } : undefined);
  });
}
