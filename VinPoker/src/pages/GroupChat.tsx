import { flushSync } from "react-dom";
import { isThreadShortcut } from "@/lib/threadKeyboard";
import { watchChatReceipt, watchVisibleReceipts } from "@/lib/watchChatReceipt";
import { MessageActions } from "@/components/groups/MessageActions";
import { readGroupMembership, resumeGroup, verifyGroupMember } from "@/lib/groupResume";
import { compareTime, messageOrder, olderFilter } from "@/lib/chatOrder";
import { useGroupPin } from "@/components/groups/GroupPin";
import type { TablesInsert } from "@/integrations/supabase/types";
import { useThreadReply, replyFields } from "@/components/groups/ThreadReply";
import { ThreadFind } from "@/components/groups/ThreadFind";
import {pendingGroup, prepareGroup, retainGroup, forgetGroup, confirmGroup, type PendingGroup, type GroupPayload} from "@/lib/groupSend";
import { useThreadScreen, threadFrame, threadHeader, threadField, threadSend } from "@/hooks/useThreadScreen";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { WifiOff, Loader2, Send, ArrowLeft, Users, Trash2, Lock, Globe, MessageCircle, Paperclip, Link2, X } from "lucide-react";
import { toast } from "sonner";
import { GroupMembersDialog } from "@/components/groups/GroupMembersDialog";
import { InviteLinkDialog } from "@/components/groups/InviteLinkDialog";
import { PrivateChatAttachment } from "@/components/groups/PrivateChatAttachment";
import {waitForChatUpload, CHAT_ATTACHMENT_BUCKET,privateChatAttachmentReference} from '@/lib/chatAttachment';
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

interface Group {
  id: string;
  name: string;
  avatar_url: string | null;
  is_public: boolean;
  created_by: string;
  deleted_at: string | null;
}

interface Msg {
  reply_to_id?: string | null;
  id: string;
  group_id: string;
  sender_id: string;
  content: string | null;
  created_at: string;
  deleted_at?: string | null;
  attachment_url?: string | null;
  attachment_type?: string | null;
  attachment_name?: string | null;
  attachment_size?: number | null;
  _optimistic?: boolean;
}

// HTTP receipts and Realtime inserts can arrive in either order. Only
// confirmed rows have a server timestamp. Keep pending sends at the end.
function placeConfirmed(rows: Msg[], message: Msg) {
  const next = rows.filter(row => row.id !== message.id);
  let index = next.length;
  while (index && (next[index - 1]._optimistic || messageOrder(next[index - 1], message) > 0)) index--;
  next.splice(index, 0, message);
  return next;
}

const MAX_LEN = 2000;
const PAGE = 50;
const MAX_FILE_MB = 10;
const ALLOWED_TYPES = /^(image\/.*|application\/pdf|application\/zip|application\/x-zip-compressed|application\/msword|application\/vnd\.openxmlformats-officedocument\..*|application\/vnd\.ms-excel|text\/plain)$/;

// Keep only uploaded file metadata for a same-session return. File bytes,
// signed URLs, captions and names never enter the persisted retry journal.
type UploadedFile = Pick<GroupPayload, "attachment_url" | "attachment_name" | "attachment_type" | "attachment_size">;
type FileRetry = { messageId: string; contentHash: string; file: UploadedFile };
const uploads = new WeakMap<object, Map<string, FileRetry>>();

const GroupChat = () => {
  const {user,session,loading}=useAuth();
  const {groupId}=useParams<{groupId:string}>();
  return <GroupChatScope key={JSON.stringify([user?.id,sessionReadEpoch(session),groupId,loading])}/>;
};

