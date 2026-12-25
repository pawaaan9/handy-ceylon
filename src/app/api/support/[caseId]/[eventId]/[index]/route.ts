import { asEither } from "@/features/apps/server/caller";
import { fileResponse, loginToSeeFile } from "@/features/attachments/server/store";
import { getCurrentUser } from "@/features/auth/server/dal";
import { caseEventIdSchema, caseIdSchema } from "@/features/support/schemas";
import { openCaseFile } from "@/features/support/server/repository";

/** A file from a support case. Only people who can open the case can open its files. */
export async function GET(request: Request, { params }: RouteContext<"/api/support/[caseId]/[eventId]/[index]">) {
  const user = await asEither(request, getCurrentUser);
  if (!user?.role) return loginToSeeFile();
  const raw = await params;
  const caseId = caseIdSchema.safeParse(raw.caseId);
  const eventId = caseEventIdSchema.safeParse(raw.eventId);
  if (!caseId.success || !eventId.success || !/^\d$/.test(raw.index)) return fileResponse(null);
  return fileResponse(await openCaseFile(user, caseId.data, eventId.data, Number(raw.index)));
}
