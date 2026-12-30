import { useSyncExternalStore } from "react";

const initial = { online: true, visible: true, epoch: 0 };
let access = initial;
const listeners = new Set<() => void>();

function snapshot() {
  const online = navigator.onLine;
  const visible = document.visibilityState !== "hidden";
  if (access.online !== online || access.visible !== visible) {
    access = { online, visible, epoch: access.epoch + 1 };
  }
  return access;
}
function refresh() {
  snapshot();
  listeners.forEach(notify => notify());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
  }
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) {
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
