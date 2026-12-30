import { FEATURES } from "@/lib/featureFlags";
import type { ThreadIndex } from "./chatInboxSummary";

type Spaces = Record<"booking" | "dm" | "group", ThreadIndex>;
export type ThreadScope = { actor: string; space: keyof Spaces; id: string };

export function threadSoundEnabled() {
  return FEATURES.chatThreadSound && FEATURES.chatInboxSummary;
}

function key({actor, space, id}: ThreadScope) {
  return ["vbacker", "quiet", "v1", actor, space, id].join(":");
}

export function isQuiet(thread: ThreadScope) {
  if (!threadSoundEnabled()) return false;
  try { return localStorage.getItem(key(thread)) === "1"; }
  catch { return false; }
}

export function toggleQuiet(thread: ThreadScope) {
  if (!threadSoundEnabled()) return;
  if (isQuiet(thread)) localStorage.removeItem(key(thread));
  else localStorage.setItem(key(thread), "1");
  window.dispatchEvent(new Event("vbacker:quiet"));
}

// A read on another device may reduce the total while another room gains messages.
export function hasAudibleIncrease(actor: string, previous: Spaces, next: Spaces) {
  return (["booking", "dm", "group"] as const).some(space =>
    Object.entries(next[space]).some(([id, thread]) =>
      thread.unread > (previous[space][id]?.unread ?? 0) && !isQuiet({actor, space, id})));
}
