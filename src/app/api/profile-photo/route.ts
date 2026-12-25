import { asEither } from "@/features/apps/server/caller";
import { fileResponse, loginToSeeFile } from "@/features/attachments/server/store";
import { getCurrentUser } from "@/features/auth/server/dal";
import { ownProfilePhoto } from "@/features/users/server/profile-photo";

/** The visitor's own profile photo, to crop again. The address stays the same when the photo changes, so nothing is kept in the browser. */
export async function GET(request: Request) {
  const user = await asEither(request, getCurrentUser);
  if (!user) return loginToSeeFile();
  return fileResponse(await ownProfilePhoto(user.uid), { keep: false });
}
