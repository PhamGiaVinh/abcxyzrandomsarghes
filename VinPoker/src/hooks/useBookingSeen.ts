import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { supabase } from "@/integrations/supabase/client";
import { FEATURES } from "@/lib/featureFlags";

// Read and write contracts must switch together.
export const personalBookingReads = FEATURES.bookingPersonalReads && FEATURES.chatInboxSummary;

export function useBookingSeen(
  list: RefObject<HTMLElement>, actor: string | undefined, club: string | undefined,
  chat: string | undefined, messages: readonly unknown[], onDenied?: () => void, paused = false,
) {
  // The reader owns the queue. Pagination and realtime only change which DOM nodes we watch.
  const syncNodes = useRef<() => void>();

  // Keep confirmed IDs during a same-chat check, but restart dwell for visible bubbles.
  const suspended = useRef(paused);
  const resetVisibility = useRef<() => void>();
  useLayoutEffect(() => {
    suspended.current = paused;
    resetVisibility.current?.();
  }, [paused]);

  const deny = useRef(onDenied);
  useLayoutEffect(() => { deny.current = onDenied; }, [onDenied]);

  // Retire the previous reader during commit, before a late response can affect a different chat.
  useLayoutEffect(() => {
    if (!personalBookingReads || !actor || !club || !chat ||
        typeof IntersectionObserver === "undefined") return;
    const confirmed = new Set<string>();
    const watched = new Map<string, HTMLElement>();
    let active = true;
    let request: AbortController | undefined;
    let retry: number | undefined;
    const waiting = new Set<string>();
    const timers = new Map<string, number>();
    const ready = () => active && !suspended.current && navigator.onLine && document.visibilityState === "visible";
    const send = async () => {
      if (!ready() || !waiting.size || request || retry !== undefined) return;
      const ids = [...waiting].slice(0, 60).sort();
      const controller = new AbortController();
      request = controller;
      const deadline = window.setTimeout(() => controller.abort(), 10000);
      try {
        const result = await supabase.rpc("booking_mark_seen_v1" as never, {
          p_actor: actor, p_club: club, p_chat: chat, p_messages: ids,
        } as never).abortSignal(controller.signal);
        if (!active) return;
        if (result.status === 403 || result.error?.code === "42501") {
          // Retrying a denied batch cannot restore membership. Wait for a new reader scope.
          active = false;
          waiting.clear();
          observe();
          deny.current?.();
          return;
        }
        if (result.error || result.data !== true) throw new Error("seen_unverified");
        ids.forEach(id => { confirmed.add(id); waiting.delete(id); });
        window.dispatchEvent(new Event("booking-seen"));
      } catch {
        if (active) retry = window.setTimeout(() => { retry = undefined; void send(); }, 15000);
      } finally {
        window.clearTimeout(deadline);
        request = undefined;
        if (active && retry === undefined && waiting.size) void send();
      }
    };
    let batch: number | undefined;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.bookingIncoming;
        if (!id || watched.get(id) !== entry.target || confirmed.has(id) || waiting.has(id)) continue;
        window.clearTimeout(timers.get(id));
        timers.delete(id);
        if (!ready() || !entry.isIntersecting || entry.intersectionRect.height < Math.max(1, Math.min(48, entry.boundingClientRect.height * 0.5))) continue;
        timers.set(id, window.setTimeout(() => {
          timers.delete(id);
          if (!ready() || watched.get(id) !== entry.target || !entry.target.isConnected || (entry.target as HTMLElement).dataset.bookingIncoming !== id) return;
          waiting.add(id);
          if (batch === undefined) batch = window.setTimeout(() => { batch = undefined; void send(); }, 50);
        }, 300));
      }
    }, { threshold: [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 1] });
    // Default root clips by both the scroll container and the actual screen.
    const reconcile = () => {
      const root = list.current;
      for (const [id, node] of watched) {
        if (root?.contains(node) && node.dataset.bookingIncoming === id && !confirmed.has(id)) continue;
        observer.unobserve(node);
        watched.delete(id);
        window.clearTimeout(timers.get(id));
        timers.delete(id);
      }
      if (!ready()) return;
      root?.querySelectorAll<HTMLElement>("[data-booking-incoming]").forEach(node => {
        const id = node.dataset.bookingIncoming;
        if (!id || confirmed.has(id) || watched.has(id)) return;
        watched.set(id, node);
        observer.observe(node);
      });
    };
    syncNodes.current = reconcile;
    const observe = () => {
      watched.clear();
      observer.disconnect();
      timers.forEach(timer => window.clearTimeout(timer));
      timers.clear();
      if (!ready()) return;
      reconcile();
      void send();
    };
    resetVisibility.current = observe;
    document.addEventListener("visibilitychange", observe);
    window.addEventListener("online", observe);
    return () => {
      active = false;
      resetVisibility.current = undefined;
      syncNodes.current = undefined;
      watched.clear();
      observer.disconnect();
      timers.forEach(timer => window.clearTimeout(timer));
      window.clearTimeout(batch);
      window.clearTimeout(retry);
      request?.abort();
      document.removeEventListener("visibilitychange", observe);
      window.removeEventListener("online", observe);
    };
  }, [list, actor, club, chat]);

  useEffect(() => { syncNodes.current?.(); }, [list, actor, club, chat, messages]);
  // A thumbnail can finish loading without changing the message list.
  return useCallback((image: HTMLImageElement | null) => {
    if (image) syncNodes.current?.();
  }, []);
}
