import { asEither } from "@/features/apps/server/caller";
import { fileResponse, loginToSeeFile } from "@/features/attachments/server/store";
import { getCurrentUser } from "@/features/auth/server/dal";
import { conversationIdSchema, messageIdSchema } from "@/features/messages/schemas";
import { openMessageAttachment } from "@/features/messages/server/attachments";

/**
 * A file attached to a message. Access is checked on every request, so a
 * copied link is useless to anyone outside the conversation.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/messages/[conversationId]/[messageId]/[index]">) {
  const user = await asEither(request, getCurrentUser);
  if (!user?.role) return loginToSeeFile();
  const raw = await params;
  const conversationId = conversationIdSchema.safeParse(raw.conversationId);
  const messageId = messageIdSchema.safeParse(raw.messageId);
  if (!conversationId.success || !messageId.success || !/^\d$/.test(raw.index)) return fileResponse(null);
  return fileResponse(await openMessageAttachment(user, conversationId.data, messageId.data, Number(raw.index)));
}
