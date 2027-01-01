import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Loader2, Trash2, RefreshCw, Send, CalendarClock, BookOpen, Bot } from "lucide-react";

const sb = supabase as any;

interface PostRow {
  id: string;
  club_id: string;
  title: string | null;
  body: string;
  channels: string[];
  status: string;
  scheduled_at: string | null;
  sent_at: string | null;
  compliance_status: string;
  compliance_flags: string[];
  source_kind: string | null;
  created_at: string;
}
interface ChannelRow { post_id: string; channel: string; status: string }

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  draft: "outline",
  scheduled: "secondary",
  processing: "secondary",
  sent: "default",
  failed: "destructive",
  cancelled: "outline",
};

interface Props { clubId: string; refreshKey: number; onChanged: () => void }

export const PostList = (props: Props) => <ClubPosts key={props.clubId} {...props} />;

const ClubPosts = ({ clubId, refreshKey, onChanged }: Props) => {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState("all");
  const [failure, setFailure] = useState<"posts" | "delivery" | null>(null);
  const [retry, setRetry] = useState(0);
  const [posts, setPosts] = useState<PostRow[]>([]);
  const [channelsByPost, setChannelsByPost] = useState<Record<string, ChannelRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [scheduleFor, setScheduleFor] = useState<string | null>(null);
  const [scheduleAt, setScheduleAt] = useState("");

  const load = useCallback(() => setRetry(n => n + 1), []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailure(null);
    setPosts([]);
    setChannelsByPost({});
    void (async () => {
      try {
        if (!clubId) throw new Error("marketing_club");
        const { data, error } = await sb.from("marketing_posts")
          .select("id,club_id,title,body,channels,status,scheduled_at,sent_at,compliance_status,compliance_flags,source_kind,created_at")
          .eq("club_id", clubId).order("created_at", { ascending: false }).limit(50);
        if (!active) return;
        if (error || !Array.isArray(data) || data.some(p => !p?.id || p.club_id !== clubId ||
            !Array.isArray(p.channels) || (p.compliance_flags != null && !Array.isArray(p.compliance_flags)) || !Object.prototype.hasOwnProperty.call(STATUS_VARIANT, p.status))) throw new Error("marketing_posts");
        const rows = data as PostRow[];
        setPosts(rows);
        if (!rows.length) return;
        try {
          const ids = rows.map(row => row.id);
          const response = await sb.from("post_channel_status").select("post_id,channel,status").in("post_id", ids);
          if (!active) return;
          if (response.error || !Array.isArray(response.data)) throw new Error("delivery_status");
          const map: Record<string, ChannelRow[]> = Object.create(null);
          for (const row of response.data as ChannelRow[]) {
            if (!ids.includes(row.post_id) || !row.channel || !row.status) throw new Error("delivery_scope");
            (map[row.post_id] ||= []).push(row);
          }
          setChannelsByPost(map);
        } catch {
          if (active) setFailure("delivery");
        }
      } catch {
        if (active) setFailure("posts");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [clubId, refreshKey, retry]);

  const onCancel = async (id: string) => {
    setCancelling(id);
    try {
      const { data, error } = await sb.rpc("marketing_cancel_post", { p_post_id: id });
      if (error || data?.error) { toast.error(error?.message ?? data?.error ?? "error"); return; }
      toast.success(t("marketing.list.cancelled"));
      onChanged();
    } finally { setCancelling(null); }
  };

  // Publish-time compliance is re-checked server-side (marketing_schedule_post) — surface it nicely.
  const publishError = (err: any): string => {
    const code = err?.error ?? err?.message ?? "";
    if (code === "COMPLIANCE_BLOCKED") {
      const flags = Array.isArray(err?.flags) ? err.flags.join(", ") : "";
      return t("marketing.composer.errCompliance", { terms: flags });
    }
    if (code === "CHANNEL_NOT_CONFIGURED") return t("marketing.composer.errChannel", { channel: err?.channel ?? "" });
    if (code === "NO_CHANNELS") return t("marketing.composer.errNoChannels");
    return code || t("marketing.composer.errGeneric");
  };

  // Publish a draft now (null) or schedule it for a chosen time (ISO).
  const onPublish = async (id: string, whenIso: string | null) => {
    setPublishing(id);
    try {
      const { data, error } = await sb.rpc("marketing_schedule_post", { p_post_id: id, p_scheduled_at: whenIso });
      if (error) { toast.error(error.message); return; }
      if (data?.error) { toast.error(publishError(data)); return; }
      toast.success(whenIso ? t("marketing.list.scheduledOk") : t("marketing.list.publishing"));
      setScheduleFor(null); setScheduleAt("");
      onChanged();
    } finally { setPublishing(null); }
  };

  if (loading) return <div className="space-y-2"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>;

  const refresh = <Button variant="ghost" className="min-h-11" onClick={load}>
    <RefreshCw aria-hidden className="mr-1.5 size-4" />{t("marketing.list.refresh")}
  </Button>;
  if (failure === "posts" || !posts.length) {
    return <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-2 py-6 text-sm text-muted-foreground">
        <p role={failure ? "alert" : "status"}>{t(failure ? "marketing.postsError" : "marketing.list.empty")}</p>
        {refresh}
      </CardContent>
    </Card>;
  }

  const fmtTime = (iso: string | null) => iso && Number.isFinite(Date.parse(iso))
    ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" }) : "—";
  const groups = [
    { id: "all", label: t("common.all"), rows: posts },
    { id: "attention", label: t("marketing.attention"), rows: posts.filter(p =>
      p.status === "failed" || (p.status === "draft" && p.compliance_status === "blocked") ||
      channelsByPost[p.id]?.some(c => c.status === "failed")) },
    ...["draft", "scheduled", "processing", "sent", "cancelled"].map(id => ({
      id, label: t("marketing.status." + id), rows: posts.filter(p => p.status === id),
    })),
  ];
  const visible = groups.find(g => g.id === filter)?.rows ?? posts;

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-sm text-muted-foreground">{t("marketing.recentPosts", { count: posts.length })}</p>
        {refresh}
      </div>
      {failure === "delivery" && <p role="alert" className="rounded-xl border p-3 text-sm">{t("marketing.deliveryError")}</p>}
      <div className="flex flex-wrap gap-1.5">
        {groups.filter(g => g.rows.length || g.id === filter).map(g =>
          <button key={g.id} type="button" aria-pressed={filter === g.id} onClick={() => setFilter(g.id)}
            className="flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-2.5 text-sm font-medium aria-pressed:bg-[#841226] aria-pressed:text-white">
            {g.label} <span className="tabular-nums">{g.rows.length}</span>
          </button>)}
      </div>
      {!visible.length && <p role="status" className="text-sm">{t("marketing.noMatchingPosts")}</p>}
      {visible.map((p) => (
        <Card key={p.id}>
          <CardContent className="space-y-2 px-4 py-4 [overflow-wrap:anywhere] [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:whitespace-normal">
            <div className="flex flex-col-reverse items-start justify-between gap-2 sm:flex-row">
              <div className="min-w-0 max-w-full">
                {p.title && <div className="truncate font-medium text-foreground">{p.title}</div>}
                <div className="line-clamp-2 whitespace-pre-wrap text-sm text-muted-foreground">{p.body}</div>
              </div>
              <div className="flex max-w-full flex-wrap items-center gap-1.5">
                {p.source_kind === "auto_event" && (
                  <Badge variant="secondary" className="gap-1"><Bot className="h-3 w-3" />{t("marketing.list.autoBadge")}</Badge>
                )}
                <Badge variant={STATUS_VARIANT[p.status] ?? "outline"}>{t(`marketing.status.${p.status}`)}</Badge>
              </div>
            </div>

            <Dialog>
              <DialogTrigger asChild>
                <button type="button" aria-label={[t("marketing.list.review"), p.title || p.body?.slice(0, 60)].join(" · ")} className="flex min-h-11 max-w-full items-center gap-2 text-sm font-semibold text-[#841226] underline-offset-4 hover:underline dark:text-[#f0ca8d]">
                  <BookOpen aria-hidden className="size-4 shrink-0" />
                  {t("marketing.list.review")}
                </button>
              </DialogTrigger>
              <DialogContent closeLabel={t("marketing.list.closeReview")}
                className="flex max-h-[90dvh] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 [&>button]:right-1.5 [&>button]:top-1.5 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center [&>button]:text-white [&>button]:opacity-100 motion-reduce:!animate-none dark:border-[#704337] dark:bg-[#210f12]">
                <div className="flex flex-wrap items-center gap-2 border-b bg-[#64101c] py-4 pl-5 pr-14 text-sm font-semibold text-[#ffe4b0]">
                  <BookOpen aria-hidden className="size-4 shrink-0" />
                  <DialogTitle className="text-base leading-snug">{t("marketing.list.review")}</DialogTitle>
                </div>
                <div tabIndex={0} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5 [overflow-wrap:anywhere]">
                  <DialogDescription className="space-y-1 text-sm" asChild>
                    <div>
                      <div className="font-medium text-foreground">{t(`marketing.status.${p.status}`)} · {t("marketing.list.channels")} · {p.channels.join(", ") || "—"}</div>
                      {Number.isFinite(Date.parse(p.created_at)) && <div>{t("marketing.list.created")} <time dateTime={p.created_at}>{fmtTime(p.created_at)}</time></div>}
                      {p.scheduled_at && <div>{t("marketing.list.scheduledAt")} <time dateTime={p.scheduled_at}>{fmtTime(p.scheduled_at)}</time></div>}
                      {p.sent_at && <div>{t("marketing.list.sentAt")} <time dateTime={p.sent_at}>{fmtTime(p.sent_at)}</time></div>}
                    </div>
                  </DialogDescription>
                  {p.compliance_status === "blocked" && <p className="text-sm font-semibold text-red-700 dark:text-red-300">
                    {[t("marketing.list.blocked"), ...(p.compliance_flags ?? [])].join(" · ")}
                  </p>}
                  {p.title && <h3 className="whitespace-pre-wrap text-xl font-semibold leading-snug">{p.title}</h3>}
                  <p className="whitespace-pre-wrap text-base leading-relaxed">{p.body}</p>
                </div>
              </DialogContent>
            </Dialog>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>{t("marketing.list.channels")}: {(p.channels ?? []).join(", ") || "—"}</span>
              {p.scheduled_at && <span>{t("marketing.list.scheduledAt")}: {fmtTime(p.scheduled_at)}</span>}
              {p.sent_at && <span>{t("marketing.list.sentAt")}: {fmtTime(p.sent_at)}</span>}
            </div>

            {p.compliance_status === "blocked" && (
              <div className="text-xs font-semibold text-red-700 dark:text-red-300">
                {[t("marketing.list.blocked"), ...(p.compliance_flags ?? [])].join(" · ")}
              </div>
            )}

            {(channelsByPost[p.id] ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {(channelsByPost[p.id] ?? []).map((c) => (
                  <Badge key={c.channel} variant={c.status === "sent" ? "default" : c.status === "failed" ? "destructive" : "secondary"}>
                    {c.channel}: {t(`marketing.delivery.${c.status}`)}
                  </Badge>
                ))}
              </div>
            )}

            {(p.status === "draft" || p.status === "scheduled") && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  {p.status === "draft" && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => onPublish(p.id, null)}
                        disabled={p.compliance_status === "blocked" || publishing === p.id}
                      >
                        {publishing === p.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
                        {t("marketing.list.publishNow")}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => { setScheduleFor(scheduleFor === p.id ? null : p.id); setScheduleAt(""); }}
                        disabled={p.compliance_status === "blocked" || publishing === p.id}
                      >
                        <CalendarClock className="mr-1.5 h-4 w-4" />{t("marketing.list.scheduleLater")}
                      </Button>
                    </>
                  )}
                  <Button variant="outline" size="sm" onClick={() => onCancel(p.id)} disabled={cancelling === p.id}>
                    {cancelling === p.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1.5 h-4 w-4" />}
                    {t("marketing.list.cancel")}
                  </Button>
                </div>

                {p.status === "draft" && p.compliance_status === "blocked" && (
                  <p className="text-sm text-red-700 dark:text-red-300">{t("marketing.list.blockedCantPublish")}</p>
                )}

                {scheduleFor === p.id && p.compliance_status !== "blocked" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="w-full min-w-0 max-w-full sm:w-auto" />
                    <Button
                      size="sm"
                      onClick={() => scheduleAt && onPublish(p.id, new Date(scheduleAt).toISOString())}
                      disabled={!scheduleAt || publishing === p.id}
                    >
                      {t("marketing.list.confirmSchedule")}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
};
