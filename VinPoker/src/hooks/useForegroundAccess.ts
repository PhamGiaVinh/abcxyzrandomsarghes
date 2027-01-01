import { useSyncExternalStore } from "react";

const initial = { online: true, visible: true, epoch: 0 };
let access = initial;
let pageAway = false;
const listeners = new Set<() => void>();

function snapshot() {
  const online = navigator.onLine;
  const visible = !pageAway && document.visibilityState !== "hidden";
  if (access.online !== online || access.visible !== visible) {
    access = { online, visible, epoch: access.epoch + 1 };
  }
  return access;
}
function refresh() {
  snapshot();
  listeners.forEach(notify => notify());
}
// A cached page can resume without a visibility transition. Invalidate the
// shared generation even when only the persisted pageshow reached the app.
function leavePage() {
  pageAway = true;
  refresh();
}
function restorePage(event: PageTransitionEvent) {
  if (!pageAway && !event.persisted) return;
  if (!pageAway && access.visible) access = { ...access, epoch: access.epoch + 1 };
  pageAway = false;
  refresh();
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    window.addEventListener("pagehide", leavePage);
    window.addEventListener("pageshow", restorePage);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
  }
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
      window.removeEventListener("pagehide", leavePage);
      window.removeEventListener("pageshow", restorePage);
      pageAway = false;
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    }
  };
}
const inactive = () => initial;
const skip = () => () => {};

// Bell and inbox observers may mount at different times. Share the current
// foreground generation so they read the same query after a reconnect.
export function useForegroundAccess(live: boolean) {
  return useSyncExternalStore(live ? subscribe : skip, live ? snapshot : inactive, inactive);
}
