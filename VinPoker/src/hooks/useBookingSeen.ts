import { useEffect, useRef, type RefObject } from "react";
import { supabase } from "@/integrations/supabase/client";
import { FEATURES } from "@/lib/featureFlags";

// Read and write contracts must switch together.
export const personalBookingReads = FEATURES.bookingPersonalReads && FEATURES.chatInboxSummary;

export function useBookingSeen(
  list: RefObject<HTMLElement>, actor: string | undefined, club: string | undefined,
  chat: string | undefined, messages: readonly unknown[],
) {
  const confirmed = useRef(new Set<string>());
  useEffect(() => { confirmed.current.clear(); }, [actor, club, chat]);

  useEffect(() => {
    if (!personalBookingReads || !actor || !club || !chat || !list.current ||
        typeof IntersectionObserver === "undefined") return;
    let active = true;
    let request: AbortController | undefined;
    let retry: number | undefined;
    const waiting = new Set<string>();
    const timers = new Map<string, number>();
    const ready = () => active && navigator.onLine && document.visibilityState === "visible";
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
        if (result.error || result.data !== true) throw new Error("seen_unverified");
        ids.forEach(id => { confirmed.current.add(id); waiting.delete(id); });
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
        if (!id || confirmed.current.has(id) || waiting.has(id)) continue;
        window.clearTimeout(timers.get(id));
        timers.delete(id);
        if (!ready() || !entry.isIntersecting || entry.intersectionRect.height < Math.max(1, Math.min(48, entry.boundingClientRect.height * 0.5))) continue;
        timers.set(id, window.setTimeout(() => {
          timers.delete(id);
          if (!ready() || !entry.target.isConnected) return;
          waiting.add(id);
          if (batch === undefined) batch = window.setTimeout(() => { batch = undefined; void send(); }, 50);
        }, 300));
      }
    }, { threshold: [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 1] });
    // Default root clips by both the scroll container and the actual screen.
    const observe = () => {
      observer.disconnect();
      timers.forEach(timer => window.clearTimeout(timer));
      timers.clear();
      if (!ready()) return;
      list.current?.querySelectorAll<HTMLElement>("[data-booking-incoming]").forEach(node => {
        if (!confirmed.current.has(node.dataset.bookingIncoming!)) observer.observe(node);
      });
      void send();
    };
    observe();
    document.addEventListener("visibilitychange", observe);
    window.addEventListener("online", observe);
    return () => {
      active = false;
      observer.disconnect();
      timers.forEach(timer => window.clearTimeout(timer));
      window.clearTimeout(batch);
      window.clearTimeout(retry);
      request?.abort();
      document.removeEventListener("visibilitychange", observe);
      window.removeEventListener("online", observe);
    };
  }, [list, actor, club, chat, messages]);
}
