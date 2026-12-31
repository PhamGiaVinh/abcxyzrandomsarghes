import { CalendarDays, Megaphone, MessagesSquare, TicketCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ICON_FOR, type NotificationType } from "@/hooks/useNotifications";
import { bulletinTypes } from "@/lib/notificationFeed";

export function NotificationSource({ type }: { type: NotificationType }) {
  const { t } = useTranslation();
  const chat = type === "chat_message";
  if (!chat && !bulletinTypes.some((kind) => kind === type)) return null;
  return (
    <span className="mb-1 block text-xs font-medium text-muted-foreground">
      {t(chat ? "notifications.groupMessage" : "notifications." + type)}
    </span>
  );
}

export function NotificationIcon({ type }: { type: NotificationType }) {
  const Icon = type === "chat_message" ? MessagesSquare
    : type === "registration_confirmed" ? TicketCheck
    : type === "system_announcement" ? Megaphone
    : bulletinTypes.some((kind) => kind === type) ? CalendarDays : null;
  return Icon ? (
    <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
      <Icon className="h-5 w-5" />
    </span>
  ) : <span aria-hidden="true" className="w-9 shrink-0 text-center text-xl">{ICON_FOR[type]}</span>;
}
