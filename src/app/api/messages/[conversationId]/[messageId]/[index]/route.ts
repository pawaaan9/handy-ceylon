import { Readable } from "node:stream";

import { getCurrentUser } from "@/features/auth/server/dal";
import { conversationIdSchema, messageIdSchema } from "@/features/messages/schemas";
import { downloadName, openMessageAttachment } from "@/features/messages/server/attachments";
import { isImageType } from "@/features/messages/types";

/**
 * A file attached to a message. Access is checked on every request, so a
 * copied link is useless to anyone outside the conversation.
 */
const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_request: Request, { params }: RouteContext<"/api/messages/[conversationId]/[messageId]/[index]">) {
  const user = await getCurrentUser();
  if (!user?.role) return new Response("Log in to see this file", { status: 401, headers: { "Cache-Control": "no-store" } });
  const raw = await params;
  const conversationId = conversationIdSchema.safeParse(raw.conversationId);
  const messageId = messageIdSchema.safeParse(raw.messageId);
  if (!conversationId.success || !messageId.success || !/^\d$/.test(raw.index)) return notFound();

  const found = await openMessageAttachment(user, conversationId.data, messageId.data, Number(raw.index));
  if (!found) return notFound();
  const { file, attachment } = found;
  const name = downloadName(attachment);
  const fallback = name.replace(/[^\w. -]/g, "_");
  return new Response(Readable.toWeb(file.createReadStream()) as ReadableStream, {
    headers: {
      "Content-Type": attachment.contentType,
      "Content-Length": String(attachment.sizeBytes),
      "Content-Disposition": `${isImageType(attachment.contentType) ? "inline" : "attachment"}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      // Never let the browser treat an upload as a page.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=300",
    },
  });
}
