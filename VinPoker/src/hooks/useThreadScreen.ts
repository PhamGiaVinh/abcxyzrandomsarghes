import { useLayoutEffect, useRef, useState } from "react";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

type Draft = { text: string; replyTo: string | null };
const drafts = new WeakMap<object, Map<string, Draft>>();
const empty: Draft = {text: "", replyTo: null};

export function useThreadDraft(session: object | null | undefined, key: string | null) {
  // Store only the chosen ID with unsent text. Resolve its preview from the
  // currently authorized history, never from a cached message or attachment.
  const [edit, setEdit] = useState<{key: string | null; value: Draft}>();
  const value = edit?.key === key ? edit.value : (session && key && drafts.get(session)?.get(key)) || empty;
  function patch(change: Partial<Draft>) {
    setEdit(previous => ({key, value: {...(previous?.key === key ? previous.value : value), ...change}}));
  }
  useLayoutEffect(() => {
    if (!session || !key || !edit || edit.key !== key) return;
    const cache = drafts.get(session) ?? new Map<string, Draft>();
    cache.delete(key);
    if (edit.value.text) cache.set(key, edit.value);
    if (cache.size > 30) cache.delete(cache.keys().next().value!);
    drafts.set(session, cache);
  }, [session, key, edit]);

  return {
    text: value.text,
    setText: (text: string) => patch({text}),
    draftReply: {selectedId: value.replyTo, onSelect: (replyTo: string | null) => patch({replyTo})},
    discardDraft: () => {
      if (session && key) drafts.get(session)?.delete(key);
      setEdit({key, value: empty});
    },
  };
}

type DraftSession = {access_token?: string};
export function playerDraftKey(session: DraftSession, actor: string, space: "dm" | "group", id: string) {
  return JSON.stringify([sessionReadEpoch(session), actor, space, id]);
}

export function bookingDraftKey(session: DraftSession, actor: string, admin: boolean, receptionist: boolean,
  club: string, tournament: string, chat: string, player: string) {
  return JSON.stringify([sessionReadEpoch(session), actor, admin, receptionist, club, tournament, chat, player]);
}

export function hasThreadDraft(session: DraftSession, key: string) {
  return !!drafts.get(session)?.get(key)?.text.trim();
}

// Both routes remount the thread on identity, session or conversation changes.
export function useThreadScreen(session: {access_token?: string} | null | undefined,
  actor: string | undefined, space: "dm" | "group", id: string | undefined, ready: boolean) {
  const key = session && actor && id ? playerDraftKey(session, actor, space, id) : null;
  const draft = useThreadDraft(session, key);
  const root = useThreadViewport(ready);
  return {root, ...draft};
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
export const threadField = "flex-1 min-w-0 resize-none rounded-3xl border border-border bg-muted dark:bg-[#302527] px-4 py-2.5 text-base leading-6 focus:outline-none focus:ring-2 focus:ring-primary max-h-[clamp(2.75rem,calc(var(--thread-height,100dvh)*0.25_-_1.5rem),8rem)] overflow-y-auto [field-sizing:content]";
export const threadSend = "size-11 shrink-0 rounded-full bg-[#b81029] text-white hover:bg-[#980d20]";
