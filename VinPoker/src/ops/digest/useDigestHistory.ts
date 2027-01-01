import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

// Remove the report before the browser freezes this history entry.
export function useDigestHistory(scope: "primary" | "ops") {
  const [suspended, setSuspended] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const suspend = (event: PageTransitionEvent) => {
      if (event.persisted) flushSync(() => setSuspended(true));
    };
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // Ops auth and capabilities are owned by providers above this route.
      if (scope === "ops") return window.location.reload();
      setRevision(value => value + 1);
      setSuspended(false);
    };
    window.addEventListener("pagehide", suspend);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", suspend);
      window.removeEventListener("pageshow", restore);
    };
  }, [scope]);
  return { suspended, revision };
}
