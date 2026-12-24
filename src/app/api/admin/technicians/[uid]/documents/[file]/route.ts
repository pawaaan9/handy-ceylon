import { fileResponse, loginToSeeFile } from "@/features/attachments/server/store";
import { getCurrentUser } from "@/features/auth/server/dal";
import { openTechnicianDocument } from "@/features/technicians/server/documents";

/** One of a technician's private documents, for administrators only. Each opening is recorded, so nothing is kept in the browser. */
export async function GET(_request: Request, { params }: RouteContext<"/api/admin/technicians/[uid]/documents/[file]">) {
  const user = await getCurrentUser();
  if (!user) return loginToSeeFile();
  const { uid, file } = await params;
  if (user.role !== "admin" || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || file.length > 300) return fileResponse(null);
  return fileResponse(await openTechnicianDocument(user, uid, file), { keep: false });
}
