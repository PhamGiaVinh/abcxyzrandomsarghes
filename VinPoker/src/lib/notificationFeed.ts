export type NotificationFeed = "all" | "unread" | "bulletins" | "chat";

export const bulletinTypes = [
  "system_announcement", "registration_confirmed", "schedule_updated",
  "club_schedule_updated", "tournament_created",
] as const;
