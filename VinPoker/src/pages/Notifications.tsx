import type { NotificationFeed } from "@/lib/notificationFeed";
import { NotificationIcon, NotificationSource } from "@/components/notifications/NotificationSource";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useNotifications, routeForNotification, timeAgo } from "@/hooks/useNotifications";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function Notifications() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<NotificationFeed>("all");
  const { items, unreadCount, loading, error, markRead, markAllRead, refresh } = useNotifications(100, undefined, tab);
  const nav = useNavigate();

  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-5">
        <h1 className="text-2xl font-bold">{t("notifications.title")}</h1>
        {(tab === "all" || tab === "unread") && <Button variant="outline" size="sm" onClick={markAllRead} disabled={unreadCount === 0 || loading || Boolean(error)}>
          {t("notifications.markAllRead")}
        </Button>}
      </div>

      <Tabs value={tab} onValueChange={(v) => { if (v === "all" || v === "unread" || v === "bulletins" || v === "chat") setTab(v); }}>
        <TabsList aria-label={t("notifications.title")} className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4">
          {([
            ["all", t("notifications.allFeed")],
            ["unread", t("notifications.tabUnread", { n: unreadCount })],
            ["bulletins", t("notifications.bulletins")],
            ["chat", t("notifications.discussions")],
          ] as const).map(([key, label]) => (
            <TabsTrigger key={key} value={key} className="min-h-11 whitespace-normal px-1">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} className="mt-4">
          {error && <div role="alert" className="py-3 text-sm text-destructive">
            {t("notifications.loadError")}
            <Button variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading}>{t("notifications.retry")}</Button>
          </div>}
          {loading && <div role="status" className="py-3 text-muted-foreground">{t("common.loading")}</div>}
          {items.length === 0 && !loading && !error ? (
            <div className="py-16 text-center text-muted-foreground">{t("notifications.empty")}</div>
          ) : (
            <ul className="border border-border rounded-lg overflow-hidden">
              {items.map((n) => (
                <li key={n.id} className="border-b border-border/50 last:border-b-0">
                <button
                  type="button"
                  onClick={async () => {
                    if (!n.is_read && !(await markRead(n.id))) return;
                    nav(routeForNotification(n));
                  }}
                  className={cn(
                    "w-full text-left px-4 py-3 hover:bg-muted/40 flex gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    !n.is_read && "bg-primary/5 border-l-2 border-l-primary",
                  )}
                >
                  <NotificationIcon type={n.type} />
                  <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                    <NotificationSource type={n.type} />
                    <span className={cn("block text-sm", !n.is_read && "font-semibold")}>{n.title}</span>
                    <span className="block text-sm text-muted-foreground mt-1">{n.body}</span>
                    <span className="block text-xs text-muted-foreground mt-2">{timeAgo(n.created_at)}</span>
                  </span>
                </button>
                </li>
              ))}
            </ul>
          )}
          {items.length === 100 && <p className="mt-3 text-sm text-muted-foreground">{t("notifications.latestLimit")}</p>}
        </TabsContent>
      </Tabs>
    </div>
  );
}
