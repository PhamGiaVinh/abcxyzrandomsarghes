import { foldChatSearch } from "@/lib/chatSearch";
import { InboxDraft } from "@/components/groups/InboxDraft";
import { useInboxTime } from "@/hooks/useInboxTime";
import { ReminderFilter, ReminderRow, useInboxReminders } from "@/components/InboxReminders";
import { ModerationReader } from "@/components/groups/ModerationReader";
import type { ThreadIndex } from "@/lib/chatInboxSummary";
import { WorkChat } from '@/components/groups/WorkChat';
import { ClubTasks, useTaskClubs } from '@/components/groups/ClubTasks';
import { BookingSupport } from '@/components/groups/BookingSupport';
import { FEATURES } from '@/lib/featureFlags';
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useUnreadChats } from "@/hooks/useUnreadChats";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { BriefcaseBusiness, Loader2, MessageCircle, Inbox, Search, ArchiveRestore, UserSearch, Send, Users, X } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { GroupList } from "@/components/groups/GroupList";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { useInboxReadLane } from "@/hooks/useInboxReadLane";

type ChatRow = {
  id: string;
  tournament_id: string;
  club_id: string;
  player_id: string;
  status: string;
  payment_confirmed: boolean;
  updated_at: string;
  archived_at: string | null;
};

function UnreadBadge({ threads }: { threads?: ThreadIndex }) {
  if (!threads) return null;
  const total = Object.values(threads).reduce((sum, thread) => sum + thread.unread, 0);
  if (!total) return null;
  return <span className="ms-1 rounded-full bg-[#ffe0a5] px-1.5 py-0.5 text-[11px] font-bold text-[#5a0810]">
    {total > 99 ? "99+" : total}
  </span>;
}

const ChatInbox = () => {
  const {user,session,loading}=useAuth();
  if(loading)return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if(!user)return <Navigate to="/auth" replace state={{ chatPortal: "player" }} />;
  return <ScopedChatInbox key={JSON.stringify([user.id,sessionReadEpoch(session)])}/>;
};

// Remember only the row the user opened. Never serialize the list, previews or search text.
const inboxReturn = new WeakMap<object, {
  epoch: number; actor: string; tab: "dm" | "groups" | "bookings"; archived: boolean; href: string; top: number;
}>();

