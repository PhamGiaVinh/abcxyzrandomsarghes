import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

// Compare calendar dates rather than elapsed hours across DST and midnight.
function dayNumber(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

export function useInboxTime() {
  const { i18n } = useTranslation();
  const locale = i18n?.resolvedLanguage || i18n?.language || "vi";
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    let timer: number;
    function sync() {
      window.clearTimeout(timer);
      const now = new Date();
      setToday(now);
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(sync, midnight.getTime() - now.getTime());
    }
    function resume() { if (!document.hidden) sync(); }
    sync();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, []);

  return useMemo(() => {
    const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
    const date = new Intl.DateTimeFormat(locale, { month: "numeric", day: "numeric" });
    const full = new Intl.DateTimeFormat(locale, { year: "numeric", month: "numeric", day: "numeric" });
    const current = dayNumber(today);
    return (iso?: string | null) => {
      if (!iso) return null;
      const sent = new Date(iso);
      if (!Number.isFinite(sent.getTime())) return null;
      const age = current - dayNumber(sent);
      const format = age === 0 ? clock : age > 0 && age < 7 ? weekday :
        sent.getFullYear() === today.getFullYear() ? date : full;
      const detail = full.format(sent) + " · " + clock.format(sent);
      return <time dateTime={iso} title={detail} aria-label={detail}
        className="ml-auto max-w-full text-xs tabular-nums text-muted-foreground [overflow-wrap:anywhere]">
        {format.format(sent)}
      </time>;
    };
  }, [locale, today]);
}
