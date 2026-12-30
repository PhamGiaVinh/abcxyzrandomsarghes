import { useLayoutEffect, useState } from "react";

// A sensitive view must start a fresh read after leaving the foreground or reconnecting.
export function useSalaryVisibility(live: boolean) {
  const [access, setAccess] = useState(() => ({
    online: navigator.onLine, visible: document.visibilityState !== "hidden", epoch: 0,
  }));
  useLayoutEffect(() => {
    if (!live) return;
    const refresh = () => {
      const online = navigator.onLine;
      const visible = document.visibilityState !== "hidden";
      // A rapid hide/resume can be batched into one render. Still isolate the old RPC.
      setAccess(previous => previous.online === online && previous.visible === visible
        ? previous : { online, visible, epoch: previous.epoch + 1 });
    };
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [live]);
  return access;
}
