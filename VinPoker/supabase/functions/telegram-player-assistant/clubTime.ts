export type ServiceZone = (chat: number) => Promise<string | undefined>;

// Use the club setting from this response, never the worker or guest timezone.
// The numeric offset distinguishes repeated wall times at a DST transition.
export function clubTime(ms: number, zone: unknown, fallback: "minute" | "second" | "iso" = "second") {
  if (typeof zone === "string" && zone.includes("/")) {
    try {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
        hourCycle: "h23", timeZoneName: "longOffset",
      }).formatToParts(ms);
      const d = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
      return d.year + "-" + d.month + "-" + d.day + " " +
        d.hour + ":" + d.minute + (fallback === "minute" ? "" : ":" + d.second) + " " + d.timeZoneName;
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
    }
  }
  const utc = new Date(ms).toISOString();
  if (fallback === "iso") return utc;
  return utc.slice(0, fallback === "minute" ? 16 : 19).replace("T", " ") + " UTC";
}
