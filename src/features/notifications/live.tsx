"use client";

import { collection, limit, onSnapshot, orderBy, query, where, type Timestamp } from "firebase/firestore";
import { useRouter } from "next/navigation";
import { createContext, use, useCallback, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { useClientAuth } from "@/features/auth/components/firebase-auth-provider";
import { getFirebaseClient } from "@/lib/firebase/client";
import { collections, subcollections } from "@/lib/firestore/collections";
import type { NotificationDoc } from "@/lib/firestore/models";
import { useT } from "#i18n";

import { MAX_SHOWN_UNREAD } from "./types";

/**
 * Live updates. There is one listener per signed-in tab, on the person's own
 * unread notifications (Security Rules allow no one else's). It keeps the
 * counts current and, because every event that matters to someone also
 * notifies them, refreshes the page they're on when something new arrives.
 * Without it everything still works from the server's numbers.
 */
const LIVE_LIMIT = MAX_SHOWN_UNREAD + 1;

type UnreadNotification = { id: string; type: NotificationDoc["type"]; entityId: string | null };

type LiveNotifications = {
  /** null until the listener is running: use the server's numbers. */
  unread: UnreadNotification[] | null;
  /** Conversations on screen right now; their messages aren't news. */
  watching: readonly string[];
  setUnread: (unread: UnreadNotification[] | null) => void;
  watch: (conversationId: string) => () => void;
};

const LiveContext = createContext<LiveNotifications>({
  unread: null,
  watching: [],
  setUnread: () => {},
  watch: () => () => {},
});

/** Shares live state between the menu, the header and the page. */
export function LiveNotificationsProvider({ children }: { children: React.ReactNode }) {
  const [unread, setUnread] = useState<UnreadNotification[] | null>(null);
  const [watching, setWatching] = useState<readonly string[]>([]);
  const watch = useCallback((conversationId: string) => {
    setWatching((w) => [...w, conversationId]);
    return () =>
      setWatching((w) => {
        const i = w.indexOf(conversationId);
        return i < 0 ? w : w.filter((_, j) => j !== i);
      });
  }, []);
  const value = useMemo(() => ({ unread, watching, setUnread, watch }), [unread, watching, watch]);
  return <LiveContext value={value}>{children}</LiveContext>;
}

const noSubscription = () => () => {};

/**
 * The live list, once this part of the page has loaded in the browser. Parts of
 * a page load at different times, and the listener can report before the last
 * of them; until then they must show the server's number or the two won't match.
 */
function useLiveUnread(): UnreadNotification[] | null {
  const { unread } = use(LiveContext);
  const loaded = useSyncExternalStore(noSubscription, () => true, () => false);
  return loaded ? unread : null;
}

/** The unread count to show, live when possible. */
export function useUnreadCount(serverCount: number): number {
  const { watching } = use(LiveContext);
  const unread = useLiveUnread();
  if (!unread) return serverCount;
  // The listener reads a limited number, so past that trust the larger count.
  if (unread.length >= LIVE_LIMIT) return Math.max(serverCount, LIVE_LIMIT);
  return unread.filter((n) => !(n.type === "message" && n.entityId && watching.includes(n.entityId))).length;
}

/** Whether a conversation has messages this person hasn't seen. */
export function useConversationUnread(conversationId: string, serverUnread: boolean): boolean {
  const unread = useLiveUnread();
  return unread ? unread.some((n) => n.type === "message" && n.entityId === conversationId) : serverUnread;
}

/** While a conversation is on screen, its messages don't raise the count or a pop-up. */
export function useWatchConversation(conversationId: string, onScreen: boolean): void {
  const { watch } = use(LiveContext);
  useEffect(() => (onScreen ? watch(conversationId) : undefined), [conversationId, onScreen, watch]);
}

/** The listener itself. Mounted once, inside the Firebase sign-in provider. */
export function NotificationListener({ uid }: { uid: string }) {
  const t = useT();
  const { status } = useClientAuth();
  const router = useRouter();
  const { watching, setUnread } = use(LiveContext);

  const announce = useEffectEvent((arrived: NotificationDoc[]) => {
    const news = arrived.filter((n) => !(n.type === "message" && n.entityId && watching.includes(n.entityId)));
    // Several at once (e.g. after a laptop wakes up): one line, not a stack of pop-ups.
    if (news.length > 2) toast(t("{count} new notifications", { count: news.length }));
    else {
      for (const n of news) {
        const link = n.link;
        toast(t.message(n.title), {
          description: n.body ? t.message(n.body) : undefined,
          action: link ? { label: t("Open"), onClick: () => router.push(link) } : undefined,
        });
      }
    }
    return news.length > 0;
  });

  useEffect(() => {
    if (status !== "ready") return;
    const unreadItems = query(
      collection(getFirebaseClient().db, collections.notifications, uid, subcollections.notificationItems),
      where("read", "==", false),
      orderBy("createdAt", "desc"),
      limit(LIVE_LIMIT),
    );
    let newest: number | null = null;
    let refresh: ReturnType<typeof setTimeout> | undefined;
    const stop = onSnapshot(
      unreadItems,
      (snap) => {
        if (snap.metadata.fromCache) return; // offline: keep what we had
        const docs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as NotificationDoc) }));
        setUnread(docs.map((n) => ({ id: n.id, type: n.type, entityId: n.entityId ?? null })));
        const time = (n: NotificationDoc) => (n.createdAt as Timestamp | null)?.toMillis() ?? 0;
        const latest = Math.max(newest ?? 0, ...docs.map(time));
        // The first result is what was already waiting; only later ones are news.
        const since = newest;
        newest = latest;
        if (since === null) return;
        const arrived = docs.filter((n) => time(n) > since);
        if (arrived.length === 0 || !announce(arrived)) return;
        clearTimeout(refresh);
        refresh = setTimeout(() => router.refresh(), 400);
      },
      (error) => {
        // Back to the server's numbers, e.g. after losing permission.
        console.warn("[notifications] live updates stopped", error.code);
        setUnread(null);
      },
    );
    return () => {
      clearTimeout(refresh);
      stop();
      setUnread(null);
    };
  }, [status, uid, router, setUnread]);

  return null;
}