function InboxSearch({ value, onChange, directory = false }: {
  value: string;
  onChange: (value: string) => void;
  directory?: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const Icon = directory ? UserSearch : Search;
  const label = t(directory ? "chatInbox.searchUsers" : "chatInbox.searchBookings");
  const clear = () => {
    onChange("");
    input.current?.focus({ preventScroll: true });
  };
  return (
    <div className="relative">
      <Icon aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={input}
        value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key !== "Escape" || !value || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          clear();
        }}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        className="h-11 rounded-full border-border bg-muted/60 pl-10 pr-12"
      />
      {value && (
        <button type="button" aria-label={t("chatInbox.clearSearch")} onClick={clear}
          className="absolute right-0 top-0 grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}

const ScopedChatInbox = () => {
  const stamp = useInboxTime();
  const { t } = useTranslation();
  const { user, session, loading, isClubAdmin, isAdmin } = useAuth();
  const list = useRef<HTMLDivElement>(null);
  const [returnTo] = useState(() => {
    const row = session && inboxReturn.get(session);
    return row && row.actor === user?.id && row.epoch === sessionReadEpoch(session) ? row : undefined;
  });
  const work = useTaskClubs(FEATURES.clubTasks ? user?.id ?? null : null);
  const hasWork = FEATURES.clubTasks && work.list.length > 0;
  const [tab, setTab] = useState<string>(returnTo?.tab ?? "dm");
  // On a shared work display never switch to the personal inbox automatically.
  const showWorkTab = hasWork || tab === "work";
  const marks = useInboxReminders(FEATURES.chatReminders ? user?.id : undefined);
  const [bookingsVisited,setBookingsVisited]=useState(returnTo?.tab==="bookings");
  const [workVisited, setWorkVisited] = useState(false);
  useEffect(() => {
    if (!hasWork) {
      setWorkVisited(false);
    } else if (tab === "work") setWorkVisited(true);
  }, [hasWork, tab]);
  const rememberThread = (event: React.MouseEvent) => {
    if (!session || !user || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest("a");
    const href = link?.getAttribute("href");
    if (!link || !href || !/^\/(?:dm|group|chat)\/[^/?#]+(?:\?asReceptionist=[^&/?#]+)?$/.test(href)) return;
    inboxReturn.set(session, {epoch: sessionReadEpoch(session), actor: user.id,
      tab: href.startsWith("/chat/") ? "bookings" : href.startsWith("/dm/") ? "dm" : "groups",
      archived: link.hasAttribute("data-archived-booking"), href, top: link.getBoundingClientRect().top});
  };
  useEffect(() => {
    const root = list.current;
    if (!returnTo || !root || !session) return;
    inboxReturn.delete(session);
    const observer = new MutationObserver(restore);
    const timeout = window.setTimeout(stop, 8000);
    function stop() {
      observer.disconnect();
      window.clearTimeout(timeout);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("wheel", stop);
    }
    function restore() {
      const link = Array.from(root!.querySelectorAll("a")).find(a => a.getAttribute("href") === returnTo!.href);
      if (!link) return;
      stop();
      window.scrollBy(0, link.getBoundingClientRect().top - returnTo!.top);
    }
    window.addEventListener("pointerdown", stop);
    window.addEventListener("wheel", stop);
    observer.observe(root, {childList: true, subtree: true});
    restore();
    return stop;
  }, [returnTo, session]);
  const { perChat, error: unreadError, refresh: refreshUnread, count, conversations, spaces } = useUnreadChats(true);
  const [loadedChats, setChats] = useState<ChatRow[]>([]);
  const [tournaments, setTournaments] = useState<Record<string, any>>({});
  const [clubs, setClubs] = useState<Record<string, any>>({});
  const [profiles, setProfiles] = useState<Record<string, any>>({});
  const [legacyLastMsg, setLastMsg] = useState<Record<string, any>>({});
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const unarchiveFlight = useRef({ busy: false, generation: 0, mounted: true });
  const [unarchivePending, setUnarchivePending] = useState<string | null>(null);
  const [unarchiveBlocked, setUnarchiveBlocked] = useState(false);
  const [unarchiveError, setUnarchiveError] = useState<string | null>(null);
  useEffect(() => {
    const flight = unarchiveFlight.current;
    flight.mounted = true;
    return () => { flight.mounted = false; };
  }, []);

  // A receptionist may lose access while the mobile browser is suspended.
  // Discard the whole private snapshot before a new roster can be displayed.
  const clearBookings = () => {
    setChats([]);
    setTournaments({});
    setClubs({});
    setProfiles({});
    setLastMsg({});
  };
  const {busy,refresh:load} = useInboxReadLane(user?.id ?? null, async signal => {
      const unarchiveRead = { generation: unarchiveFlight.current.generation, safe: !unarchiveFlight.current.busy };
      const { data: cs, error: chatErr } = await supabase
        .from("booking_chats")
        .select("id,tournament_id,club_id,player_id,status,payment_confirmed,updated_at,archived_at")
        .order("updated_at", { ascending: false }).abortSignal(signal);
      if (chatErr || !Array.isArray(cs)) throw new Error("booking_read_failed");
      const list = cs as ChatRow[];

      if (list.length === 0) {
        return {list,tours:[],clubs:[],profiles:[],messages:[],unarchiveRead};
      }

      const tIds = Array.from(new Set(list.map((c) => c.tournament_id)));
      const cIds = Array.from(new Set(list.map((c) => c.club_id)));
      const pIds = Array.from(new Set(list.map((c) => c.player_id)));
      const chatIds = list.map((c) => c.id);

      const [tRes, cRes, pRes, mRes] = await Promise.all([
        supabase.from("tournaments").select("id,name,start_time").in("id", tIds).abortSignal(signal),
        supabase.from("clubs").select("id,name,owner_id").in("id", cIds).abortSignal(signal),
        supabase.from("profiles").select("user_id,display_name,phone").in("user_id", pIds).abortSignal(signal),
        FEATURES.chatInboxSummary ? {data:[],error:null} : supabase
          .from("chat_messages")
          .select("chat_id,content,kind,created_at,sender_id")
          .in("chat_id", chatIds)
          .order("created_at", { ascending: false })
          .limit(500).abortSignal(signal),
      ]);
      if ([tRes,cRes,pRes,mRes].some(result=>result.error||!Array.isArray(result.data))) throw new Error("booking_details_failed");
      return {list,tours:tRes.data,clubs:cRes.data,profiles:pRes.data,messages:mRes.data,unarchiveRead};
    }, value => {
      setChats(value.list);
      setTournaments(Object.fromEntries(value.tours.map(t => [t.id,t])));
      setClubs(Object.fromEntries(value.clubs.map(c => [c.id,c])));
      setProfiles(Object.fromEntries(value.profiles.map(p => [p.user_id,p])));
      // Pick latest message per chat
      const latest: Record<string, any> = {};
      for (const m of value.messages) {
        if (!latest[m.chat_id]) latest[m.chat_id] = m;
      }
      setLastMsg(latest);
      setError(null);
      if (value.unarchiveRead.safe && value.unarchiveRead.generation === unarchiveFlight.current.generation
        && !unarchiveFlight.current.busy) {
        setUnarchiveBlocked(false);
        setUnarchiveError(null);
      }
    }, reason => {
      if (reason === "offline") clearBookings();
      setError(t("chatInbox.loadFail"));
    }, { resumeOnReturn: true, onSuspend: clearBookings });

  useEffect(() => {
    if (loading) return;
    if (!user?.id) return;
    // Polling instead of Realtime to avoid holding a WebSocket per inbox tab.
    // The actual chat page (BookingChat) keeps its per-chat realtime subscription.
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) void load();
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [loading, user?.id, load]);

  const lastMsg = useMemo(() => FEATURES.chatInboxSummary
    ? Object.fromEntries(Object.entries(spaces?.booking ?? {}).map(([id, thread]) => [id, thread.latest]))
    : legacyLastMsg, [spaces, legacyLastMsg]);

  // A fresh summary can revoke access before the slower profile/list refresh.
  const chats = useMemo(() => FEATURES.chatInboxSummary
    ? loadedChats.filter(chat => spaces?.booking[chat.id])
    : loadedChats, [loadedChats, spaces]);

  const [supportAccess,setSupportAccess]=useState<boolean>();
  const [bookingView,chooseBookingView]=useState<'mine'|'reception'|'queue'|undefined>(()=>
    returnTo?.tab==='bookings' ? (returnTo.href.includes('?asReceptionist=')?'reception':'mine') : undefined);
  // Keep an explicitly selected reception view empty after revocation.
  // A personal booking must not replace a customer conversation.
  const hasReception=FEATURES.bookingSupport &&
    (bookingView==='reception' || chats.some(row=>row.player_id!==user?.id));
  const showQueue=FEATURES.bookingSupport && supportAccess && (!bookingView||bookingView==='queue');
  const showReception=hasReception && (bookingView==='reception' ||
    (!bookingView&&!supportAccess&&!chats.some(row=>row.player_id===user?.id)));
  const scopedBookings=useMemo(()=>FEATURES.bookingSupport
    ? chats.filter(row=>showReception ? row.player_id!==user?.id : row.player_id===user?.id)
    : chats,[chats,user?.id,showReception]);
  const filtered = useMemo(() => {
    const query = foldChatSearch(q.trim());
    if (!query) return scopedBookings;
    return scopedBookings.filter(c => [
      tournaments[c.tournament_id]?.name,
      clubs[c.club_id]?.name,
      profiles[c.player_id]?.display_name,
    ].some(name => typeof name === "string" && foldChatSearch(name).includes(query)));
  }, [scopedBookings, q, tournaments, clubs, profiles]);

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!user) return <Navigate to="/auth" replace state={{ chatPortal: "player" }} />;

  const personalMarks = !showReception && FEATURES.bookingSupport ? marks : undefined;
  const visibleBookings = personalMarks ? filtered.filter(c => marks.visible("booking", c.id)) : filtered;
  const active = visibleBookings.filter((c) => !c.archived_at);
  const archived = visibleBookings.filter((c) => !!c.archived_at);
  const open = active.filter((c) => c.status !== "closed");
  const closed = active.filter((c) => c.status === "closed");
  const inSupportQueue = tab === "bookings" && showQueue;
  const adminBookings = tab === "bookings" && (isClubAdmin || isAdmin)
    && (!FEATURES.bookingSupport || showReception);
  const title = inSupportQueue ? t("bookingSupport.title")
    : t(adminBookings ? "chatInbox.titleAdmin" : "chatInbox.titleUser");
  const canUnarchive = isClubAdmin || isAdmin;

  const unarchive = async (chatId: string) => {
    const chat = chats.find(row => row.id === chatId);
    const flight = unarchiveFlight.current;
    if (!canUnarchive || !chat?.archived_at || flight.busy || unarchiveBlocked) return;
    flight.busy = true; flight.generation += 1;
    setUnarchivePending(chatId); setUnarchiveBlocked(true); setUnarchiveError(null);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let confirmed = false;
    try {
      const result = await Promise.race([
        Promise.resolve(supabase.from("booking_chats").update({ archived_at: null })
          .eq("id", chatId).eq("archived_at", chat.archived_at)
          .select("id,archived_at").abortSignal(controller.signal).maybeSingle()),
        new Promise<never>((_, reject) => { timer = setTimeout(() => {
          controller.abort(); reject(new Error("unarchive_response_unknown"));
        }, 15000); }),
      ]);
      if (!flight.mounted) return;
      if (result.error || result.data?.id !== chatId || result.data.archived_at !== null) throw new Error("unarchive_not_confirmed");
      confirmed = true;
    } catch {
      if (flight.mounted) setUnarchiveError(t("chatInbox.unarchiveUnknown"));
    } finally {
      clearTimeout(timer); controller.abort(); flight.busy = false;
      if (flight.mounted) setUnarchivePending(null);
    }
    // Never retry the write. Only a read started after this attempt may unlock it.
    if (confirmed && flight.mounted) void load();
  };

  return (
    <div ref={list} onClickCapture={rememberThread} className="mx-auto min-w-0 max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ba8759]/40 bg-gradient-to-br from-[#840e20] to-[#370811] px-4 py-4">
        <div className="flex items-center gap-2">
          <Inbox className="h-6 w-6 text-[#f5d394]" />
          <h1 className="font-display text-2xl font-semibold text-[#fff2d9]">{title}</h1>
        </div>
        <div className="text-xs text-[#f5d394]">
          {inSupportQueue ? null : tab === 'work' ? t("clubTasks.title") : FEATURES.chatInboxSummary ? spaces && <>
            {hasWork && <span className="block">{t("inboxSpaces.scope")}</span>}
            {t("inboxSummary.totals", { count, conversations })}
          </>
            : tab === "bookings" && !busy && !error && t("chatInbox.bookingsCount", { n: q.trim() ? `${visibleBookings.length}/${scopedBookings.length}` : scopedBookings.length })}
        </div>
      </div>

      {FEATURES.chatModeration && (isAdmin || isClubAdmin) && <ModerationReader actor={user.id}/>}
      {unreadError && (
        <div role="status" className="rounded-lg border border-destructive/40 bg-card p-3 text-sm space-y-2">
          <p>{unreadError}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { void refreshUnread({ silent: true }); }}>
            {t("chatInbox.retry")}
          </Button>
        </div>
      )}

      {FEATURES.clubTasks && work.failed && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
        {t("clubTasks.failed")} <Button variant="outline" onClick={() => void work.refresh()}>{t("clubTasks.retry")}</Button>
      </div>}
      <Tabs value={tab} onValueChange={next=>{if(next==="bookings")setBookingsVisited(true);setTab(next)}} className="w-full">
        <TabsList className={"grid h-auto w-full [&>button]:relative [&>button]:h-full [&>button]:min-h-14 [&>button]:min-w-0 [&>button]:flex-col [&>button]:gap-1 [&>button]:[overflow-wrap:anywhere] [&>button]:whitespace-normal [&>button]:px-1 [&>button]:text-xs " + (showWorkTab ? "grid-cols-4" : "grid-cols-3")}>
          <TabsTrigger value="dm"><span className="flex min-h-5 items-center gap-1"><MessageCircle className="size-4" /><UnreadBadge threads={spaces?.dm} /></span>{t("inboxSpaces.personal")}</TabsTrigger>
          <TabsTrigger value="groups"><span className="flex min-h-5 items-center gap-1"><Users className="size-4" /><UnreadBadge threads={spaces?.group} /></span>{t("inboxSpaces.groups")}</TabsTrigger>
          <TabsTrigger value="bookings"><span className="flex min-h-5 items-center gap-1"><Inbox className="size-4" /><UnreadBadge threads={spaces?.booking} /></span>{t(FEATURES.bookingSupport ? "inboxSpaces.support" : "chatInbox.tabBookings")}</TabsTrigger>
          {showWorkTab && <TabsTrigger value="work"><BriefcaseBusiness className="h-5 w-4"/>{t("inboxSpaces.work")}</TabsTrigger>}
        </TabsList>
        {tab === "work" && !hasWork && <TabsContent value="work" className="mt-3">
          {!work.failed && <div className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
            <p role="status">{t("inboxSpaces.unavailable")}</p>
            <Button type="button" className="min-h-11" variant="outline" onClick={() => void work.refresh()}>
              {t("clubTasks.retry")}
            </Button>
          </div>}
        </TabsContent>}
        {hasWork && (tab === "work" || workVisited) && <TabsContent forceMount value="work" className="mt-3 data-[state=inactive]:hidden">
          <ClubTasks list={work.list} selected={work.selected} setClub={work.setClub} chat={FEATURES.workChat ? (club,clubName,people) => <WorkChat club={club} clubName={clubName} recipients={people} actor={user.id}/> : undefined}/>
        </TabsContent>}

        <TabsContent value="dm" className="mt-3">
          <DirectMessagesTab marks={marks} userId={user.id} threads={spaces?.dm} />
        </TabsContent>

        <TabsContent value="groups" className="mt-3">
          {!(FEATURES.chatInboxSummary && unreadError) && <GroupList marks={marks} threads={spaces?.group} />}
        </TabsContent>

        <TabsContent value="bookings" forceMount={FEATURES.bookingSupport && bookingsVisited ? true : undefined} className="mt-3 space-y-4 data-[state=inactive]:hidden">
          {FEATURES.bookingSupport && (supportAccess || hasReception) && <div className="flex flex-wrap gap-1 text-sm">
            {([...(supportAccess ? ['queue' as const] : []), 'mine' as const, ...(hasReception ? ['reception' as const] : [])]).map(view=>{
              const active=showQueue?'queue':showReception?'reception':'mine';
              return <button type="button" key={view} aria-pressed={active===view}
                onClick={()=>{setQ('');chooseBookingView(view)}}
                className="min-h-11 border-b-2 border-transparent px-2 aria-pressed:border-[#c78a44] aria-pressed:font-semibold">
                {t(view==='queue'?'bookingSupport.title':view==='mine'?'inboxSpaces.myBookings':'inboxSpaces.reception')}
              </button>;
            })}
          </div>}
          {FEATURES.bookingSupport && <BookingSupport tabActive={tab==="bookings"} actor={user.id} onAccess={setSupportAccess} visible={!!showQueue && tab==="bookings"}/>}
          {FEATURES.bookingSupport && supportAccess===undefined
            ? <p role="status">{t("bookingSupport.loading")}</p>
            : !showQueue && <div key={showReception?'reception':'mine'} className="space-y-4">
          <ReminderFilter marks={personalMarks} space="booking" items={filtered} />
          {unarchiveError && <div role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm space-y-2">
            <p>{unarchiveError}</p><Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>{void load();}}>{t("chatInbox.retry")}</Button>
          </div>}
          <InboxSearch value={q} onChange={setQ} />

          {error && scopedBookings.length > 0 && <div role="status" className="rounded-lg border border-destructive/40 bg-card p-3 space-y-2">
            <p className="text-sm">{error}</p><Button type="button" variant="outline" size="sm" onClick={()=>{void load();}}>{t("chatInbox.retry")}</Button>
          </div>}
          {busy && scopedBookings.length === 0 ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
          ) : error && scopedBookings.length === 0 ? (
            <Card className="p-6 text-center border-destructive/40">
              <p className="text-sm text-destructive">{error}</p>
              <button onClick={() => { void load(); }} className="mt-3 text-xs underline text-primary">{t("chatInbox.retry")}</button>
            </Card>
          ) : FEATURES.chatInboxSummary && !spaces ? null : scopedBookings.length === 0 ? (
            <Card className="p-10 text-center gradient-card">
              <MessageCircle className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">{t("chatInbox.noBookings")}</p>
            </Card>
          ) : (
            <Tabs defaultValue={returnTo?.archived && (returnTo.href.includes("?asReceptionist=")===!!showReception || !FEATURES.bookingSupport) ? "archived" : "active"} className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="active">{t("chatInbox.tabActive", { n: active.length })}</TabsTrigger>
                <TabsTrigger value="archived">
                  {t("chatInbox.tabArchived")} {archived.length > 0 && <span className="ml-1 text-muted-foreground">({archived.length})</span>}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="active" className="space-y-4 mt-3">
                {q.trim() && active.length === 0 ? (
                  <p role="status" className="py-4 text-center text-sm text-muted-foreground">{t("chatInbox.noBookingMatches")}</p>
                ) : (
                  <Section stamp={stamp} marks={personalMarks} t={t} title={t("chatInbox.sectionActive")} items={open} tournaments={tournaments} clubs={clubs} profiles={profiles} unread={perChat} userId={user.id} lastMsg={lastMsg} highlight />
                )}
                {closed.length > 0 && (
                  <Section stamp={stamp} marks={personalMarks} t={t} title={t("chatInbox.sectionClosed")} items={closed} tournaments={tournaments} clubs={clubs} profiles={profiles} unread={perChat} userId={user.id} lastMsg={lastMsg} />
                )}
              </TabsContent>
              <TabsContent value="archived" className="space-y-2 mt-3">
                {q.trim() && archived.length === 0 ? (
                  <p role="status" className="py-4 text-center text-sm text-muted-foreground">{t("chatInbox.noBookingMatches")}</p>
                ) : archived.length === 0 ? (
                  <Card className="p-8 text-center">
                    <p className="text-sm text-muted-foreground">{t("chatInbox.noArchived")}</p>
                    <p className="text-xs text-muted-foreground mt-1">{t("chatInbox.autoArchiveHint")}</p>
                  </Card>
                ) : (
                  <Section stamp={stamp} marks={personalMarks} t={t} title={t("chatInbox.sectionArchived")} items={archived} tournaments={tournaments} clubs={clubs} profiles={profiles} unread={perChat} userId={user.id} lastMsg={lastMsg} archived canUnarchive={canUnarchive} onUnarchive={unarchive} unarchiveBlocked={unarchiveBlocked} unarchivePending={unarchivePending} />
                )}
              </TabsContent>
            </Tabs>
          )}
          </div>}
        </TabsContent>
      </Tabs>
    </div>
  );
};

// ============= Direct Messages Tab =============

const DirectMessagesTab = ({ userId, threads, marks }: { userId: string; marks: ReturnType<typeof useInboxReminders>; threads?: ThreadIndex }) => {
  const { t } = useTranslation();
  const nav = useNavigate();
  const stamp = useInboxTime();
  const [searchQ, setSearchQ] = useState("");
  const [searchRetry, setSearchRetry] = useState(0);
  const [search, setSearch] = useState<{query:string;loading:boolean;error:boolean;results:{user_id:string;display_name:string;avatar_url?:string|null}[]}>({query:"",loading:false,error:false,results:[]});
  const currentSearch = search.query === searchQ.trim();
  const searchResults = currentSearch ? search.results : [];
  const searching = searchQ.trim().length >= 2 && (!currentSearch || search.loading);
  const searchError = currentSearch && search.error;
  const [loadedChats, setChats] = useState<any[]>([]);
  const chats = FEATURES.chatInboxSummary ? loadedChats.filter(chat => threads?.[chat.id]) : loadedChats;
  const [profiles, setProfiles] = useState<Record<string, any>>({});
  const [lastMsgs, setLastMsgs] = useState<Record<string, any>>({});
  const [readError, setReadError] = useState<string | null>(null);

  const {busy,refresh:loadChats} = useInboxReadLane(userId, async signal => {
      const { data: cs, error: chatError } = await supabase
        .from("direct_chats")
        .select("id,user_a,user_b,last_message_at,user_a_last_read_at,user_b_last_read_at")
        .or(`user_a.eq.${userId},user_b.eq.${userId}`)
        .order("last_message_at", { ascending: false }).abortSignal(signal);
      if (chatError || !Array.isArray(cs)) throw new Error("direct_chat_read_failed");
      const list = cs;
      if (list.length === 0) return {list,profiles:[],messages:[]};
      const otherIds = list.map((c: any) => c.user_a === userId ? c.user_b : c.user_a);
      const chatIds = list.map((c: any) => c.id);
      const [{ data: profs, error: profileError }, { data: msgs, error: messageError }] = await Promise.all([
        supabase.from("profiles").select("user_id,display_name,avatar_url").in("user_id", otherIds).abortSignal(signal),
        FEATURES.chatInboxSummary ? {data:[],error:null} : supabase.from("direct_messages").select("chat_id,content,kind,created_at,sender_id")
          .in("chat_id", chatIds).order("created_at", { ascending: false }).limit(500).abortSignal(signal),
      ]);
      if (profileError || messageError || !Array.isArray(profs) || !Array.isArray(msgs)) throw new Error("direct_chat_details_failed");
      return {list,profiles:profs,messages:msgs};
    }, value => {
      const latest: Record<string, any> = {};
      for (const m of value.messages) if (!latest[m.chat_id]) latest[m.chat_id] = m;
      setChats(value.list);
      setProfiles(Object.fromEntries(value.profiles.map(p => [p.user_id,p])));
      setLastMsgs(latest);
      setReadError(null);
    }, () => setReadError(t("chatInbox.loadFail")), { resumeOnReturn: true });

  useEffect(() => {
    const ch = supabase.channel("dm-inbox")
      .on("postgres_changes", { event: "*", schema: "public", table: "direct_chats" }, () => loadChats())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_messages" }, () => loadChats())
      .subscribe(status => { if (status === "SUBSCRIBED") void loadChats(); });
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line
  }, [userId]);

  // Debounced user search
  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 2) { setSearch({query:q,loading:false,error:false,results:[]}); return; }
    let active = true;
    const controller = new AbortController();
    setSearch({query:q,loading:true,error:false,results:[]});
    const debounce = setTimeout(async () => {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const interrupted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error("search_cancelled")), {once:true});
        deadline = setTimeout(() => controller.abort(), 15_000);
      });
      try {
        const result = await Promise.race([supabase.from("profiles")
          .select("user_id,display_name,avatar_url").ilike("display_name", `%${q}%`).neq("user_id", userId)
          .limit(20).abortSignal(controller.signal), interrupted]);
        if (!active || controller.signal.aborted) return;
        if (result.error || !Array.isArray(result.data)) throw new Error("profile_search_failed");
        setSearch({query:q,loading:false,error:false,results:result.data.filter(p => p.display_name)});
      } catch {
        if (active) setSearch({query:q,loading:false,error:true,results:[]});
      } finally {
        clearTimeout(deadline);
      }
    }, 300);
    return () => {active=false;clearTimeout(debounce);controller.abort();};
  }, [searchQ, userId, searchRetry]);

  return (
    <div className="space-y-3">
      <InboxSearch directory value={searchQ} onChange={setSearchQ} />

      {searchQ.trim().length >= 2 && (
        <Card className="p-2 max-h-72 overflow-y-auto">
          {searching ? (
            <div className="text-center py-3 text-xs text-muted-foreground">{t("chatInbox.searching")}</div>
          ) : searchError ? (
            <div role="status" className="p-3 space-y-2">
              <p className="text-sm text-destructive">{t("chatInbox.searchFail")}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setSearchRetry(n => n + 1)}>{t("chatInbox.retry")}</Button>
            </div>
          ) : searchResults.length === 0 ? (
            <div className="text-center py-3 text-xs text-muted-foreground">{t("chatInbox.noResultsFor", { q: searchQ })}</div>
          ) : (
            <div className="divide-y divide-border/50">
              {searchResults.map((p) => (
                <button
                  key={p.user_id}
                  onClick={() => nav(`/dm/${p.user_id}`)}
                  className="w-full flex items-center gap-3 p-2 hover:bg-muted/50 rounded-lg transition text-left"
                >
                  {p.avatar_url ? (
                    <img src={p.avatar_url} alt={p.display_name} className="w-9 h-9 rounded-full object-cover" />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center text-xs font-bold">
                      {p.display_name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 truncate">
                    <div className="font-medium text-sm truncate">{p.display_name}</div>
                  </div>
                  <Send className="w-4 h-4 text-primary" />
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      <ReminderFilter marks={marks} space="dm" items={chats} />
      {readError && <div role="status" className="rounded-lg border border-destructive/40 bg-card p-3 space-y-2">
        <p className="text-sm">{readError}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => { void loadChats(); }}>{t("chatInbox.retry")}</Button>
      </div>}
      {!FEATURES.chatInboxSummary && <div className="text-xs uppercase tracking-wider text-muted-foreground">{readError && chats.length === 0 ? t("chatInbox.tabDM") : t("chatInbox.inboxLabel", { n: chats.length })}</div>}
      {busy && chats.length === 0 ? (
        <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
      ) : chats.length === 0 ? (
        !readError && (!FEATURES.chatInboxSummary || threads) && <Card className="p-8 text-center">
          <MessageCircle className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
          <p className="text-sm text-muted-foreground">{t("chatInbox.noDM")}</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {chats.filter(c => marks.visible("dm", c.id)).map((c: any) => {
            const otherId = c.user_a === userId ? c.user_b : c.user_a;
            const p = profiles[otherId];
            const lm = FEATURES.chatInboxSummary ? threads?.[c.id]?.latest : lastMsgs[c.id];
            const unread = threads?.[c.id]?.unread ?? 0;
            const myLastRead = c.user_a === userId ? c.user_a_last_read_at : c.user_b_last_read_at;
            const isUnread = FEATURES.chatInboxSummary ? unread > 0 : lm && lm.sender_id !== userId && new Date(lm.created_at) > new Date(myLastRead);
            return (
              <ReminderRow key={c.id} marks={marks} space="dm" id={c.id} label={p?.display_name ?? t("chatInbox.noDMUser")}>
              <Link to={`/dm/${otherId}`} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-primary">
                <div className="flex min-h-20 items-center gap-3 rounded-xl px-2 py-3 hover:bg-muted/50">
                  {p?.avatar_url ? (
                    <img src={p.avatar_url} alt={p.display_name} className="h-12 w-12 shrink-0 rounded-full object-cover" />
                  ) : (
                    <div aria-hidden className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-semibold ${isUnread ? "bg-[#870f20] text-[#ffe3af]" : "bg-muted text-muted-foreground"}`}>
                      {p?.display_name?.trim().split(/\s+/).slice(-2).map((part:string) => Array.from(part)[0]).join("").toUpperCase() || <MessageCircle className="h-5 w-5" />}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <div className={`truncate ${isUnread ? "font-bold" : "font-medium"}`}>
                        {p?.display_name ?? t("chatInbox.noDMUser")}
                      </div>
                      <InboxDraft space="dm" id={c.id} peer={otherId} />
                      {stamp(lm?.created_at)}
                    </div>
                    <div className={`text-sm truncate mt-0.5 ${isUnread ? "text-foreground font-medium" : "text-muted-foreground"}`}>
                      {lm ? (lm.sender_id === userId ? t("chatInbox.youPrefix") : "") + (lm.kind === "image" ? t("chatInbox.photo") : lm.kind === "attachment" ? t("inboxSummary.attachment") : lm.content) : FEATURES.chatInboxSummary && !threads?.[c.id] ? "…" : t("chatInbox.noMessages")}
                    </div>
                  </div>
                  {isUnread && (FEATURES.chatInboxSummary ? <span className="shrink-0 rounded-full bg-[#a21126] px-2 py-0.5 text-xs font-bold text-white">{unread > 99 ? "99+" : unread}</span> : <span className="w-2.5 h-2.5 rounded-full bg-primary shrink-0" />)}
                </div>
              </Link>
              </ReminderRow>
            );
          })}
        </div>
      )}
    </div>
  );
};

const Section = ({ stamp, marks, t, title, items, tournaments, clubs, profiles, unread, userId, lastMsg, highlight, archived, canUnarchive, onUnarchive, unarchiveBlocked, unarchivePending }: any) => (
  <div className="space-y-2">
    {!archived && <div className="text-xs uppercase tracking-wider text-muted-foreground">{title} · {items.length}</div>}
    {items.length === 0 && !archived && <div className="text-sm text-muted-foreground py-2">{t("chatInbox.noConversations")}</div>}
    {items.map((c: any) => {
      const t2 = tournaments[c.tournament_id];
      const cl = clubs[c.club_id];
      const p = profiles[c.player_id];
      const isPlayer = c.player_id === userId;
      const to = isPlayer
        ? `/chat/${c.tournament_id}`
        : `/chat/${c.tournament_id}?asReceptionist=${c.id}`;
      const u = unread[c.id] ?? 0;
      const unreadHi = u > 0 && c.status !== "closed" && !archived;
      const lm = lastMsg[c.id];
      const preview = lm
        ? ((lm.kind === "image" || lm.kind === "attachment") ? t("chatInbox.photo") : lm.kind === "system" ? lm.content : lm.content)
        : FEATURES.chatInboxSummary && !(c.id in lastMsg) ? "…" : t("chatInbox.noMessages");
      const otherName = isPlayer ? (cl?.name ?? t("chatInbox.defaultClub")) : `${p?.display_name ?? t("chatInbox.defaultPlayer")}${p?.phone ? ` · ${p.phone}` : ""}`;
      const sub = t2?.name ?? t("chatInbox.defaultTournament");
      return (
        <ReminderRow key={c.id} marks={isPlayer ? marks : undefined} space="booking" id={c.id} label={otherName + " · " + sub}>
        <div className="relative">
          <Link to={to} data-archived-booking={archived ? "" : undefined} className="block">
            <Card className={`p-3 flex items-center gap-3 hover:border-primary/50 transition ${unreadHi ? "border-primary/60 bg-primary/5" : archived ? "opacity-70 border-dashed" : highlight ? "border-primary/20" : ""}`}>
              <div className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${unreadHi ? "gradient-neon shadow-neon" : "bg-muted"}`}>
                <MessageCircle className={`w-5 h-5 ${unreadHi ? "text-primary-foreground" : "text-muted-foreground"}`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <div className={`truncate ${unreadHi ? "font-bold" : "font-medium"}`}>{otherName}</div>
                  <InboxDraft space="booking" chat={c} />
                  {stamp(lm?.created_at)}
                </div>
                <div className="text-xs text-muted-foreground truncate">{sub}</div>
                <div className={`text-xs truncate mt-0.5 ${unreadHi ? "text-foreground font-medium" : "text-muted-foreground"}`}>{preview}</div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {c.payment_confirmed && <Badge variant="outline" className="border-success/40 text-success text-[10px]">{t("chatInbox.paid")}</Badge>}
                {unreadHi && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary text-primary-foreground font-semibold">{u > 99 ? "99+" : u}</span>
                )}
                {archived && <Badge variant="outline" className="text-[10px] text-muted-foreground">{t("chatInbox.archived")}</Badge>}
              </div>
            </Card>
          </Link>
          {archived && canUnarchive && (
            <Button
              size="sm"
              variant="ghost"
              className="absolute top-1 right-1 h-7 px-2 text-[10px]"
              disabled={unarchiveBlocked}
              aria-busy={unarchivePending === c.id}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onUnarchive(c.id); }}
            >
              <ArchiveRestore className="w-3 h-3 mr-1" /> {t(unarchivePending === c.id ? "chatInbox.unarchiving" : "chatInbox.unarchive")}
            </Button>
          )}
        </div>
        </ReminderRow>
      );
    })}
  </div>
);

export default ChatInbox;