const GroupChatScope = () => {
  const { t, i18n } = useTranslation();
  const { groupId } = useParams<{ groupId: string }>();
  const { user, session, loading: authLoading } = useAuth();
  const nav = useNavigate();
  const [group, setGroup] = useState<Group | null>(null);
  const [memberCount, setMemberCount] = useState(0);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [profiles, setProfiles] = useState<Record<string, { display_name: string; avatar_url?: string | null }>>({});
  const [busy, setBusy] = useState(true);
  const [sync, setSync] = useState<"ready"|"checking"|"failed"|"restoring">("ready");
  const [retrying,setRetrying] = useState(false);
  const [disconnected,setDisconnected] = useState(false);
  const interrupted = useRef(false);
  const connectionEpoch = useRef(0);
  const syncNow = useRef<() => void>();
  const syncing = useRef(false);
  const { root, text, setText, draftReply, discardDraft } = useThreadScreen(session, user?.id, "group", groupId, !busy && sync !== "failed" && sync !== "restoring");
  const [sending, setSending] = useState(false);
  const sendingRef=useRef(false);
  const deletingRef=useRef(false);
  const [entry,setEntry]=useState<Pick<Msg,"id"|"created_at">>();
  const seek=useRef(false);
  const [hasMore, setHasMore] = useState(true);
  const olderFlight=useRef(false);
  const [olderLoading,setOlderLoading]=useState(false);
  const [olderError,setOlderError]=useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [loadError,setLoadError]=useState(false);
  const [readAttempt,setReadAttempt]=useState(0);
  const current=useRef(true);
  useEffect(()=>{current.current=true;return()=>{current.current=false;};},[]);
  const [openMembers, setOpenMembers] = useState(false);
  const [openInvite, setOpenInvite] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, { name: string; ts: number }>>({});
  const uploadKey = JSON.stringify([sessionReadEpoch(session), user?.id, groupId]);
  const revoke = () => {
    if (session) uploads.get(session)?.delete(uploadKey);
    current.current = false;
    setForbidden(true);
    discardDraft();
    setMsgs([]);
    setGroup(null);
    setProfiles({});
    setPendingFile(null);
    setOpenMembers(false);
    setOpenInvite(false);
  };
  const pin = useGroupPin(user?.id,
    sync !== "failed" && sync !== "restoring" && !busy && !loadError && !forbidden && group?.id === groupId ? groupId : undefined,
    !!user && user.id === group?.created_by,
    revoke);
  const scrollRef = useRef<HTMLDivElement>(null);
  const committed = useRef(msgs);
  const historyStart = useRef<Msg>();
  const reading = useRef<{id: string; offset: number} | null>(null);
  const savePosition = (area: HTMLDivElement, keep?: ReadonlyMap<string, unknown>) => {
    const top = area.getBoundingClientRect().top;
    const nodes = area.querySelectorAll<HTMLElement>("[data-find-id]");
    let lo=0, hi=nodes.length;
    while (lo < hi) {
      const mid = (lo+hi) >>> 1;
      if (nodes[mid].getBoundingClientRect().bottom <= top) lo=mid+1;
      else hi=mid;
    }
    for (let i=lo; i<nodes.length; i++) {
      const id = nodes[i].dataset.findId;
      if (id && (!keep || keep.has(id))) {
        reading.current = {id,offset:nodes[i].getBoundingClientRect().top-top};
        return;
      }
    }
  };
  useLayoutEffect(() => {
    committed.current = msgs;
    historyStart.current = hasMore ? msgs[0] : undefined;
    const anchor = reading.current;
    const area = scrollRef.current;
    if (!area || !anchor || olderLoading) return;
    reading.current = null;
    const row = Array.from(area.querySelectorAll<HTMLElement>("[data-find-id]"))
      .find(node => node.dataset.findId === anchor.id);
    if (row) {
      // Ignore rows appended below the viewport during this same render.
      const offset = row.getBoundingClientRect().top - area.getBoundingClientRect().top;
      area.scrollTop += offset - anchor.offset;
    }
  }, [msgs, olderLoading, hasMore]);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastTypingSent = useRef(0);

  // Keep the entry position stable across read signals. If the entry was
  // withdrawn, use the next surviving incoming post, never an outgoing row.
  const earlierUnread=!!(entry&&hasMore&&msgs.length&&messageOrder(msgs[0],entry)>0);
  const boundary=entry&&!earlierUnread?msgs.find(m=>!m.deleted_at&&!m._optimistic&&m.sender_id!==user?.id&&messageOrder(m,entry)>=0)?.id:undefined;
  useLayoutEffect(()=>{
    const el=scrollRef.current;
    if(!seek.current||!el||olderLoading)return;
    seek.current=false;
    const mark=el.querySelector<HTMLElement>("[data-unread-start]");
    el.scrollTop=mark?el.scrollTop+mark.getBoundingClientRect().top-el.getBoundingClientRect().top:0;
  },[msgs,olderLoading]);
  // Anchor only after the first page replaces the skeleton. Incoming messages
  // and older pages use their own scroll rules, preserving the reading position.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (busy || forbidden || loadError || !el) return;
    const mark=el.querySelector<HTMLElement>("[data-unread-start]");
    const align=()=>{
      if(mark&&el.contains(mark))el.scrollTop+=mark.getBoundingClientRect().top-el.getBoundingClientRect().top;
      else el.scrollTop=entry?0:el.scrollHeight;
    };
    align();
    const initial = el.scrollTop;
    let cancelled = false;
    const settle = () => {
      if (!cancelled && el.scrollTop === initial) align();
    };
    // Web fonts can reflow a long list after the initial scroll.
    const frame = requestAnimationFrame(() => {
      settle();
      if (document.fonts) void document.fonts.ready.then(settle);
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [busy, forbidden, loadError, entry]);

  const scrollToBottom = (smooth = true) => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    });
  };

  const isNearBottom = () => {
    const el = scrollRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 8;
  };

  const preserveReadingOnInsert = (message: Msg) => {
    const area = scrollRef.current;
    const last = committed.current.at(-1);
    if (!area || !last || (!last._optimistic && messageOrder(message, last) >= 0)) return false;
    savePosition(area);
    const firstVisible = committed.current.find(row => row.id === reading.current?.id);
    return !!firstVisible && messageOrder(message, firstVisible) < 0;
  };

  const loadProfiles = async (ids: string[], accepts = () => current.current) => {
    const missing = ids.filter((id) => !profiles[id]);
    if (missing.length === 0) return;
    const { data } = await supabase.from("profiles").select("user_id, display_name, avatar_url").in("user_id", missing);
    if(!accepts())return;
    setProfiles((prev) => {
      const next = { ...prev };
      (data ?? []).forEach((p) => { next[p.user_id] = p; });
      return next;
    });
  };

  useEffect(() => {
    if (authLoading || !user || !groupId) return;
    let cancelled = false;
    const initial = new AbortController();
    (async () => {
      setBusy(true);setLoadError(false);setForbidden(false);
      try {
      await waitForManualPlayerResponse((async () => {
      const { data: g, error: gErr } = await supabase
        .from("chat_groups")
        .select("id, name, avatar_url, is_public, created_by, deleted_at")
        .eq("id", groupId)
        .maybeSingle();
      if (cancelled) return;
      if(gErr)throw gErr;
      if (!g) { revoke(); return; }
      if (g.deleted_at) { toast.error(t("groupChat.chat.deleted")); nav("/inbox"); return; }

      const membership = await readGroupMembership(groupId,user.id,initial.signal,true);
      if (cancelled) return;
      if (!membership) { revoke(); return; }
      const {count,stamp}=membership;
      if(stamp!==undefined&&!Number.isFinite(Date.parse(stamp)))throw new Error("group_cursor");
      setMemberCount(count);
      setGroup(g as Group);
      const readPage=async(before?:Msg)=>{
        let query=supabase.from("chat_group_messages").select("*").eq("group_id",groupId).is("deleted_at",null);
        if(before)query=query.or(olderFilter(before));
        const {data,error}=await query.order("created_at",{ascending:false}).order("id",{ascending:false})
          .abortSignal(initial.signal).limit(PAGE);
        if(error||!Array.isArray(data)||data.some(m=>m.group_id!==groupId||m.deleted_at||
          (before&&messageOrder(m,before)>=0)))throw error??new Error("group_messages_unavailable");
        return data as Msg[];
      };
      let page=await readPage();
      if(cancelled)return;
      const newest=[...page];
      let first:Pick<Msg,"id"|"created_at">|undefined;
      if(stamp!==undefined){
        if(page.length===PAGE&&compareTime(page[PAGE-1].created_at,stamp)>0){
          const {data,error}=await supabase.from("chat_group_messages").select("id,created_at")
            .eq("group_id",groupId).is("deleted_at",null).neq("sender_id",user.id).gt("created_at",stamp)
            .order("created_at",{ascending:true}).order("id",{ascending:true}).abortSignal(initial.signal).limit(1);
          if(cancelled)return;
          if(error||!Array.isArray(data))throw error??new Error("group_boundary");
          first=data[0];
        }else{
          first=[...page].reverse().find(m=>m.sender_id!==user.id&&compareTime(m.created_at,stamp)>0);
        }
        while(first&&page.length===PAGE&&newest.length<PAGE*3&&messageOrder(page[PAGE-1],first)>0){
          page=await readPage(page[PAGE-1]);
          if(cancelled)return;
          newest.push(...page);
        }
      }
      if(!page.length&&newest.length){
        const present=await verifyGroupMember(groupId,user.id,initial.signal);
        if(cancelled)return;
        if(!present){revoke();return}
      }
      const list=newest.reverse();
      setEntry(first&&{id:first.id,created_at:first.created_at});
      setMsgs(list);
      setHasMore(page.length===PAGE);
      await loadProfiles(Array.from(new Set(list.map((x) => x.sender_id))), () => !cancelled && current.current);
      if(cancelled)return;
      setBusy(false);
      })());
      }catch(error){
        if(!cancelled&&(error as {code?:string})?.code==="42501"){revoke();return}
        if(!cancelled){initial.abort();setLoadError(true);setMsgs([]);setGroup(null);setBusy(false);cancelled=true;}
      }finally{if(!cancelled)setBusy(false);}
    })();
    return () => { cancelled = true; initial.abort(); };
    // eslint-disable-next-line
  }, [user?.id, authLoading, groupId, nav, readAttempt]);

  const [newBelow, setNewBelow] = useState(false);
  // An outgoing reply from another device is not evidence that this device saw its context.
  const [incomingImage,setIncomingImage]=useState<HTMLImageElement|null>(null);
  const incomingTime = useRef<HTMLSpanElement>(null);
  const acknowledged = useRef<string>();
  let incoming: Msg | undefined;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const row = msgs[i];
    if (row.group_id === groupId && row.sender_id && row.sender_id !== user?.id && !row._optimistic && !row.deleted_at) {
      incoming = row;
      break;
    }
  }
  const readTime = incoming?.created_at;
  useEffect(() => {
    const photo=incoming?.attachment_type==="image" && incoming.attachment_url;
    const node=photo ? incomingImage : incomingTime.current;
    if (earlierUnread || disconnected || sync !== "ready" || !scrollRef.current || !user || !groupId || !readTime || busy || forbidden || loadError ||
        !Number.isFinite(Date.parse(readTime)) || typeof IntersectionObserver === "undefined") return;
    const ready=(stamp:string)=>current.current&&!interrupted.current&&!syncing.current&&
      (!acknowledged.current||compareTime(stamp,acknowledged.current)>0);
    const save=(stamp:string,signal:AbortSignal)=>supabase.from("chat_group_members").update({last_read_at:stamp})
      .eq("group_id",groupId).eq("user_id",user.id).lt("last_read_at",stamp).abortSignal(signal);
    if(boundary)return watchVisibleReceipts(scrollRef.current,ready,save,stamp=>{acknowledged.current=stamp});
    if(!node||photo&&node.closest<HTMLElement>("[data-find-id]")?.dataset.findId!==incoming?.id)return;
    return watchChatReceipt(scrollRef.current,node,!!photo,()=>ready(readTime),
      signal=>save(readTime,signal),()=>{acknowledged.current=readTime});
  }, [groupId, user?.id, readTime, busy, forbidden, loadError, sync, incoming, incomingImage, disconnected, earlierUnread, boundary, msgs]);

  const receipts=new Set<string>();
  if(boundary){
    let previous:string|undefined;
    for(let i=msgs.length-1;i>=0;i--){
      const m=msgs[i];
      if(!m.deleted_at&&!m._optimistic&&m.sender_id!==user?.id){
        if(!previous||compareTime(previous,m.created_at)>0)receipts.add(m.id);
        previous=m.created_at;
      }
      if(m.id===boundary)break;
    }
  }

  // Realtime: messages + members + group + typing broadcast
  useEffect(() => {
    if (!groupId || !user || busy || forbidden || loadError || !group) return;
    let active=true;
    let flight: AbortController | null = null;
    const removed = new Set<string>();
    let joined = false;
    const missed = new Set<string>();
    let needsHistory = false;
    let cached = false;
    let membership: AbortController | null = null;
    let timer: number | undefined;
    const canCheck = () => !cached && active && current.current && navigator.onLine && document.visibilityState === "visible";
    const cancelCheck = () => {
      window.clearTimeout(timer);
      timer = undefined;
      membership?.abort();
      membership = null;
    };
    const scheduleCheck = () => {
      if (!canCheck() || timer !== undefined || membership || flight) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        if (!canCheck()) return;
        if (interrupted.current || needsHistory) void refresh();
        else void checkMembership();
      }, 30_000);
    };

    // A lost membership DELETE must not leave an open room on screen indefinitely.
    // Check only the actor's row during healthy sessions, never the whole history.
    const checkMembership = async () => {
      const request = new AbortController();
      membership = request;
      try {
        const present=await verifyGroupMember(groupId,user.id,request.signal);
        if(request.signal.aborted||!active||!current.current)return;
        if(!present)revoke();
      } catch {
        if (request.signal.aborted || !active || !current.current) return;
        // A transport error is not proof of removal. Hide content and preserve the draft.
        connectionEpoch.current++;
        needsHistory = true;
        setOpenInvite(false);
        setOpenMembers(false);
        setSync("failed");
      } finally {
        if (membership === request) {
          membership = null;
          request.abort();
          scheduleCheck();
        }
      }
    };
    const refresh = async (replace = false, catchUp = false) => {
      if (cached || !active || !current.current || (flight && !replace)) return;
      cancelCheck();
      flight?.abort();
      const request = new AbortController();
      flight = request;
      missed.clear();
      syncing.current = true;
      setRetrying(true);
      setSync(previous => previous === "failed" || previous === "restoring" ? previous : "checking");
      const before = committed.current.filter(m => !m._optimistic);
      const known = new Set(before.map(m => m.id));
      try {
        const result = await resumeGroup(groupId, user.id, before[0]?.created_at, PAGE, request.signal);
        if (!active || !current.current || request.signal.aborted) return;
        if (!result) {
          revoke();
          return;
        }
        // A rejoined channel can deliver a row before the membership check returns.
        // Recover it from the authorized history instead of displaying it prematurely.
        if (interrupted.current && joined && Array.from(missed).some(id => !result.rows.has(id) && !removed.has(id))) {
          // Bound recovery if inserts keep arriving faster than the history request.
          if (catchUp) throw new Error("group_history_changed");
          void refresh(true, true);
          return;
        }
        if (joined) {
          interrupted.current = false;
          setDisconnected(false);
        }
        const {rows} = result;
        const area = scrollRef.current;
        const follow = area ? isNearBottom() : !reading.current;
        if (area && !follow) savePosition(area, rows);
        setGroup(result.group);
        setMemberCount(result.count);
        // Keep live inserts, pending sends and older pages committed after this read began.
        setMsgs(previous => {
          const next = new Map<string,Msg>(rows);
          for (const m of previous) if (!known.has(m.id) && !next.has(m.id)) next.set(m.id,m);
          for (const id of removed) next.delete(id);
          return Array.from(next.values()).sort((a, b) => Number(!!a._optimistic) - Number(!!b._optimistic) || messageOrder(a, b));
        });
        if (follow) scrollToBottom(false);
        else if (Array.from(rows.values()).some(m => !known.has(m.id) && m.sender_id !== user.id &&
          !removed.has(m.id) && (!before.length || messageOrder(m,before[before.length-1])>0))) setNewBelow(true);
        needsHistory = false;
        setSync("ready");
        void loadProfiles([...new Set(Array.from(rows.values(),m=>m.sender_id))],()=>active && current.current);
      } catch {
        if (active && current.current && !request.signal.aborted) {
          connectionEpoch.current++;
          needsHistory = true;
          request.abort();
          if (scrollRef.current && !isNearBottom()) savePosition(scrollRef.current);
          setOpenInvite(false);
          setOpenMembers(false);
          setSync("failed");
        }
      } finally {
        if (flight === request) {
          flight = null;
          syncing.current = false;
          if (active && current.current) setRetrying(false);
          scheduleCheck();
        }
      }
    };
    const resume = () => {
      if (canCheck()) void refresh();
      else cancelCheck();
    };
    syncNow.current = resume;
    const offline = () => {
      cancelCheck();
      joined = false;
      interrupted.current = true;
      connectionEpoch.current++;
      flight?.abort();
      setSync(previous => previous === "restoring" && !cached ? "failed" : previous === "checking" ? "ready" : previous);
      setDisconnected(true);
      setOpenInvite(false);
      setOpenMembers(false);
      setTypingUsers({});
      scheduleCheck();
    };
    const online = () => {
      if (ch.state === "joined") joined = true;
      void refresh(true);
    };
    // Back/forward cache can resume without an online or visibility transition.
    // Remove the room before the browser freezes it, including any open dialogs.
    const hide = (event: PageTransitionEvent) => {
      if (!event.persisted || !active) return;
      cached = true;
      if (scrollRef.current && !isNearBottom()) savePosition(scrollRef.current);
      cancelCheck();
      flight?.abort();
      flight = null;
      syncing.current = false;
      interrupted.current = true;
      connectionEpoch.current++;
      needsHistory = true;
      flushSync(() => {
        setSync("restoring");
        setOpenInvite(false);
        setOpenMembers(false);
        setTypingUsers({});
      });
    };
    const show = (event: PageTransitionEvent) => {
      if (!event.persisted || !cached || !active) return;
      cached = false;
      if (!navigator.onLine) {
        setRetrying(false);
        setSync("failed");
      } else resume();
    };
    window.addEventListener("pagehide",hide);
    window.addEventListener("pageshow",show);
    window.addEventListener("offline",offline);
    window.addEventListener("online",online);
    document.addEventListener("visibilitychange",resume);
    const ch = supabase.channel(`group:${groupId}`, { config: { broadcast: { self: false } } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_group_messages", filter: `group_id=eq.${groupId}` }, async (payload) => {
        if(!active)return;
        const m = payload.new as Msg;
        if (m.group_id !== groupId || !m.id || !Number.isFinite(Date.parse(m.created_at)) || m.deleted_at || removed.has(m.id)) return;
        if (interrupted.current) {
          if (joined && flight) missed.add(m.id);
          return;
        }
        // A replay from an unloaded page must not move the pagination cursor
        // past the intervening messages. That row belongs to loadOlder().
        if (historyStart.current && messageOrder(m, historyStart.current) < 0) return;
        if (committed.current.some(row => row.id === m.id && !row._optimistic)) return;
        const follow = isNearBottom() && !olderFlight.current;
        const previousTop = scrollRef.current?.scrollTop;
        const above = !follow && preserveReadingOnInsert(m);
        setMsgs(prev => placeConfirmed(prev, m));
        if (follow) {
          requestAnimationFrame(() => {
            const area = scrollRef.current;
            if (!active || !area) return;
            if (area.scrollTop === previousTop) area.scrollTop = area.scrollHeight;
            else if (!isNearBottom() && m.sender_id !== user.id) setNewBelow(true);
          });
        } else if (!above && m.sender_id !== user.id) setNewBelow(true);
        await loadProfiles([m.sender_id], () => active);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_group_messages", filter: `group_id=eq.${groupId}` }, (payload) => {
        if(!active)return;
        const m = payload.new as Msg;
        if (m.group_id === groupId && m.deleted_at) {
          removed.add(m.id);
          pin.invalidate();
          setMsgs((prev) => prev.filter((x) => x.id !== m.id));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_group_members", filter: `group_id=eq.${groupId}` }, event => {
        // An ordinary read receipt cannot change who belongs to this room.
        if (event?.eventType === "UPDATE" && event.old?.group_id === groupId &&
            event.new.group_id === groupId && event.old.user_id === event.new.user_id &&
            event.new.user_id) return;
        void refresh(true);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_groups", filter: `id=eq.${groupId}` }, (payload) => {
        if(!active)return;
        const g = payload.new as Group;
        if (g.deleted_at) {
          toast.error(t("groupChat.chat.deleted"));
          revoke();
        } else {
          setGroup((prev) => prev ? { ...prev, name: g.name, avatar_url: g.avatar_url, is_public: g.is_public } : prev);
        }
      })
      .on("broadcast", { event: "typing" }, (payload) => {
        if(!active || interrupted.current || syncing.current)return;
        const p = payload.payload as { user_id: string; name: string };
        if (!p?.user_id || p.user_id === user.id) return;
        setTypingUsers((prev) => ({ ...prev, [p.user_id]: { name: p.name, ts: Date.now() } }));
      })
      .subscribe(status => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          joined = true;
          void refresh(true);
        } else if (status === "CHANNEL_ERROR" || status === "CLOSED" || status === "TIMED_OUT") {
          offline();
        }
      });
    channelRef.current = ch;
    scheduleCheck();
    return () => {
      active=false;
      cancelCheck();
      flight?.abort();
      syncNow.current=undefined;
      syncing.current=false;
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow",show);
      window.removeEventListener("offline",offline);
      window.removeEventListener("online",online);
      document.removeEventListener("visibilitychange",resume);
      void supabase.removeChannel(ch);
      channelRef.current = null;
    };
    // eslint-disable-next-line
  }, [groupId, user?.id, nav, busy, forbidden, loadError, group?.id]);

  // Typing cleanup tick
  useEffect(() => {
    const id = setInterval(() => {
      setTypingUsers((prev) => {
        const now = Date.now();
        const next: typeof prev = {};
        let changed = false;
        for (const k in prev) {
          if (now - prev[k].ts < 4000) next[k] = prev[k];
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => clearInterval(id);
  }, []);

  const sendTyping = () => {
    if (interrupted.current || !channelRef.current || !user || syncing.current || !current.current) return;
    const now = Date.now();
    if (now - lastTypingSent.current < 3000) return;
    lastTypingSent.current = now;
    const myName = profiles[user.id]?.display_name ?? t("groupChat.chat.unknown");
    channelRef.current.send({ type: "broadcast", event: "typing", payload: { user_id: user.id, name: myName } });
  };

  const handleFilePick = (file: File | null) => {
    if (!file) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) { toast.error(t("groupChat.chat.fileTooLarge", { n: MAX_FILE_MB })); return; }
    if (!ALLOWED_TYPES.test(file.type)) { toast.error(t("groupChat.chat.fileBadType")); return; }
    setPendingFile(file);
    if (file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      setPendingPreview(url);
    } else {
      setPendingPreview(null);
    }
  };

  const clearPending = () => {
    if (pendingPreview) URL.revokeObjectURL(pendingPreview);
    setPendingFile(null);
    setPendingPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const [pending, setPending] = useState<PendingGroup | null>(null);
  const [missing, setMissing] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const lastUpload = useRef<FileRetry | null>(null);
  const retryFile = pending && lastUpload.current?.messageId === pending.messageId &&
    lastUpload.current.contentHash === pending.contentHash ? lastUpload.current.file : null;
  const previewFile = pendingFile ?? (retryFile && {
    name: retryFile.attachment_name, size: retryFile.attachment_size ?? 0,
  });
  const forgetUpload = (intent: PendingGroup) => {
    if (session && uploads.get(session)?.get(uploadKey)?.messageId === intent.messageId) {
      uploads.get(session)?.delete(uploadKey);
    }
    lastUpload.current = null;
  };
  const verifying = disconnected || sync !== "ready";
  const locked = verifying || blocked || !!pending && !missing;
  const historyPaging = { more: hasMore && !verifying && !busy && !loadError, busy: olderLoading, failed: olderError, load: () => loadOlder() };
  const reply = useThreadReply(msgs, inputRef, scrollRef, blocked || !!pending || sending, pending?.replyTo, { ...draftReply, paging: historyPaging });
  useEffect(() => {
    if (busy || !user || !groupId || !group || forbidden || loadError) return;
    try {
      const saved = pendingGroup(user.id, groupId);
      if (session) lastUpload.current = uploads.get(session)?.get(uploadKey) ?? null;
      setPending(saved);
    }
    catch { setBlocked(true); }
  }, [user?.id, groupId, group?.id, busy, forbidden, loadError, session, uploadKey]);

  const accept = async (intent: PendingGroup, row: Parameters<typeof confirmGroup>[1]) => {
    const result = await confirmGroup(intent, row);
    if (!current.current) return;
    forgetGroup(intent);
    reply.clear();
    if (!isNearBottom()) preserveReadingOnInsert(result);
    setMsgs(previous => placeConfirmed(previous, result));
    setPending(null);
    setMissing(false);
    forgetUpload(intent);
    if ((result.content ?? "") === text.trim()) setText("");
    clearPending();
  };

  const checkReceipt = async () => {
    if (interrupted.current || syncing.current || !pending || !user || !groupId || sendingRef.current || forbidden || !current.current) return;
    sendingRef.current = true;
    setSending(true);
    setMissing(false);
    try {
      const {data, error} = await waitForManualPlayerResponse(Promise.resolve(supabase.from("chat_group_messages")
        .select("*").eq("group_id", groupId).eq("sender_id", user.id).eq("id", pending.messageId).maybeSingle()));
      if (!current.current) return;
      if (error) throw error;
      if (data === null) setMissing(true);
      else await accept(pending, data);
    } catch { if (current.current) toast.error(t("threadActions.unconfirmed")); }
    finally { sendingRef.current = false; if (current.current) setSending(false); }
  };

  const send = async () => {
    if (!user || !groupId || busy || forbidden || loadError || !group || sendingRef.current || !current.current) return;
    if (interrupted.current || locked || syncing.current) return;
    const epoch = connectionEpoch.current;
    const trimmed = text.trim();
    if (!trimmed && !previewFile) return;
    if (trimmed.length > MAX_LEN) { toast.error(t("groupChat.chat.textTooLong", { n: MAX_LEN })); return; }

    let attachment_url: string | null = null;
    let attachment_type: string | null = null;
    let attachment_name: string | null = null;
    let attachment_size: number | null = null;

    sendingRef.current=true;
    setSending(true);
    let tempId:string|null=null;
    try {

    const saved = pendingGroup(user.id, groupId);
    if (pending && !saved) { setBlocked(true); return; }
    if (saved && (!missing || saved.messageId !== pending?.messageId)) {
      setPending(saved);
      setMissing(false);
      return;
    }
    if (saved && retryFile?.attachment_url) {
      ({attachment_url, attachment_type, attachment_name, attachment_size} = retryFile);
    } else if (pendingFile && !saved) {
      const isImg = pendingFile.type.startsWith("image/");
      const ext = pendingFile.name.split(".").pop() ?? "bin";
      const path = `${user.id}/groups/${groupId}/${crypto.randomUUID()}.${ext}`;
      const uploaded = await waitForChatUpload(supabase.storage.from(CHAT_ATTACHMENT_BUCKET).upload(path, pendingFile, {
        cacheControl: "3600",
        contentType: pendingFile.type,
        upsert: false,
      }));
      if(!current.current)return;
      if (!uploaded) {
        toast.error(t("threadActions.uploadInterrupted"));
        return;
      }
      const { error: upErr } = uploaded;
      if (upErr) {
        setSending(false);
        toast.error(t("groupChat.chat.uploadFail", { msg: upErr.message }));
        return;
      }
      attachment_url = privateChatAttachmentReference(path);
      attachment_type = isImg ? "image" : "file";
      attachment_name = pendingFile.name;
      attachment_size = pendingFile.size;
    }

    tempId = saved?.messageId ?? crypto.randomUUID();
    const payload: GroupPayload = {
      id: tempId, group_id: groupId, sender_id: user.id, content: trimmed || null,
      ...replyFields(saved ? saved.replyTo : reply.id),
      attachment_url, attachment_type, attachment_name, attachment_size,
    };
    const intent = await prepareGroup(payload);
    if (!current.current || epoch !== connectionEpoch.current || interrupted.current || syncing.current) return;
    if (saved && saved.contentHash !== intent.contentHash) {
      toast.error(t("threadActions.missing"));
      return;
    }
    retainGroup(intent);
    if (attachment_url) {
      const item = {messageId: intent.messageId, contentHash: intent.contentHash,
        file: {attachment_url, attachment_type, attachment_name, attachment_size}};
      lastUpload.current = item;
      if (session) {
        const cache = uploads.get(session) ?? new Map<string, FileRetry>();
        cache.delete(uploadKey);
        cache.set(uploadKey, item);
        if (cache.size > 30) cache.delete(cache.keys().next().value!);
        uploads.set(session, cache);
      }
    }
    setMissing(false);
    setMsgs(prev => prev.some(m => m.id === tempId) ? prev : [...prev, {
      ...payload, created_at: new Date().toISOString(), _optimistic: true,
    }]);
    scrollToBottom(false);
    const {data, error} = await waitForManualPlayerResponse(Promise.resolve(
      supabase.from("chat_group_messages").insert<TablesInsert<"chat_group_messages">>(payload).select("*").single()));
    if (!current.current) return;
    if (error) throw error;
    await accept(intent, data);
    } catch {
      if (current.current) {
        try { setPending(pendingGroup(user.id, groupId)); }
        catch { setBlocked(true); }
        if (tempId) setMsgs(prev => prev.filter(m => m.id !== tempId || !m._optimistic));
        toast.error(t("threadActions.unconfirmed"));
      }
    }finally{sendingRef.current=false;if(current.current)setSending(false);}
  };

  const loadOlder = async (continueUnread=false) => {
    if (interrupted.current || syncing.current || !user || !groupId || msgs.length === 0 || !hasMore || busy || forbidden || loadError || olderFlight.current || !current.current) return;
    olderFlight.current=true;setOlderLoading(true);setOlderError(false);
    const epoch = connectionEpoch.current;
    const oldest = msgs[0];
    const el = scrollRef.current;

    try {
    // Raw PostgREST filters must contain only validated server cursor values.
    // Preserve PostgreSQL microseconds; Date.toISOString would truncate them.
    const filter = olderFilter(oldest);
    const { data,error } = await waitForManualPlayerResponse(Promise.resolve(supabase
      .from("chat_group_messages")
      .select("*")
      .eq("group_id", groupId)
      .is("deleted_at", null)
      .or(filter)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(PAGE)));
    if(!current.current || epoch !== connectionEpoch.current)return;
    if(error?.code==="42501"){revoke();return}
    if(error||!Array.isArray(data)||data.some(m=>m.group_id!==groupId||m.deleted_at||typeof m.id!=='string'
      ||typeof m.created_at!=='string'||!Number.isFinite(Date.parse(m.created_at))))throw error??new Error('older_messages_unavailable');
    const older = (data as Msg[]).slice().reverse();
    if(!older.length){
      const present=await verifyGroupMember(groupId,user.id).catch(()=>null);
      if(!current.current||epoch!==connectionEpoch.current)return;
      if(present===false){revoke();return}
      if(present===null){setSync("failed");return}
      setHasMore(false);
      return;
    }
    seek.current=continueUnread;
    if (el&&!continueUnread) savePosition(el);
    setMsgs((prev) => [...older.filter(m=>!prev.some(existing=>existing.id===m.id)), ...prev]);
    void loadProfiles(Array.from(new Set(older.map((x) => x.sender_id))));
    if (older.length < PAGE) setHasMore(false);
    }catch{if(current.current && epoch === connectionEpoch.current)setOlderError(true);}
    finally{olderFlight.current=false;if(current.current)setOlderLoading(false);}
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 8) setNewBelow(false);
    if (!earlierUnread && el.scrollTop < 80 && hasMore && !busy && !olderError) void loadOlder();
  };

  const deleteGroup = async () => {
    if (interrupted.current || syncing.current || !group || !user || group.created_by!==user.id || deletingRef.current || !current.current) return;
    if (!confirm(t("groupChat.chat.deleteConfirm", { name: group.name }))) return;
    deletingRef.current=true;
    try {
      const rpc=supabase.rpc as unknown as (name:string,args:{p_group_id:string})=>Promise<{data:unknown;error:{message:string}|null}>;
      const {data,error}=await rpc.call(supabase,'soft_delete_chat_group_v1',{p_group_id:group.id});
      if(!current.current)return;
      const receipt=data&&typeof data==='object'?data as Record<string,unknown>:null;
      if(error||receipt?.ok!==true||receipt.groupId!==group.id
        ||!['deleted','already_deleted'].includes(String(receipt.outcome))
        ||typeof receipt.deletedAt!=='string'||!Number.isFinite(Date.parse(receipt.deletedAt))) {
        toast.error(t('groupPaging.deleteUnconfirmed'));return;
      }
      toast.success(t("groupChat.chat.deletedToast"));nav('/inbox');
    }catch{
      if(current.current)toast.error(t('groupPaging.deleteUnconfirmed'));
    }finally{deletingRef.current=false;}
  };

  const fmtTime = (iso: string) => {
    const d = new Date(iso);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) {
      return d.toLocaleTimeString(i18n.language, { hour: "2-digit", minute: "2-digit" });
    }
    return d.toLocaleString(i18n.language, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  };

  if (authLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>;
  if (!user) return <Navigate to="/auth" replace />;

  if (sync === "restoring" && !forbidden && !loadError) {
    return <div role="status" className="flex min-h-[65dvh] items-center justify-center gap-2 p-4">
      <Loader2 aria-hidden className="size-5 motion-safe:animate-spin" />{t("dmResume.loading")}
    </div>;
  }

  if (forbidden || loadError || sync === "failed") {
    const actionStyle = "h-auto min-h-11 w-full whitespace-normal py-2";
    return (
      <div className="mx-auto grid min-h-[65dvh] max-w-md place-items-center p-4">
        <Card role="alert" className="w-full min-w-0 space-y-4 p-6 text-center [overflow-wrap:anywhere]">
          {forbidden ? <Lock className="mx-auto size-8 text-primary" aria-hidden />
            : <WifiOff className="mx-auto size-8 text-primary" aria-hidden />}
          <h1 className="text-lg font-semibold">{t(forbidden ? "groupChat.chat.forbidden" : "groupPaging.verifyTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t(forbidden ? "groupChat.chat.forbiddenHint" : "groupPaging.verifyFailed")}</p>
          <div className="space-y-2">
            {!forbidden && <Button disabled={retrying} className={actionStyle} onClick={() => {
              if (loadError) setReadAttempt(value => value+1);
              else syncNow.current?.();
            }}>{t(retrying ? "dmResume.loading" : loadError ? "groupPaging.retryRoom" : "dmResume.retry")}</Button>}
            <Button asChild variant={forbidden ? "default" : "outline"} className={actionStyle}>
              <Link to="/inbox">{t("groupChat.chat.back")}</Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const typingList = Object.values(typingUsers);
  const typingLabel = typingList.length === 0
    ? null
    : typingList.length === 1
      ? t("groupChat.chat.typingOne", { name: typingList[0].name })
      : t("groupChat.chat.typingMany", { n: typingList.length });

  return (
    <div ref={root} className={threadFrame}>
      {/* Header */}
      <div className={threadHeader + " relative"}>
        <Button asChild variant="ghost" size="icon" className="size-11 shrink-0">
          <Link aria-label={t("groupChat.chat.back")} to="/inbox"><ArrowLeft className="w-4 h-4" /></Link>
        </Button>
        <Avatar className="hidden h-10 w-10 min-[380px]:flex">
          <AvatarImage src={group?.avatar_url ?? undefined} />
          <AvatarFallback className="bg-primary/20 text-primary"><Users className="w-4 h-4" /></AvatarFallback>
        </Avatar>
        <button className="flex-1 min-w-0 text-left" disabled={verifying} onClick={() => setOpenMembers(true)}>
          <div className="font-semibold text-sm flex items-center gap-1.5">
            <span className="min-w-0 max-h-20 overflow-y-auto [overflow-wrap:anywhere]">{group?.name ?? "..."}</span>
            {group && (group.is_public ? <Globe className="w-3 h-3 text-muted-foreground" /> : <Lock className="w-3 h-3 text-muted-foreground" />)}
          </div>
          <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{t("groupChat.chat.membersN", { n: memberCount })}</div>
        </button>
        <Button variant="ghost" size="icon" className="size-11 shrink-0" disabled={verifying} onClick={() => setOpenInvite(true)} title={t("groupChat.chat.inviteTitle")}>
          <Link2 className="w-4 h-4" />
        </Button>
        {group?.created_by === user.id && (
          <Button variant="ghost" size="icon" className="size-11 shrink-0 text-destructive hover:bg-destructive/10" disabled={verifying} onClick={deleteGroup} title={t("groupChat.chat.deleteTitle")}>
            <Trash2 className="w-4 h-4" />
          </Button>
        )}
        <ThreadFind history={scrollRef} paging={historyPaging} messages={msgs}/>
      </div>

      {disconnected && <div role="status" className="flex items-center justify-between gap-2 border-b px-3 py-1 text-sm">
        <span>{t("dmResume.disconnected")}</span>
        <Button variant="outline" disabled={sync==="checking"} className="min-h-11 h-auto whitespace-normal" onClick={()=>syncNow.current?.()}>
          {t(sync==="checking" ? "dmResume.loading" : "dmResume.retry")}
        </Button>
      </div>}
      {pin.banner}
      {/* Messages */}
      <div data-thread-history ref={scrollRef} onScroll={handleScroll} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2 [overflow-anchor:none]">
        {hasMore && !busy && !olderError && <div className="flex justify-center">
          <Button type="button" variant="ghost" disabled={verifying || olderLoading} aria-busy={olderLoading}
            className="min-h-11 h-auto whitespace-normal text-sm" onClick={()=>void loadOlder(earlierUnread)}>
            {olderLoading && <Loader2 aria-hidden className="mr-2 size-4 motion-safe:animate-spin" />}
            {t(olderLoading ? "groupPaging.loading" : earlierUnread ? "workChat.earlierUnread" : "directChat.older")}
          </Button>
        </div>}
        {olderError&&<div role="alert" className="text-sm space-y-1">
          <p>{t("groupPaging.error")}</p>
          <Button variant="outline" className="min-h-11 h-auto whitespace-normal" onClick={()=>void loadOlder(earlierUnread)} disabled={verifying || olderLoading}>{t("directChat.retryOlder")}</Button>
        </div>}
        {busy ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`flex gap-2 ${i % 2 ? "justify-end" : ""}`}>
                <Skeleton className="h-12 w-2/3" />
              </div>
            ))}
          </div>
        ) : msgs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <MessageCircle className="w-12 h-12 text-muted-foreground mb-2" />
            <p className="text-sm text-muted-foreground">{t("groupChat.chat.emptyTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("groupChat.chat.emptyHint")}</p>
          </div>
        ) : (
          msgs.map((m, i) => {
            const pinAction = pin.action(m);
            const isMe = m.sender_id === user.id;
            const prev = msgs[i - 1];
            const photo=m.attachment_type==="image"&&!!m.attachment_url;
            const showAvatar = m.id===boundary || !prev || prev.sender_id !== m.sender_id;
            const prof = profiles[m.sender_id];
            const hasText = !!(m.content && m.content.trim());
            return (
              <div data-find-id={m.id} key={m.id} data-chat-photo={photo&&receipts.has(m.id)?m.created_at:undefined}>
                {boundary===m.id&&<div data-unread-start className="mb-3 flex items-center gap-3 py-2 text-center text-xs font-semibold text-foreground">
                  <span aria-hidden className="h-px flex-1 bg-primary"/>{t("workChat.unreadStart")}
                  <span aria-hidden className="h-px flex-1 bg-primary"/>
                </div>}
                <div className={`flex gap-2 ${isMe ? "flex-row-reverse" : ""}`}>
                {!isMe && (showAvatar ? (
                  <Avatar className="h-7 w-7 shrink-0">
                    <AvatarImage src={prof?.avatar_url ?? undefined} />
                    <AvatarFallback className="bg-muted text-[10px]">{(prof?.display_name ?? "?").slice(0, 1).toUpperCase()}</AvatarFallback>
                  </Avatar>
                ) : <div className="w-7 shrink-0" />)}
                <div className={`max-w-[82%] [overflow-wrap:anywhere] ${isMe ? "items-end" : "items-start"} flex flex-col`}>
                  {showAvatar && !isMe && (
                    <span className="text-xs font-medium text-muted-foreground mb-1 px-1">{prof?.display_name ?? t("groupChat.chat.unknown")}</span>
                  )}
                  {reply.quote(m)}
                  {m.attachment_url && (
                    <div className={`${m._optimistic ? "opacity-60" : ""} mb-1`}>
                      <PrivateChatAttachment imageRef={!boundary&&m===incoming ? setIncomingImage : undefined} reference={m.attachment_url} scope={{kind:'groups',id:groupId??''}} type={m.attachment_type ?? null} name={m.attachment_name} size={m.attachment_size} />
                    </div>
                  )}
                  {hasText && (
                    <div data-find-text className={`px-3 py-2 rounded-2xl text-sm break-words whitespace-pre-wrap ${
                      isMe ? "bg-[#b81029] text-white rounded-br-sm" : "bg-muted dark:bg-[#302527] rounded-bl-sm"
                    } ${m._optimistic ? "opacity-60" : ""}`}>
                      {m.content}
                    </div>
                  )}
                  <span data-chat-receipt={!photo&&receipts.has(m.id)?m.created_at:undefined} ref={m === incoming ? incomingTime : undefined} className="text-[11px] text-muted-foreground mt-0.5 px-1">{fmtTime(m.created_at)}</span>
                </div>
                <MessageActions actor={user.id} sender={m.sender_id} space="group" thread={groupId} message={m.id}
                  deleted={!!m.deleted_at} pending={m._optimistic} reply={reply.action(m, false)} pin={pinAction} />
                </div>
              </div>
            );
          })
        )}
        <div className="h-px" aria-hidden="true" />
      </div>
      {newBelow && <Button className="mx-auto min-h-11 h-auto whitespace-normal rounded-full" onClick={() => scrollToBottom(false)}>
        {t("directChat.newMessages")}
      </Button>}

      {reply.composer}
      {/* Typing indicator */}
      {typingLabel && (
        <div className="px-4 py-1 text-[11px] text-muted-foreground italic flex items-center gap-1.5 bg-card/30">
          <span className="inline-flex gap-0.5">
            <span className="w-1 h-1 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
            <span className="w-1 h-1 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
            <span className="w-1 h-1 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
          </span>
          {typingLabel}
        </div>
      )}

      {/* Pending attachment preview */}
      {previewFile && !pending && (
        <div className="px-3 pt-2 bg-card/40">
          <div className="flex items-center gap-2 p-2 rounded-lg border border-border/40 bg-background">
            {pendingPreview ? (
              <img src={pendingPreview} alt="" className="w-12 h-12 object-cover rounded" />
            ) : (
              <div className="w-12 h-12 rounded bg-muted flex items-center justify-center"><Paperclip className="w-5 h-5 text-muted-foreground" /></div>
            )}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold truncate">{previewFile.name}</div>
              <div className="text-[10px] text-muted-foreground">{(previewFile.size / 1024).toFixed(1)} KB</div>
            </div>
            {!pending && <Button size="icon" aria-label={t("threadActions.removeFile")} variant="ghost" className="size-11 shrink-0" disabled={sending} onClick={clearPending}><X className="w-4 h-4" /></Button>}
          </div>
        </div>
      )}

      {(pending || blocked) && <div role="status" className="flex min-h-0 max-h-[40%] flex-wrap items-center gap-1 overflow-y-auto overscroll-contain px-3 py-1 text-sm">
        <p className="min-w-0 max-w-full [overflow-wrap:anywhere]">{t(blocked ? "threadActions.blocked" : missing ? (retryFile ? "threadActions.retryFile" : "threadActions.missing") : "threadActions.unconfirmed")}</p>
        {pending && !blocked && <Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" disabled={verifying || sending} onClick={checkReceipt}>{t("threadActions.check")}</Button>}
        {pending && previewFile && (
          <span className="flex min-w-0 max-w-full items-center gap-1 text-xs text-muted-foreground">
            <Paperclip className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate" title={previewFile.name ?? undefined}>{previewFile.name}</span>
          </span>
        )}
        {missing && pending && !blocked && <Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="ghost" disabled={sending} onClick={() => {
          if (sendingRef.current || !window.confirm(t("threadActions.confirm"))) return;
          try {
            forgetGroup(pending);
            setPending(null); setMissing(false); forgetUpload(pending); clearPending();
          } catch { setBlocked(true); }
        }}>{t("threadActions.cancel")}</Button>}
      </div>}
      {/* Input */}
      <div className="shrink-0 px-3 py-2 border-t border-border/40 bg-card/40 rounded-b-xl">
        <div className="flex gap-2 items-end">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept="image/*,application/pdf,application/zip,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/plain"
            onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
          />
          <Button variant="ghost" size="icon" className="size-11 shrink-0 dark:text-[#edcb94]" onClick={() => fileInputRef.current?.click()} title={t("groupChat.chat.attachTitle")} disabled={!!pending || blocked || sending || busy || !group}>
            <Paperclip className="w-4 h-4" />
          </Button>
          <textarea
            ref={inputRef}
            value={text}
            disabled={sending || busy || !group}
            onChange={(e) => { setText(e.target.value.slice(0, MAX_LEN)); if (e.target.value.trim()) sendTyping(); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && isThreadShortcut(e.nativeEvent)) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={t("groupChat.chat.placeholder")}
            rows={1}
            className={threadField}
          />
          <Button className={threadSend} onClick={send} disabled={locked || sending || busy || !group || (!text.trim() && !previewFile)} size="icon" aria-label={t("threadActions.send")}>
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
        <div className="text-[10px] text-muted-foreground text-right mt-1">{text.length}/{MAX_LEN}</div>
      </div>

      {group && (
        <>
          <GroupMembersDialog
            open={openMembers}
            onOpenChange={setOpenMembers}
            groupId={group.id}
            createdBy={group.created_by}
            onLeft={() => nav("/inbox")}
          />
          <InviteLinkDialog
            open={openInvite}
            onOpenChange={setOpenInvite}
            groupId={group.id}
            groupName={group.name}
          />
        </>
      )}
    </div>
  );
};

export default GroupChat;
