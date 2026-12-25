"use client";

import { MessageSquare } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { ActionForm } from "@/components/forms/action-form";
import { FormAlert } from "@/components/forms/form-alert";
import { useConversationUnread, useWatchConversation } from "@/features/notifications/live";
import { useT } from "#i18n";

import type { ConversationView } from "../schemas";
import { markConversationReadAction, reportConversationAction, setBlockAction } from "../server/actions";
import { reportReasonLabels, reportReasons } from "../types";
import { useLiveMessages, useOnScreen } from "../use-conversation";
import { MessageBubble } from "./message-bubble";
import { MessageComposer } from "./message-composer";

const anchorId = (conversationId: string) => `messages-${conversationId}`;

type Props = { conversation: ConversationView; otherName: string; emptyHint: string };

/**
 * The conversation about a job. New messages appear by themselves while it's
 * on screen, and seeing them marks them read. `otherName` is the other person.
 */
export function Conversation({ conversation, otherName, emptyHint }: Props) {
  const t = useT();
  const { id, posting, blockedByMe, reported } = conversation;
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const onScreen = useOnScreen(root);
  const { messages, live } = useLiveMessages(conversation, onScreen);
  const unread = useConversationUnread(id, conversation.unread);
  useWatchConversation(id, onScreen);

  useEffect(() => {
    if (!onScreen || !unread) return;
    markConversationReadAction({ conversationId: id }).catch(() => {}); // still listed as unread, so nothing is lost
  }, [onScreen, unread, id]);

  const lastId = messages.at(-1)?.id;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lastId]);

  // Links from notifications name the conversation; this page streams in after the browser looked for it.
  useEffect(() => {
    if (window.location.hash === `#${anchorId(id)}`) root.current?.scrollIntoView({ block: "center" });
  }, [id]);

  return (
    <div id={anchorId(id)} ref={root} className="scroll-mt-20 space-y-4">
      {messages.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyHint}</p>
      ) : (
        <ol ref={list} className="max-h-96 space-y-2 overflow-y-auto" aria-label={t("Messages with {otherName}", { otherName })} aria-live="polite">
          {messages.map((m) => (
            <MessageBubble key={m.id} message={m} from={m.mine ? t("You") : otherName} right={m.mine} />
          ))}
        </ol>
      )}
      {posting.canPost ? (
        <MessageComposer
          conversationId={id}
          uid={conversation.viewerUid}
          otherName={otherName}
          onSent={() => {
            if (!live) router.refresh();
          }}
        />
      ) : (
        <FormAlert tone="info">{posting.reason}</FormAlert>
      )}
      <div className="flex flex-wrap items-start gap-2 border-t pt-3">
        {blockedByMe ? (
          <ActionForm
            action={setBlockAction}
            values={{ conversationId: id, blocked: false }}
            openLabel={t("Unblock messages")}
            submitLabel={t("Unblock")}
            intro={t("You'll both be able to write to each other again.")}
            tone="outline"
          />
        ) : (
          <ActionForm
            action={setBlockAction}
            values={{ conversationId: id, blocked: true }}
            openLabel={t("Block messages")}
            submitLabel={t("Block messages")}
            intro={t("Stops messages both ways between you and {otherName}, on every job you share. Job steps, quotations, payments and cancelling still work.", { otherName })}
            tone="outline"
          />
        )}
        {reported ? (
          <p className="py-2 text-sm text-muted-foreground">{t("You've reported this conversation. Our team will look at it.")}</p>
        ) : (
          <ActionForm
            action={reportConversationAction}
            values={{ conversationId: id }}
            openLabel={t("Report#action")}
            title={t("Report this conversation")}
            submitLabel={t("Send report")}
            intro={t("Handy Ceylon staff will be able to read this conversation, and only because you report it. The other person isn't told.")}
            tone="outline"
            fields={[
              {
                name: "reason",
                label: t("What's wrong?"),
                type: "select",
                options: reportReasons.map((value) => ({ value, label: reportReasonLabels[value] })),
              },
              { name: "details", label: t("Details (optional)"), type: "textarea" },
            ]}
          />
        )}
      </div>
    </div>
  );
}

/** A conversation folded away, for pages that list several. Opens itself when a notification points to it. */
export function FoldedConversation({ conversation, otherName, emptyHint }: Props) {
  const t = useT();
  const details = useRef<HTMLDetailsElement>(null);
  const unread = useConversationUnread(conversation.id, conversation.unread);
  useEffect(() => {
    if (window.location.hash === `#${anchorId(conversation.id)}` && details.current) details.current.open = true;
  }, [conversation.id]);
  const count = conversation.messages.length;
  return (
    <details ref={details} className="group rounded-md border bg-background">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-medium text-foreground">
        <MessageSquare className="size-4 text-primary" aria-hidden="true" />
        {t("Message {otherName}", { otherName })}
        {count > 0 ? <span className="text-muted-foreground">({count})</span> : null}
        {unread ? (
          <span className="rounded-sm bg-urgent px-2 py-0.5 text-xs font-semibold text-urgent-foreground">{t("New")}</span>
        ) : null}
      </summary>
      <div className="border-t p-3">
        <Conversation conversation={conversation} otherName={otherName} emptyHint={emptyHint} />
      </div>
    </details>
  );
}
