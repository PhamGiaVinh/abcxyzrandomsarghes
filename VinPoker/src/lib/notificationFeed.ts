export type NotificationFeed = "all" | "unread" | "bulletins" | "chat";

export const bulletinTypes = [
  "system_announcement", "registration_confirmed", "schedule_updated",
  "club_schedule_updated", "tournament_created",
] as const;

// Accept only an opaque job reference. Never use history state as a return URL.
export function pushJobFromHash(hash: unknown): string | undefined {
  return typeof hash === "string"
    ? /^#push=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.exec(hash)?.[1]
    : undefined;
}
