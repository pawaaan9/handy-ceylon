/** Where a message's file is served. The route checks who's asking on every download. */
export const attachmentHref = (conversationId: string, messageId: string, index: number) =>
  `/api/messages/${encodeURIComponent(conversationId)}/${encodeURIComponent(messageId)}/${index}`;
