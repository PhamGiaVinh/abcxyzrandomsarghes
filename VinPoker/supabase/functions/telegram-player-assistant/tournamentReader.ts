import { calendarStatuses, type ScheduleReader } from "./schedule.ts";

// The caller supplies a server-scoped GET transport. No credentials in the bot.
export function tournamentReader(
  get: (path: string) => Promise<Response>,
): ScheduleReader {
  return async (clubId, id) => {
    const query = new URLSearchParams({
      select: "id,club_id,start_time,status,deleted_at",
      club_id: "eq." + clubId,
      id: "eq." + id,
      deleted_at: "is.null",
      status: "in.(" + calendarStatuses.join(",") + ")",
      limit: "2",
    });
    const response = await get("/rest/v1/tournaments?" + query);
    if (response.status !== 200) return null;
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length !== 1) return null;
    const event = rows[0];
    if (
      event?.club_id !== clubId || event.id !== id ||
      !calendarStatuses.some((status) => status === event.status) ||
      event.deleted_at !== null ||
      typeof event.start_time !== "string"
    ) return null;
    return event;
  };
}
