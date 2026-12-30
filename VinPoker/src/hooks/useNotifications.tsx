import { useEffect, useState, useCallback, useRef, useId } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { playSuccessSound, playErrorSound, playWarningSound, playInfoSound, playAlertSound } from "@/lib/notifySound";
import { bulletinTypes, type NotificationFeed } from "@/lib/notificationFeed";
import i18n from "@/i18n";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";

export type NotificationType =
  | "deal_committed"
  | "deal_funded"
  | "purchase_funded"
  | "deal_auto_cancelled"
  | "deal_auto_closed"
  | "deal_expiring_soon"
  | "deal_refunded"
  | "player_checked_in"
  | "result_entered"
  | "result_verified"
  | "result_disputed"
  | "release_requested"
  | "payout_executed"
  | "system_announcement"
  | "schedule_updated"
  | "club_schedule_updated"
  | "registration_confirmed"
  | "tournament_created"
  | "stream_live"
  | "chat_message"
  | "verification_approved"
  | "verification_rejected"
  | "package_purchase_paid"
  | "player_busted_out"
  | "profile_updated";

export interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

const ROUTE_FOR: Record<NotificationType, (data: Record<string, unknown>) => string> = {
  deal_committed: () => "/staking/my-deals",
  deal_funded: () => "/staking/my-deals",
  purchase_funded: () => "/staking/my-deals",
  deal_auto_cancelled: () => "/staking/my-deals",
  deal_auto_closed: () => "/staking/my-deals",
  deal_expiring_soon: () => "/staking/portfolio",
  deal_refunded: () => "/staking/my-deals",
  player_checked_in: () => "/staking/portfolio",
  result_entered: () => "/admin/staking",
  result_verified: () => "/staking/portfolio",
  result_disputed: () => "/staking/my-deals",
  release_requested: () => "/staking/portfolio",
  payout_executed: () => "/staking/portfolio",
  system_announcement: () => "/",
  schedule_updated: () => "/",
  club_schedule_updated: () => "/",
  registration_confirmed: () => "/",
  tournament_created: () => "/",
  stream_live: () => "/",
  chat_message: (data) => typeof data?.group_id === "string"
    && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(data.group_id)
      ? `/group/${data.group_id}` : "/inbox",
  verification_approved: () => "/account",
  verification_rejected: () => "/account",
  package_purchase_paid: () => "/packages",
  player_busted_out: () => "/staking/my-deals",
  profile_updated: () => "/account",
};

export const ICON_FOR: Record<NotificationType, string> = {
  deal_committed: "🤝",
  deal_funded: "💰",
  purchase_funded: "💰",
  deal_auto_cancelled: "⏰",
  deal_auto_closed: "🚪",
  deal_expiring_soon: "⏳",
  deal_refunded: "💸",
  player_checked_in: "🎯",
  result_entered: "📝",
  result_verified: "✅",
  result_disputed: "⚠️",
  release_requested: "🔐",
  payout_executed: "🎉",
  system_announcement: "📣",
  schedule_updated: "📅",
  club_schedule_updated: "📅",
  registration_confirmed: "🎫",
  tournament_created: "🏆",
  stream_live: "🔴",
  chat_message: "💬",
  verification_approved: "🆔",
  verification_rejected: "❌",
  package_purchase_paid: "🎫",
  player_busted_out: "💥",
  profile_updated: "📝",
};

const SOUND_FOR: Record<string, () => void> = {
  deal_committed: playSuccessSound,
  deal_funded: playSuccessSound,
  purchase_funded: playSuccessSound,
  payout_executed: playSuccessSound,
  verification_approved: playSuccessSound,
  player_checked_in: playSuccessSound,
  result_verified: playSuccessSound,
  deal_auto_cancelled: playErrorSound,
  deal_auto_closed: playErrorSound,
  deal_refunded: playErrorSound,
  verification_rejected: playErrorSound,
  result_disputed: playErrorSound,
  deal_expiring_soon: playWarningSound,
  release_requested: playWarningSound,
  result_entered: playInfoSound,
  system_announcement: playAlertSound,
  club_schedule_updated: playInfoSound,
  tournament_created: playInfoSound,
  stream_live: playAlertSound,
  package_purchase_paid: playSuccessSound,
  player_busted_out: playErrorSound,
  profile_updated: playInfoSound,
};

export function routeForNotification(n: Pick<NotificationRow, "type" | "data">) {
  return ROUTE_FOR[n.type]?.(n.data) ?? "/";
}

