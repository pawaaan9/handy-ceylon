"use client";

import { collection, limit, onSnapshot, orderBy, query, type Timestamp } from "firebase/firestore";
import { useEffect, useMemo, useState, type RefObject } from "react";

import { useClientAuth } from "@/features/auth/components/firebase-auth-provider";
import { getFirebaseClient } from "@/lib/firebase/client";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { MessageDoc } from "@/lib/firestore/models";

import { attachmentHref } from "./attachments";
import type { ConversationView, MessageView } from "./schemas";

/** True while the element is on screen in a visible tab (never inside a closed <details>). */
export function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let intersecting = false;
    const update = () => setOnScreen(intersecting && document.visibilityState === "visible");
    const observer = new IntersectionObserver(
      (entries) => {
        intersecting = entries[entries.length - 1].isIntersecting;
        update();
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [ref]);
  return onScreen;
}

const LIVE_MESSAGES = 50;

/**
 * The conversation's messages, live while `active`. The listener stops as
 * soon as the conversation leaves the screen; what it brought stays shown.
 */
export function useLiveMessages(conversation: ConversationView, active: boolean): { messages: MessageView[]; live: boolean } {
  const { status } = useClientAuth();
  const { id, viewerUid, viewerRole } = conversation;
  const [received, setReceived] = useState<MessageView[]>([]);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!active || status !== "ready") return;
    const latest = query(
      collection(getFirebaseClient().db, collections.conversations, id, subcollections.messages),
      orderBy("createdAt", "desc"),
      limit(LIVE_MESSAGES),
    );
    const other = viewerRole === "customer" ? "technician" : "customer";
    const stop = onSnapshot(
      latest,
      (snap) => {
        if (snap.metadata.fromCache) return; // offline
        setLive(true);
        setReceived(
          snap.docs.map((d) => {
            const m = d.data() as MessageDoc;
            const mine = m.senderId === viewerUid;
            return {
              id: d.id,
              mine,
              sender: mine ? viewerRole : other,
              body: m.body,
              attachments: (m.attachments ?? []).map(({ name, contentType, sizeBytes }, i) => ({
                name,
                contentType,
                sizeBytes,
                href: attachmentHref(id, d.id, i),
              })),
              at: ((m.createdAt as Timestamp | null)?.toDate() ?? new Date()).toISOString(),
            };
          }),
        );
      },
      (error) => {
        console.warn("[messages] live updates stopped", error.code);
        setLive(false);
      },
    );
    return () => {
      stop();
      setLive(false);
    };
  }, [active, status, id, viewerUid, viewerRole]);

  const messages = useMemo(() => {
    const byId = new Map([...conversation.messages, ...received].map((m) => [m.id, m]));
    return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
  }, [conversation.messages, received]);
  return { messages, live };
}
