import { hasAudibleIncrease, threadSoundEnabled } from "@/lib/threadSound";
import { FEATURES } from "@/lib/featureFlags";
import { readInboxSummary, type ThreadIndex } from "@/lib/chatInboxSummary";
import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { playNotifySound } from "@/lib/notifySound";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

type RefreshOptions = { silent?: boolean };
type Scope = { actor: string | null; epoch: number; previews: boolean };
type Snapshot = { conversations?: number; spaces?: Record<"booking" | "dm" | "group", ThreadIndex>; scope: Scope; count: number; perChat: Record<string, number>; error: string | null };

/** Global navigation only requests counters. Previews stay in the inbox subtree. */
export const useUnreadChats = (previews = false) => {
  const { t } = useTranslation();
  const { user, session, loading: authLoading } = useAuth();
  const actor = authLoading ? null : user?.id ?? null;
  const epoch = sessionReadEpoch(session);
  const scope = useMemo<Scope>(() => ({ actor, epoch, previews }), [actor, epoch, previews]);
  const [snapshot, setSnapshot] = useState<Snapshot>({ scope, count: 0, perChat: {}, error: null });
  const refreshRef = useRef<(options?: RefreshOptions) => Promise<void>>(() => Promise.resolve());
  const refresh = useCallback((options?: RefreshOptions) => refreshRef.current(options), []);
  useEffect(() => {
    if (!scope.actor) { refreshRef.current = () => Promise.resolve(); return; }
    const userId = scope.actor;
    let previousSpaces: Snapshot["spaces"];
    let active = true, initialized = false, prevTotal = 0;
    let flight: Promise<void> | null = null, pending = false, pendingSilent = true;
    let controller: AbortController | null = null;
    let offline = !navigator.onLine;
    const compute = (options?: RefreshOptions): Promise<void> => {
      if (!active || offline) return Promise.resolve();
      if (flight) { pending = true; pendingSilent = pendingSilent && options?.silent === true; return flight; }
      const request = new AbortController();
      controller = request;
      flight = Promise.resolve().then(async () => {
        if (!active || request.signal.aborted) return;
        let deadline: ReturnType<typeof setTimeout> | undefined;
        const interrupted = new Promise<never>((_, reject) => {
          request.signal.addEventListener("abort", () => reject(new Error("unread_read_cancelled")), { once: true });
          deadline = setTimeout(() => request.abort(), 15_000);
        });
        try {
          const read = async () => {
            if (FEATURES.chatInboxSummary) return readInboxSummary(userId, scope.previews, request.signal);
            const { data: chats, error: chatError } = await supabase.from("booking_chats").select("*").is("archived_at", null).abortSignal(request.signal);
            if (!active || request.signal.aborted) return null;
            if (chatError || !Array.isArray(chats)) throw new Error("chat_read_failed");
            const counts: Record<string, number> = {};
            let total = 0;
            if (chats.length) {
              const { data: messages, error: messageError } = await supabase.from("chat_messages")
                .select("chat_id, sender_id, created_at, kind").in("chat_id", chats.map(chat => chat.id)).abortSignal(request.signal);
              if (!active || request.signal.aborted) return null;
              if (messageError || !Array.isArray(messages)) throw new Error("message_read_failed");
              for (const chat of chats) {
                const lastRead = chat.player_id === userId ? chat.player_last_read_at : chat.club_last_read_at;
                const cutoff = lastRead ? new Date(lastRead).getTime() : 0;
                const count = messages.filter(message => message.chat_id === chat.id && message.sender_id !== userId
                  && new Date(message.created_at).getTime() > cutoff).length;
                if (count) counts[chat.id] = count;
                total += count;
              }
            }
            return {total, counts, spaces: undefined, conversations: Object.keys(counts).length};
          };
          const result = await Promise.race([read(), interrupted]);
          if (!result || !active || request.signal.aborted) return;
          const {total, counts} = result;
          setSnapshot({ scope, count: total, perChat: counts, spaces: result.spaces, conversations: result.conversations, error: null });
          if (!scope.previews && initialized && !options?.silent) {
            const audible = threadSoundEnabled() && previousSpaces && result.spaces
              ? hasAudibleIncrease(userId, previousSpaces, result.spaces)
              : total > prevTotal;
            if (audible) playNotifySound();
          }
          if (!scope.previews) previousSpaces = result.spaces;
          prevTotal = total; initialized = true;
        } catch {
          if (active && controller === request) setSnapshot(previous => ({ scope,
            count: previous.scope === scope ? previous.count : 0,
            perChat: !FEATURES.chatInboxSummary && previous.scope === scope ? previous.perChat : {},
            error: "inboxSummary.unavailable" }));
        } finally {
          clearTimeout(deadline);
          request.abort();
          if (controller === request) controller = null;
        }
      }).finally(() => {
        flight = null;
        if (pending && active) {
          const silent = pendingSilent; pending = false; pendingSilent = true;
          void compute({ silent });
        }
      });
      return flight;
    };
    refreshRef.current = compute;
    const disconnect = () => {
      offline = true;
      pending = false;
      pendingSilent = true;
      controller?.abort();
      controller = null;
      previousSpaces = undefined;
      initialized = false;
      setSnapshot({ scope, count: 0, perChat: {}, error: "inboxSummary.offline" });
    };
    if (offline) disconnect();
    else void compute({ silent: true });
    const channel = supabase.channel(`unread-${userId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, () => { void compute(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "booking_chats" }, () => { void compute({ silent: true }); });
    const reconcile = () => {
      if (navigator.onLine && document.visibilityState === "visible") void compute({silent:true});
    };
    const reconnect = () => {
      if (!navigator.onLine) { disconnect(); return; }
      offline = false;
      reconcile();
    };
    if (FEATURES.chatInboxSummary) {
      // Remove the affected preview before waiting for a new RPC. A DELETE
      // may contain only primary keys when replica identity is limited.
      const retireGroup = (id: unknown) => {
        controller?.abort();
        controller = null;
        setSnapshot(previous => {
          if (previous.scope !== scope || !previous.spaces) return previous;
          const group = { ...previous.spaces.group };
          let count = previous.count;
          let conversations = previous.conversations;
          for (const [key, thread] of Object.entries(group)) {
            if (typeof id === "string" && key !== id) continue;
            delete group[key];
            count -= thread.unread;
            if (thread.unread && conversations !== undefined) conversations--;
          }
          return {...previous, count, conversations, spaces: {...previous.spaces, group}};
        });
      };
      for (const table of ["direct_messages", "chat_group_messages", "direct_chats", "chat_group_members", "chat_groups"]) {
        channel.on("postgres_changes", { event: "*", schema: "public", table }, change => {
          if (!active) return;
          if (table === "chat_group_members" && change.eventType === "DELETE") {
            if (!change.old.user_id || change.old.user_id === userId) retireGroup(change.old.group_id);
          }
          if (table === "chat_groups") {
            if (change.eventType === "DELETE") retireGroup(change.old.id);
            else if (change.new.deleted_at) retireGroup(change.new.id);
          }
          void compute({silent:true});
        });
      }
      window.addEventListener("chat-receipt", reconcile);
      window.addEventListener("focus", reconnect);
    }
    channel.subscribe(status => {
      // Reconcile the gap between the first read and joining, including re-joins.
      if (FEATURES.chatInboxSummary && status === "SUBSCRIBED") reconcile();
    });
    const timer = FEATURES.chatInboxSummary ? window.setInterval(reconcile, 30000) : undefined;
    window.addEventListener("booking-seen", reconcile);
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("chat-receipt", reconcile);
      window.removeEventListener("focus", reconnect);
      window.removeEventListener("booking-seen", reconcile);
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", reconnect);
      active = false; controller?.abort(); refreshRef.current = () => Promise.resolve(); void supabase.removeChannel(channel); };
  }, [scope]);
  const visible = scope.actor && snapshot.scope === scope;
  return { spaces: visible ? snapshot.spaces : undefined, conversations: visible ? snapshot.conversations : undefined,
    count: visible ? snapshot.count : 0, perChat: visible ? snapshot.perChat : {},
    error: visible && snapshot.error ? t(snapshot.error) : null, refresh };
};