export function useNotifications(limit = 20, onNewNotification?: (notification: NotificationRow) => void, feed: NotificationFeed = "all", pushJob?: string) {
  const instanceId = useId();
  const subscriptionGeneration = useRef(0);
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const scopeRef = useRef({ userId });
  if (scopeRef.current.userId !== userId) scopeRef.current = { userId };
  const actorScope = scopeRef.current;
  const viewRef = useRef({ actorScope, feed, pushJob });
  if (viewRef.current.actorScope !== actorScope || viewRef.current.feed !== feed || viewRef.current.pushJob !== pushJob) viewRef.current = { actorScope, feed, pushJob };
  const view = viewRef.current;
  const announced = useRef({ scope: actorScope, ids: new Set<string>() });
  if (announced.current.scope !== actorScope) announced.current = { scope: actorScope, ids: new Set<string>() };
  const lifetime = useRef({ mounted: false, generation: 0 });
  const isCurrentScope = useCallback((generation = lifetime.current.generation) =>
    lifetime.current.mounted && lifetime.current.generation === generation && scopeRef.current === actorScope,
  [actorScope]);
  const readGeneration = useRef(0);
  const activeRead = useRef<AbortController | null>(null);
  const [snapshotScope, setSnapshotScope] = useState<typeof view | null>(null);
  const [failure, setFailure] = useState<{ scope: typeof view; message: string } | null>(null);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const currentLifetime = lifetime.current;
    currentLifetime.mounted = true;
    currentLifetime.generation += 1;
    return () => {
      currentLifetime.mounted = false;
      currentLifetime.generation += 1;
    };
  }, []);

  const fetchAll = useCallback(async () => {
    // Older reads and pending clicks must not replace another account or tab.
    if (!isCurrentScope() || viewRef.current !== view) return;
    const capturedLifetime = lifetime.current.generation;
    const generation = ++readGeneration.current;
    activeRead.current?.abort();
    activeRead.current = null;
    if (!userId) {
      setItems([]);
      setUnreadCount(0);
      setSnapshotScope(null);
      setFailure(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setFailure(null);
    const controller = new AbortController();
    activeRead.current = controller;
    try {
    // A push is a single receipt, not a filter on the latest 100 notifications.
    if (view.pushJob) {
      setSnapshotScope(null);
      const client = supabase as unknown as {
        rpc(name: "push_notice_id_v1", args: {p_job: string}): {
          abortSignal(signal: AbortSignal): PromiseLike<{data: unknown; error: unknown}>;
        };
      };
      const resolved = await waitForManualPlayerResponse(Promise.resolve(
        client.rpc("push_notice_id_v1", {p_job:view.pushJob}).abortSignal(controller.signal)
      ), 10000);
      if (!isCurrentScope(capturedLifetime) || viewRef.current !== view || generation !== readGeneration.current) return;
      if (resolved.error) throw resolved.error;
      const id = resolved.data;
      let item: NotificationRow | undefined;
      if (id !== null) {
        if (typeof id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new Error("INVALID_NOTICE_ID");
        const result = await waitForManualPlayerResponse(Promise.resolve(
          supabase.from("notifications").select("*").eq("user_id", userId).eq("id",id).limit(1).abortSignal(controller.signal)
        ),10000);
        if (!isCurrentScope(capturedLifetime) || viewRef.current !== view || generation !== readGeneration.current) return;
        if (result.error) throw result.error;
        item = result.data?.[0] as NotificationRow | undefined;
        if (item && (item.id !== id || item.user_id !== userId)) throw new Error("NOTICE_SCOPE_CHANGED");
      }
      setItems(item ? [item] : []);
      setUnreadCount(item && !item.is_read ? 1 : 0);
      setSnapshotScope(view);
      return;
    }
    const rows = supabase.from("notifications").select("*").eq("user_id", userId);
    if (feed === "bulletins") rows.in("type", bulletinTypes);
    if (feed === "chat") rows.eq("type", "chat_message");
    if (feed === "unread") rows.eq("is_read", false);
    const [list, count] = await waitForManualPlayerResponse(Promise.all([
      rows.order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(limit)
        .abortSignal(controller.signal),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("is_read", false)
        .abortSignal(controller.signal),
    ]), 10000);
    if (!isCurrentScope(capturedLifetime) || generation !== readGeneration.current) return;
    if (list.error || count.error) throw list.error ?? count.error;
    if (!Array.isArray(list.data) || typeof count.count !== "number"
      || !Number.isSafeInteger(count.count) || count.count < 0) {
      throw new Error("Không xác minh được danh sách hoặc số thông báo chưa đọc. Hãy thử lại.");
    }
    setItems(list.data as NotificationRow[]);
    setUnreadCount(count.count);
    setSnapshotScope(view);
    } catch (reason) {
      if (isCurrentScope(capturedLifetime) && generation === readGeneration.current) {
        setFailure({ scope: view, message: reason instanceof Error && reason.message === "MANUAL_PLAYER_OUTCOME_UNKNOWN"
          ? "Không tải được thông báo trong 10 giây. Hãy thử lại."
          : reason instanceof Error ? reason.message : String((reason as { message?: string })?.message ?? "Không tải được thông báo") });
      }
    } finally {
      controller.abort();
      if (activeRead.current === controller) activeRead.current = null;
      if (isCurrentScope(capturedLifetime) && generation === readGeneration.current) setLoading(false);
    }
  }, [userId, limit, view, feed, isCurrentScope]);

  // Keep one subscription per account when switching views.
  const refreshCurrent = useRef(fetchAll);
  useEffect(() => {
    refreshCurrent.current = fetchAll;
    fetchAll();
    return () => { activeRead.current?.abort(); };
  }, [fetchAll]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const ch = supabase
      .channel(`notifications:${userId}:${instanceId}:${++subscriptionGeneration.current}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => {
          if (!active || !isCurrentScope() || payload.new?.user_id !== userId) return;
          const notificationId = payload.new?.id;
          if (typeof notificationId !== "string") return;
          if (announced.current.ids.has(notificationId)) { void refreshCurrent.current(); return; }
          announced.current.ids.add(notificationId);
          if (announced.current.ids.size > 512) {
            const oldest = announced.current.ids.values().next().value;
            if (oldest !== undefined) announced.current.ids.delete(oldest);
          }
          onNewNotification?.(payload.new as NotificationRow);
          const newType = payload.new?.type as string;
          (SOUND_FOR[newType] ?? playAlertSound)();
          refreshCurrent.current();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => { if (active) void refreshCurrent.current(); },
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => { if (active) void refreshCurrent.current(); },
      )
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(ch);
    };
  }, [userId, onNewNotification, isCurrentScope, instanceId]);

  const markRead = useCallback(async (id: string) => {
    if (!userId || !isCurrentScope() || viewRef.current !== view) return false;
    const capturedLifetime = lifetime.current.generation;
    try {
      const result = await waitForManualPlayerResponse(Promise.resolve(
        supabase.from("notifications").update({ is_read: true }).eq("id", id).eq("user_id", userId),
      ), 10000);
      if (!isCurrentScope(capturedLifetime)) return false;
      if (result.error) throw result.error;
      await refreshCurrent.current();
      return isCurrentScope(capturedLifetime) && viewRef.current === view;
    } catch (reason) {
      if (isCurrentScope(capturedLifetime)) setFailure({ scope: view, message: reason instanceof Error && reason.message === "MANUAL_PLAYER_OUTCOME_UNKNOWN"
        ? "Chưa xác minh được thao tác đã đọc trong 10 giây. Hãy tải lại danh sách để đối chiếu."
        : reason instanceof Error ? reason.message : String((reason as { message?: string })?.message ?? "Không đánh dấu được thông báo") });
      return false;
    }
  }, [userId, view, isCurrentScope]);

  const markAllRead = useCallback(async () => {
    if (!userId || !isCurrentScope() || viewRef.current !== view) return false;
    const capturedLifetime = lifetime.current.generation;
    try {
    const result = await waitForManualPlayerResponse(Promise.resolve(supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", userId)
      .eq("is_read", false)), 10000);
    if (!isCurrentScope(capturedLifetime)) return false;
    if (result.error) throw result.error;
    await refreshCurrent.current();
    return isCurrentScope(capturedLifetime) && viewRef.current === view;
    } catch (reason) {
      if (isCurrentScope(capturedLifetime)) setFailure({ scope: view, message: reason instanceof Error && reason.message === "MANUAL_PLAYER_OUTCOME_UNKNOWN"
        ? "Chưa xác minh được thao tác đã đọc trong 10 giây. Hãy tải lại danh sách để đối chiếu."
        : reason instanceof Error ? reason.message : String((reason as { message?: string })?.message ?? "Không đánh dấu được thông báo") });
      return false;
    }
  }, [userId, view, isCurrentScope]);

  const sameScope = snapshotScope === view;
  const error = failure?.scope === view ? failure.message : null;
  return { items: sameScope ? items : [], unreadCount: snapshotScope?.actorScope === actorScope ? unreadCount : 0, loading: loading || (Boolean(userId) && !sameScope && !error), error, markRead, markAllRead, refresh: fetchAll };
}

export function timeAgo(iso: string) {
  const sec = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return i18n.t("timeAgo.secondsAgo", { count: sec });
  const min = Math.floor(sec / 60);
  if (min < 60) return i18n.t("timeAgo.minutesAgo", { count: min });
  const hr = Math.floor(min / 60);
  if (hr < 24) return i18n.t("timeAgo.hoursAgo", { count: hr });
  const d = Math.floor(hr / 24);
  if (d < 7) return i18n.t("timeAgo.daysAgo", { count: d });
  return new Date(iso).toLocaleDateString("vi-VN");
}
