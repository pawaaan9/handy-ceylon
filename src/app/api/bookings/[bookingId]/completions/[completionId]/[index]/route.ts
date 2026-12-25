import { asEither } from "@/features/apps/server/caller";
import { fileResponse, loginToSeeFile } from "@/features/attachments/server/store";
import { getCurrentUser } from "@/features/auth/server/dal";
import { bookingIdSchema, completionIdSchema } from "@/features/bookings/schemas";
import { openCompletionPhoto } from "@/features/bookings/server/completion";

/** A photo from a completion request. Only the job's customer and technician, and administrators, can open it. */
export async function GET(request: Request, { params }: RouteContext<"/api/bookings/[bookingId]/completions/[completionId]/[index]">) {
  const user = await asEither(request, getCurrentUser);
  if (!user?.role) return loginToSeeFile();
  const raw = await params;
  const bookingId = bookingIdSchema.safeParse(raw.bookingId);
  const completionId = completionIdSchema.safeParse(raw.completionId);
  if (!bookingId.success || !completionId.success || !/^\d$/.test(raw.index)) return fileResponse(null);
  return fileResponse(await openCompletionPhoto(user, bookingId.data, completionId.data, Number(raw.index)));
}
