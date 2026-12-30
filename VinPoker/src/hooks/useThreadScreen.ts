import { useLayoutEffect, useRef, useState } from "react";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

const drafts = new WeakMap<object, Map<string, string>>();

// Both routes remount the thread on identity, session or conversation changes.
export function useThreadScreen(session: {access_token?: string} | null | undefined,
  actor: string | undefined, space: "dm" | "group", id: string | undefined, ready: boolean) {
  const key = JSON.stringify([sessionReadEpoch(session), actor, space, id]);
  const [text, setText] = useState(() => session && drafts.get(session)?.get(key) || "");
  const root = useThreadViewport(ready);

  useLayoutEffect(() => {
    if (!session || !actor || !id) return;
    const cache = drafts.get(session) ?? new Map<string, string>();
    cache.delete(key);
    if (text) cache.set(key, text);
    if (cache.size > 30) cache.delete(cache.keys().next().value!);
    drafts.set(session, cache);
  }, [session, actor, id, key, text]);

  return {root, text, setText};
}

export function useThreadViewport(ready: boolean) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const screen = root.current;
    const viewport = window.visualViewport;
    if (!screen) return;
    if (!viewport || !ready) {
      screen.style.removeProperty("--thread-top");
      screen.style.removeProperty("--thread-height");
      return;
    }
    const resize = () => {
      // Landscape tablets can use the desktop layout while the keyboard covers
      // its composer. Keep the frame stable through blur until the viewport recovers.
      const editing = screen.contains(document.activeElement)
        && document.activeElement?.matches("textarea, input, [contenteditable=true]");
      const covered = viewport.scale === 1 && viewport.height < window.innerHeight - 1;
      screen.toggleAttribute("data-thread-occluded",
        covered && (editing || screen.hasAttribute("data-thread-occluded")));
      screen.style.setProperty("--thread-top", viewport.offsetTop + "px");
      screen.style.setProperty("--thread-height", viewport.height + "px");
    };
    const messages = screen.querySelector<HTMLElement>("[data-thread-history]");
    let previousHeight = messages?.clientHeight ?? 0;
    const observer = messages && typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      // A keyboard or a growing composer can shorten a previously non-scrolling list.
      if (messages.scrollHeight - messages.scrollTop - previousHeight < 8) {
        messages.scrollTop = messages.scrollHeight;
      }
      previousHeight = messages.clientHeight;
    }) : null;
    if (messages) observer?.observe(messages);
    resize();
    screen.addEventListener("focusin", resize);
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      observer?.disconnect();
      screen.removeEventListener("focusin", resize);
      screen.removeAttribute("data-thread-occluded");
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, [ready]);
  return root;
}

export const threadFrame = "fixed inset-x-0 top-[var(--thread-top,0px)] h-[var(--thread-height,100dvh)] z-[45] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] flex flex-col overflow-hidden bg-card text-foreground dark:bg-[#130d0e] lg:static lg:mx-auto lg:h-[calc(100dvh-10rem)] lg:max-w-3xl lg:rounded-2xl lg:border lg:data-[thread-occluded]:!fixed lg:data-[thread-occluded]:!mt-0 lg:data-[thread-occluded]:!h-[var(--thread-height)]";
export const threadHeader = "flex shrink-0 items-center gap-2 p-2 border-b border-border bg-gradient-to-r from-[#b21025]/10 to-transparent dark:from-[#661520]/60 dark:border-[#ebc891]/20";
export const threadField = "flex-1 min-w-0 resize-none rounded-3xl border border-border bg-muted dark:bg-[#302527] px-4 py-2.5 text-base leading-6 focus:outline-none focus:ring-2 focus:ring-primary max-h-32 [field-sizing:content]";
export const threadSend = "size-11 shrink-0 rounded-full bg-[#b81029] text-white hover:bg-[#980d20]";
