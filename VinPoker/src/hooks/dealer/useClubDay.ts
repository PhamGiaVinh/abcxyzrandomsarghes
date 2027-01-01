import { useEffect, useState } from "react";
import { localTodayDate } from "@/lib/dealerApp/clock";
import { DEALER_TZ_OFFSET_MINUTES } from "@/lib/dealerApp/constants";

const dayMs = 86_400_000;

// A suspended phone may miss the midnight timer or resume from the back/forward cache.
export function useClubDay() {
  const [today, setToday] = useState(localTodayDate);
  useEffect(() => {
    let timer: number;
    const update = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const now = Date.now();
      setToday(localTodayDate());
      const elapsed = (now + DEALER_TZ_OFFSET_MINUTES * 60_000) % dayMs;
      timer = window.setTimeout(update, dayMs - elapsed);
    };
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("pageshow", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("pageshow", update);
    };
  }, []);
  return today;
}
