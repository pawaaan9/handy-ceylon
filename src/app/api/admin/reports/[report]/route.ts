import { reportKinds, exportReportSchema } from "@/features/admin/reports";
import { exportReport } from "@/features/admin/server/finance";
import { getCurrentUser } from "@/features/auth/server/dal";
import { UserFacingError } from "@/lib/errors";

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/** A browser only sends JSON to another site after asking it first, and this site never agrees. */
function fromThisSite(request: Request): boolean {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const origin = request.headers.get("origin");
  if (!request.headers.get("content-type")?.startsWith("application/json") || !origin || !URL.canParse(origin)) return false;
  return new URL(origin).host === host;
}

/**
 * A CSV report, for administrators only. POST, because every export is
 * recorded with its reason: a link or a prefetch must never start one.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/admin/reports/[report]">) {
  if (!fromThisSite(request)) return refuse(403, "This request didn't come from the admin panel.");
  const user = await getCurrentUser();
  if (!user) return refuse(401, "Your session has expired. Please log in again.");
  if (user.role !== "admin") return refuse(403, "Only administrators can export reports.");
  const { report } = await params;
  const kind = reportKinds.find((k) => k === report);
  if (!kind) return refuse(404, "There is no such report.");
  const input = exportReportSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return refuse(400, input.error.issues[0]?.message ?? "Check the dates and the reason.");
  try {
    const { filename, csv, rows } = await exportReport(user, kind, input.data);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Report-Rows": String(rows),
      },
    });
  } catch (error) {
    if (error instanceof UserFacingError) return refuse(422, error.message);
    console.error("[admin] report export failed", error);
    return refuse(500, "The report couldn't be made. Please try again.");
  }
}
