import { isThreadShortcut } from "@/lib/threadKeyboard";
import { watchChatReceipt, watchVisibleReceipts } from "@/lib/watchChatReceipt";
import { useDirectBlock } from "@/components/groups/DirectBlock";
import { MessageActions } from "@/components/groups/MessageActions";
import {compareTime, messageOrder, olderFilter} from "@/lib/chatOrder";
import { ThreadSound } from "@/components/groups/ThreadSound";
import type { TablesInsert } from "@/integrations/supabase/types";
import { useThreadReply, replyFields } from "@/components/groups/ThreadReply";
import { ThreadFind } from "@/components/groups/ThreadFind";
import { useThreadScreen, threadFrame, threadHeader, threadField, threadSend } from "@/hooks/useThreadScreen";
import { useCallback, useLayoutEffect, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Send, ArrowLeft, MessageCircle, ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import {directTextHash,readDirectTextIntent,retainDirectTextIntent,settleDirectTextIntent,matchDirectTextReceipt,type DirectTextIntent} from '@/lib/directTextIntent';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {waitForChatUpload, CHAT_ATTACHMENT_BUCKET,privateChatAttachmentReference} from '@/lib/chatAttachment';
import {PrivateChatAttachment} from '@/components/groups/PrivateChatAttachment';

const PAGE = 60;

interface Message {
  reply_to_id?: string | null;
  id: string;
  sender_id: string;
  content: string;
  kind: string;
  created_at: string;
}

async function readDirectPage(chat:string,signal:AbortSignal,before?:Message){
  let query=supabase.from("direct_messages").select("*").eq("chat_id",chat);
  if(before)query=query.or(olderFilter(before));
  const {data,error}=await query.order("created_at",{ascending:false}).order("id",{ascending:false})
    .abortSignal(signal).limit(PAGE+1);
  if(error||!Array.isArray(data)||data.some(m=>m.chat_id!==chat))throw error??new Error("invalid_dm_page");
  return data;
}

function mergePage(previous: Message[], rows: Message[]) {
  const seen = new Set(previous.map(row => row.id));
  const additions = rows.filter(row => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
  return additions.length ? [...previous, ...additions].sort(messageOrder) : previous;
}

const DirectChat = () => {
  const {user,session,loading}=useAuth();
  const {userId}=useParams<{userId:string}>();
  return <DirectChatScope key={JSON.stringify([user?.id??'anonymous',sessionReadEpoch(session),userId??'',loading])} />;
};

const DirectChatScope = () => {
  const { t, i18n } = useTranslation();
  // Language changes must not reopen the thread and discard older pages.
  const translate = useRef(t);
  useLayoutEffect(() => { translate.current = t; }, [t]);
  const { userId: otherId } = useParams<{ userId: string }>();
  const { user, session, loading: authLoading } = useAuth();
  const nav = useNavigate();
  const [chatId, setChatId] = useState<string | null>(null);
  const [other, setOther] = useState<{ display_name: string; avatar_url?: string | null } | null>(null);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [busy, setBusy] = useState(true);
  const { root, text, setText, draftReply } = useThreadScreen(session, user?.id, "dm", otherId, !busy);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const block = useDirectBlock(user?.id, chatId, sending || uploading);
  const [loadError,setLoadError]=useState<string|null>(null);
  const [readAttempt,setReadAttempt]=useState(0);
  const [pendingSend,setPendingSend]=useState<DirectTextIntent|null>(null);
  const [pendingState,setPendingState]=useState<'unknown'|'missing'>('unknown');
  const [sendError,setSendError]=useState<string|null>(null);
  const sendFlight=useRef(false);
  const uploadFlight=useRef(false);
  const draftRef=useRef(text);draftRef.current=text;
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const confirmedThrough=useRef<string>();
  const [boundary,setBoundary]=useState<string>();
  const jumpToBoundary=useRef(false);
  const [more,setMore]=useState(false);
  const [paging,setPaging]=useState(false);
  const [pageFailed,setPageFailed]=useState(false);
  const historyPaging = { more, busy: paging, failed: pageFailed, load: () => loadOlder() };
  const reply = useThreadReply(msgs, replyInput, scrollRef, uploading || sending || !!pendingSend, pendingSend?.replyTo, { ...draftReply, paging: historyPaging });
  const [unseen,setUnseen]=useState(false);
  const pageFlight=useRef<AbortController|null>(null);
  const anchor=useRef<{row:HTMLElement;offset:number;scrollTop:number}|null>(null);
  const lastDisplayed=useRef<string>();
  const checkpoint=useRef<string>();
  const retrySync=useRef<() => void>();
  const [disconnected,setDisconnected]=useState(false);
  const syncing = useRef(false);
  const [sync,setSync]=useState<"ready"|"loading"|"failed">("ready");
  const follow=useRef(true);
  // Only a page read can advance the cursor. A replay may predate the entire loaded window.
  const historyStart=useRef<Message>();
  const committed=useRef(msgs);
  const rememberReader=useCallback(()=>{
    const el=scrollRef.current;
    if(!el)return;
    const top=el.getBoundingClientRect().top;
    const row=Array.from(el.querySelectorAll<HTMLElement>("[data-find-id]")).find(item=>item.getBoundingClientRect().bottom>top);
    if(row)anchor.current={row,scrollTop:el.scrollTop,offset:row.getBoundingClientRect().top-top};
  },[]);
  const receive=useCallback((rows:Message[])=>{
    const start=historyStart.current;
    const batch=start?rows.filter(row=>messageOrder(row,start)>=0):rows;
    if(!batch.length)return;
    const last=committed.current.at(-1);
    if(!follow.current && last && batch.some(row=>messageOrder(row,last)<0 && !committed.current.some(m=>m.id===row.id))){
      rememberReader();
    }
    setMsgs(prev=>mergePage(prev,batch));
  },[rememberReader]);
  const current=useRef(true);
  useEffect(()=>{current.current=true;return()=>{current.current=false;pageFlight.current?.abort();};},[]);
  const userId=user?.id;
  useEffect(()=>{
    if(!chatId||!userId)return;
    try{setPendingSend(readDirectTextIntent(sessionStorage,userId,chatId));setPendingState('unknown');}
    catch{setSendError('dmRecovery.unreadable');}
  },[chatId,userId]);

  useEffect(() => {
    if (authLoading) return;
    if (!userId || !otherId || userId === otherId) { setBusy(false); return; }
    let active=true;
    const initialAbort=new AbortController();
    setBusy(true);setLoadError(null);
    void (async () => {
      try {
      await waitForManualPlayerResponse((async () => {
      const { data: prof,error:profileError } = await supabase
        .from("profiles")
        .select("display_name, avatar_url")
        .eq("user_id", otherId)
        .abortSignal(initialAbort.signal)
        .maybeSingle();
      if(!active)return;
      if(profileError)throw profileError;
      if (!prof) { toast.error(translate.current("directChat.userNotFound")); nav("/inbox"); return; }
      setOther(prof);

      const [a, b] = [userId, otherId].sort();
      const existingRead = await supabase
        .from("direct_chats")
        .select("id,user_a_last_read_at,user_b_last_read_at")
        .eq("user_a", a)
        .eq("user_b", b)
        .abortSignal(initialAbort.signal)
        .maybeSingle();
      if(!active)return;
      if(existingRead.error)throw existingRead.error;
      let existing=existingRead.data;
      if (!existing) {
        const { data: created, error } = await supabase
          .from("direct_chats")
          .insert({ user_a: a, user_b: b })
          .select("id,user_a_last_read_at,user_b_last_read_at")
          .abortSignal(initialAbort.signal)
          .single();
        if(!active)return;
        if(error?.code==='23505'){
          // Another tab won the unique pair insert. Resolve that exact pair;
          // do not turn a transport failure into another create attempt.
          const resolved=await supabase.from('direct_chats').select('id,user_a_last_read_at,user_b_last_read_at').eq('user_a',a).eq('user_b',b).abortSignal(initialAbort.signal).maybeSingle();
          if(!active)return;
          if(resolved.error)throw resolved.error;
          existing=resolved.data;
        }else {
          if(error)throw error;
          existing = created;
        }
      }
      if(!existing?.id)throw new Error('chat_missing');

      const stamp=userId===a?existing.user_a_last_read_at:existing.user_b_last_read_at;
      const unread=(m:Message)=>stamp===null||compareTime(m.created_at,stamp)>0;
      let entry:string|undefined;
      if(stamp!==undefined&&stamp!==null&&!Number.isFinite(Date.parse(stamp)))throw new Error("dm_cursor");
      let batch=await readDirectPage(existing.id,initialAbort.signal);
      if(!active)return;
      const newest=batch.slice(0,PAGE);
      checkpoint.current=newest[0]?.created_at;
      if(stamp!==undefined){
        if(batch.length>PAGE&&unread(batch[PAGE])){
          // An older incoming post may be hidden behind many outgoing ones.
          let first=supabase.from("direct_messages").select("id").eq("chat_id",existing.id).eq("sender_id",otherId);
          if(stamp!==null)first=first.gt("created_at",stamp);
          const {data,error}=await first.order("created_at",{ascending:true}).order("id",{ascending:true})
            .abortSignal(initialAbort.signal).limit(1);
          if(!active)return;
          if(error||!Array.isArray(data))throw error??new Error("dm_boundary");
          entry=data[0]?.id;
        }else{
          entry=[...newest].reverse().find(m=>m.sender_id===otherId&&unread(m))?.id;
        }
        while(entry&&batch.length>PAGE&&newest.length<PAGE*3&&!newest.some(m=>m.id===entry)){
          batch=await readDirectPage(existing.id,initialAbort.signal,newest.at(-1));
          if(!active)return;
          newest.push(...batch.slice(0,PAGE));
        }
      }
      jumpToBoundary.current=!!entry;
      setBoundary(entry);
      setChatId(existing.id);
      historyStart.current=batch.length>PAGE?newest.at(-1):undefined;
      setMore(batch.length>PAGE);
      setMsgs(newest.reverse());
      setBusy(false);

      })());

      }catch {
        if(active){
          setLoadError('dmRecovery.load');
          setBusy(false);
            active=false;
            initialAbort.abort();
        }
      }finally{
        if(active)setBusy(false);
      }
    })();
    return()=>{active=false;initialAbort.abort();};
  }, [userId, authLoading, otherId, nav, readAttempt]);

  useEffect(() => {
    if (!chatId || !userId || !otherId) return;
    let active = true;
    let flight: AbortController | null = null;
    let repeat = false;
    let interrupted = !navigator.onLine;
    let retryTimer: number | undefined;
    let retryDelay = 15_000;
    let autoRetry = true;
    const canRead = () => active && current.current && navigator.onLine && document.visibilityState === "visible";
    const cancelRetry = () => {
      window.clearTimeout(retryTimer);
      retryTimer = undefined;
    };
    const scheduleRead = (delay: number) => {
      if (!autoRetry || !canRead() || flight || retryTimer !== undefined) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        if (canRead()) void refresh();
      }, delay);
    };
    const accepts = (m: Message & {chat_id?: string}) => m?.chat_id === chatId &&
      (m.sender_id === userId || m.sender_id === otherId) && !!m.id && Number.isFinite(Date.parse(m.created_at));

    // Advance only after a complete read. A live insert can arrive ahead of missing rows.
    const refresh = async () => {
      if (!canRead()) return;
      if (flight) { repeat = true; return; }
      cancelRetry();
      autoRetry = true;
      let failed = false;
      const controller = new AbortController();
      flight = controller;
      syncing.current = true;
      setSync("loading");
      try {
        const since = checkpoint.current;
        const recovered: Message[] = [];
        let cursor: Message | undefined;
        for (;;) {
          let query = supabase.from("direct_messages").select("*").eq("chat_id", chatId);
          if (since) query = query.gte("created_at", since);
          if (cursor) query = query.or(olderFilter(cursor));
          const { data, error, status } = await waitForManualPlayerResponse(query
            .order("created_at", {ascending:false}).order("id", {ascending:false})
            .abortSignal(controller.signal).limit(PAGE + 1));
          if (!active || controller.signal.aborted) return;
          if (error) {
            autoRetry = error.code !== "42501" && !(status >= 400 && status < 500 && status !== 408 && status !== 429);
            throw error;
          }
          if (!Array.isArray(data) || !data.every(accepts)) {
            autoRetry = false;
            throw new Error("invalid_resume");
          }
          const page = data.slice(0, PAGE);
          if (cursor && page.length && messageOrder(page[0], cursor) >= 0) {
            autoRetry = false;
            throw new Error("stale_cursor");
          }
          recovered.push(...page);
          if (data.length <= PAGE) break;
          cursor = page[PAGE - 1];
        }
        if (recovered.length) {
          checkpoint.current = recovered[0].created_at;
          receive(recovered);
        }
        retryDelay = 15_000;
        setSync("ready");
      } catch {
        failed = true;
        controller.abort();
        if (active) setSync("failed");
      } finally {
        flight = null;
        if (active) syncing.current = false;
        const again = repeat;
        repeat = false;
        if (again && autoRetry) void refresh();
        else if (failed && autoRetry) {
          scheduleRead(retryDelay);
          retryDelay = Math.min(60_000, retryDelay * 2);
        } else if (interrupted) scheduleRead(30_000);
      }
    };
    const resume = () => {
      if (canRead()) void refresh();
      else cancelRetry();
    };
    const interrupt = () => {
      interrupted = true;
      setDisconnected(true);
      // Keep filling gaps over HTTP if only the realtime channel is down.
      // Read receipts stay paused until rejoin and reconciliation.
      if (canRead()) scheduleRead(30_000);
      else cancelRetry();
    };
    setDisconnected(interrupted);
    retrySync.current = refresh;
    const ch = supabase.channel(`dm:${chatId}`)
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "direct_messages", filter: `chat_id=eq.${chatId}` },
        payload => {
          const incoming = payload.new as Message;
          if (active && accepts(incoming)) receive([incoming]);
        })
      .subscribe(status => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          interrupted = !navigator.onLine;
          setDisconnected(interrupted);
          resume();
        }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") interrupt();
      });
    const online = () => {
      if (ch.state === "joined") {
        interrupted = false;
        setDisconnected(false);
      }
      resume();
    };
    window.addEventListener("offline", interrupt);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      cancelRetry();
      flight?.abort();
      syncing.current = false;
      retrySync.current = undefined;
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("offline", interrupt);
      window.removeEventListener("online", online);
      void supabase.removeChannel(ch);
    };
  }, [chatId, userId, otherId, receive]);

  const earlierUnread=!!(more&&boundary&&!msgs.some(m=>m.id===boundary));
  const loadOlder=async(seek=false)=>{
    const first=historyStart.current;
    if(!first||!chatId||pageFlight.current||!more)return;
    const controller=new AbortController();
    pageFlight.current=controller;
    setPaging(true);
    setPageFailed(false);
    try {
      const data=await waitForManualPlayerResponse(readDirectPage(chatId,controller.signal,first));
      if(controller.signal.aborted)return;
      const rows=data.slice(0,PAGE).reverse();
      jumpToBoundary.current=seek&&rows.length>0;
      rememberReader();
      historyStart.current=data.length>PAGE?rows[0]:undefined;
      setMore(data.length>PAGE);
      setMsgs(prev=>{
        const ids=new Set(prev.map(row=>row.id));
        return [...rows.filter(row=>!ids.has(row.id)),...prev];
      });
    }catch{
      if (!controller.signal.aborted) setPageFailed(true);
    }finally{
      pageFlight.current=null;
      if (!controller.signal.aborted) {
        setPaging(false);
        controller.abort(); // Release a timed-out request before another attempt.
      }
    }
  };
  const latest=msgs.at(-1);
  // A reply from another device can be visible while the incoming message is off screen.
  const [incomingImage,setIncomingImage]=useState<HTMLImageElement|null>(null);
  const incomingTime = useRef<HTMLDivElement>(null);
  let incoming: Message | undefined;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].sender_id === otherId) {
      incoming = msgs[i];
      break;
    }
  }
  const jumpToLatest=()=>{
    const el=scrollRef.current;
    if(el)el.scrollTop=el.scrollHeight;
    follow.current=true;
    setUnseen(false);
  };
  useLayoutEffect(()=>{
    committed.current=msgs;
    const el=scrollRef.current;
    if(!el)return;
    const before=anchor.current;
    anchor.current=null;
    const changed=latest?.id!==lastDisplayed.current;
    lastDisplayed.current=latest?.id;
    if(jumpToBoundary.current&&boundary){
      jumpToBoundary.current=false;
      const mark=el.querySelector<HTMLElement>("[data-unread-start]");
      if(mark||earlierUnread){
        el.scrollTop=mark?el.scrollTop+mark.getBoundingClientRect().top-el.getBoundingClientRect().top:0;
        follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<32;
        return;
      }
    }
    if(before && before.scrollTop===el.scrollTop && el.contains(before.row)){
      el.scrollTop+=before.row.getBoundingClientRect().top-el.getBoundingClientRect().top-before.offset;
    }
    if(follow.current&&!before)jumpToLatest();
    else if(changed)setUnseen(true);
  },[msgs,busy,userId,latest,boundary,earlierUnread]);

  useEffect(()=>{
    const el=scrollRef.current;
    const photo=incoming?.kind==="image";
    const end=photo ? incomingImage : incomingTime.current;
    if(earlierUnread||disconnected||sync!=="ready"||!el||!chatId||!incoming||!userId||!otherId||typeof IntersectionObserver==="undefined")return;
    const column=userId<otherId?"user_a_last_read_at":"user_b_last_read_at";
    const time=incoming.created_at;
    if (!Number.isFinite(Date.parse(time))) return;
    const save=(stamp:string,signal:AbortSignal)=>supabase.from("direct_chats").update(column==="user_a_last_read_at"
      ? {user_a_last_read_at:stamp} : {user_b_last_read_at:stamp})
      .eq("id",chatId).or(`${column}.is.null,${column}.lt.${stamp}`).abortSignal(signal);
    const ready=()=>current.current&&!syncing.current;
    if(boundary)return watchVisibleReceipts(el,
      stamp=>ready()&&(!confirmedThrough.current||compareTime(stamp,confirmedThrough.current)>0),
      save,stamp=>{confirmedThrough.current=stamp});
    if(!end||photo&&end.closest<HTMLElement>("[data-find-id]")?.dataset.findId!==incoming.id)return;
    return watchChatReceipt(el,end,photo,ready,signal=>save(time,signal));
  },[busy,chatId,incoming,incomingImage,otherId,userId,sync,disconnected,boundary,earlierUnread,msgs]);

  // Only the last received row for an identical server timestamp can move that cursor.
  const receipts=new Set<string>();
  if(boundary){
    let previous:string|undefined;
    for(let i=msgs.length-1;i>=0;i--){
      const m=msgs[i];
      if(m.sender_id===otherId){
        if(!previous||compareTime(previous,m.created_at)>0)receipts.add(m.id);
        previous=m.created_at;
      }
      if(m.id===boundary)break;
    }
  }

  const acceptMessage = async(intent:DirectTextIntent,value:unknown)=>{
    const receipt=await matchDirectTextReceipt(intent,value);
    if(!current.current)return false;
    if(!receipt)throw new Error('DM_RECEIPT_MISMATCH');
    settleDirectTextIntent(sessionStorage,intent);
    reply.clear();
    setPendingSend(null);setPendingState('unknown');setSendError(null);
    receive([receipt]);
    const draft=draftRef.current.trim();
    if(intent.kind!=='image'&&await directTextHash(draft)===intent.contentHash&&current.current)setText('');
    return true;
  };
  const readPendingMessage = async(intent:DirectTextIntent)=>{
    const {data,error}=await waitForManualPlayerResponse(Promise.resolve(supabase.from('direct_messages')
      .select('*').eq('id',intent.messageId)
      .eq('chat_id',intent.chatId).eq('sender_id',intent.actorId).maybeSingle()));
    if(!current.current)return;
    if(error)throw error;
    if(data===null){setPendingState('missing');return;}
    await acceptMessage(intent,data);
  };
  const checkPending = async()=>{
    if(sendFlight.current||!pendingSend)return;
    sendFlight.current=true;setSending(true);setSendError(null);
    try{await readPendingMessage(pendingSend);}
    catch{if(current.current){setPendingState('unknown');setSendError('dmRecovery.verify');}}
    finally{sendFlight.current=false;if(current.current)setSending(false);}
  };
  const retryPendingImage = async()=>{
    if(block.locked||sendFlight.current||uploadFlight.current||pendingState!=='missing'||pendingSend?.kind!=='image')return;
    const intent=pendingSend;
    sendFlight.current=true;setSending(true);setSendError(null);
    try{
      // A retained image reference is reused; never upload another object to
      // recover an uncertain message INSERT.
      const saved=readDirectTextIntent(sessionStorage,intent.actorId,intent.chatId);
      if(JSON.stringify(saved)!==JSON.stringify(intent))throw new Error('DM_PENDING_INTENT_CHANGED');
      if(await directTextHash(intent.attachment!)!==intent.contentHash)throw new Error('DM_PENDING_INTENT_CHANGED');
      if(!current.current)return;
      setPendingState('unknown');
      const {data,error}=await waitForManualPlayerResponse(Promise.resolve(supabase.from('direct_messages')
        .insert<TablesInsert<"direct_messages">>({id:intent.messageId,chat_id:intent.chatId,sender_id:intent.actorId,kind:'image',content:intent.attachment!,...replyFields(intent.replyTo)})
        .select('*').single()));
      if(!current.current)return;
      if(error){if(error.code==='23505'){await readPendingMessage(intent);return;}throw error;}
      await acceptMessage(intent,data);
    }catch{if(current.current){setPendingState('unknown');setSendError('dmRecovery.image');}}
    finally{sendFlight.current=false;if(current.current)setSending(false);}
  };
  // A denied new INSERT cannot have committed. An earlier timed-out attempt
  // with the same ID still needs its normal receipt lookup.
  const refusedNewSend = (error: {code:string; message:string} | null, intent: DirectTextIntent) => {
    if (error?.code !== "42501" || error.message !== "direct_unavailable") return false;
    settleDirectTextIntent(sessionStorage, intent);
    setPendingSend(null);
    toast.error(t("directBlock.unavailable"));
    return true;
  };
  const send = async () => {
    const content = text.trim();
    if (block.locked || !content || !chatId || !user||sendFlight.current||uploadFlight.current||uploading||sendError||pendingSend?.kind==='image') return;
    if (content.length > 2000) return toast.error(t("directChat.msgMax"));
    sendFlight.current=true;setSending(true);
    let dispatched=false;
    try {
      const saved=readDirectTextIntent(sessionStorage,user.id,chatId);
      if(saved&&pendingState!=='missing'){setPendingSend(saved);return;}
      const contentHash=await directTextHash(content);if(!current.current)return;
      if(saved&&saved.contentHash!==contentHash){setSendError('dmRecovery.mismatch');return;}
      const intent: DirectTextIntent=saved??{version:1,actorId:user.id,chatId,messageId:crypto.randomUUID(),contentHash,...(reply.id ? {replyTo:reply.id} : {})};
      retainDirectTextIntent(sessionStorage,intent);setPendingSend(intent);setPendingState('unknown');
      dispatched=true;
      const {data,error}=await waitForManualPlayerResponse(Promise.resolve(supabase.from('direct_messages')
        .insert<TablesInsert<"direct_messages">>({id:intent.messageId,chat_id:chatId,sender_id:user.id,kind:'text',content,...replyFields(intent.replyTo)})
        .select('*').single()));
      if(!current.current)return;
      if(!saved && refusedNewSend(error, intent)) return;
      if(error){if(error.code==='23505'){await readPendingMessage(intent);return;}throw error;}
      await acceptMessage(intent,data);
    }catch {
      if(current.current){setPendingState('unknown');setSendError(dispatched
        ?'dmRecovery.message'
        :'dmRecovery.prepare');}
    }finally{
      sendFlight.current=false;if(current.current)setSending(false);
    }
  };

  const onPickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (block.locked || !file || !chatId || !user || uploadFlight.current || sendFlight.current
      || pendingSend || sendError || busy || loadError || !current.current) return;
    if (!file.type.startsWith("image/")) return toast.error(t("directChat.imgOnly"));
    if (file.size > 8 * 1024 * 1024) return toast.error(t("directChat.max8"));
    uploadFlight.current=true;setUploading(true);
    let messageDispatched=false;
    try {
      const saved=readDirectTextIntent(sessionStorage,user.id,chatId);
      if(saved){setPendingSend(saved);setPendingState('unknown');return;}
      const suffix=file.name.split('.').pop()?.toLowerCase()??'';
      const ext=/^[a-z0-9]{1,12}$/.test(suffix)?suffix:'jpg';
      const path = `${user.id}/dm/${chatId}/${crypto.randomUUID()}.${ext}`;
      const uploaded = await waitForChatUpload(supabase.storage.from(CHAT_ATTACHMENT_BUCKET).upload(path, file, {
        cacheControl: "3600", upsert: false, contentType: file.type,
      }));
      if(!current.current)return;
      if (!uploaded) {
        toast.error(t("threadActions.uploadInterrupted"));
        return;
      }
      const { error: upErr } = uploaded;
      if (upErr) throw upErr;
      const content=privateChatAttachmentReference(path);
      const intent:DirectTextIntent={version:1,actorId:user.id,chatId,messageId:crypto.randomUUID(),contentHash:await directTextHash(content),kind:'image',attachment:content,...(reply.id ? {replyTo:reply.id} : {})};
      if(!current.current)return;
      retainDirectTextIntent(sessionStorage,intent);setPendingSend(intent);setPendingState('unknown');
      messageDispatched=true;
      const {data,error} = await waitForManualPlayerResponse(Promise.resolve(supabase
        .from("direct_messages")
        .insert<TablesInsert<"direct_messages">>({id:intent.messageId,chat_id:chatId,sender_id:user.id,kind:'image',content,...replyFields(intent.replyTo)})
        .select('*').single()));
      if(!current.current)return;
      if(refusedNewSend(error, intent)) return;
      if(error){if(error.code==='23505'){await readPendingMessage(intent);return;}throw error;}
      await acceptMessage(intent,data);
    } catch (err: unknown) {
      if(current.current){
        if(messageDispatched){setPendingState('unknown');setSendError('dmRecovery.image');}
        else toast.error(err instanceof Error?err.message:t("directChat.uploadFail"));
      }
    } finally {
      uploadFlight.current=false;
      if(current.current)setUploading(false);
    }
  };

  if (authLoading || busy) return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!user) return <Navigate to="/auth" replace />;
  if (!otherId || user.id === otherId) return <Navigate to="/inbox" replace />;
  if(loadError)return <div role="alert" className="mx-auto max-w-2xl space-y-3 p-4">
    <p>{t(loadError)}</p><Button onClick={()=>setReadAttempt(attempt=>attempt+1)}>{t('dmRecovery.reload')}</Button>
  </div>;

  const timeLocale = i18n.resolvedLanguage || i18n.language || "vi-VN";

  return (
    <div ref={root} className={threadFrame}>
      <div className={threadHeader + " relative"}>
        <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={t("groupChat.chat.back")} onClick={() => nav("/inbox")}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        {other?.avatar_url ? (
          <img src={other.avatar_url} alt={other.display_name} className="w-10 h-10 rounded-full object-cover" />
        ) : (
          <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
            <MessageCircle className="w-5 h-5 text-muted-foreground" />
          </div>
        )}
        <div className="min-w-0">
          <div className="font-semibold truncate">{other?.display_name ?? t("directChat.defaultUser")}</div>
          <div className="text-xs text-muted-foreground">{t(sync==="loading" ? "dmResume.loading" : "directChat.directLabel")}</div>
        </div>
        {chatId && user && <div className="ml-auto"><ThreadSound actor={user.id} space="dm" id={chatId} /></div>}
        <ThreadFind history={scrollRef} paging={historyPaging} messages={msgs}/>
      </div>

      {block.control}
      {(sync==="failed" || disconnected) && <div role="alert" className="flex items-center gap-2 border-b px-3 py-1 text-sm">
        <span className="min-w-0 flex-1">{t(disconnected ? "dmResume.disconnected" : "dmResume.failed")}</span>
        <Button variant="outline" className="h-auto min-h-11 whitespace-normal" disabled={sync==="loading"} onClick={()=>retrySync.current?.()}>{t(sync==="loading" ? "dmResume.loading" : "dmResume.retry")}</Button>
      </div>}
      <div data-thread-history ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-2 [overflow-anchor:none]"
        onScroll={event=>{
          const el=event.currentTarget;
          follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<32;
          if(follow.current)setUnseen(false);
        }}>
        {more&&<Button className="mx-auto flex h-auto min-h-11 whitespace-normal" variant="ghost" disabled={paging} onClick={()=>void loadOlder(earlierUnread)}>
          {paging&&<Loader2 className="size-4 animate-spin"/>}
          {t(pageFailed?"directChat.retryOlder":earlierUnread?"workChat.earlierUnread":"directChat.older")}
        </Button>}
        {msgs.length === 0 ? (
          <div className="text-center text-sm text-muted-foreground py-10">{t("directChat.noMessages")}</div>
        ) : msgs.map((m) => {
          const mine = m.sender_id === user.id;
          const isImage = m.kind === "image";
          return (
            <div data-find-id={m.id} data-chat-photo={isImage&&receipts.has(m.id)?m.created_at:undefined} key={m.id} className={`flex flex-wrap ${mine ? "justify-end" : "justify-start"}`}>
              {m.id===boundary&&!mine&&<div data-unread-start className="mb-3 flex basis-full items-center gap-3 py-2 text-center text-xs font-semibold text-foreground">
                <span aria-hidden className="h-px flex-1 bg-primary"/>
                {t("workChat.unreadStart")}
                <span aria-hidden className="h-px flex-1 bg-primary"/>
              </div>}
              <div className={`max-w-[82%] [overflow-wrap:anywhere] rounded-2xl ${isImage ? "p-1" : "px-3.5 py-2"} text-sm ${mine ? "bg-[#b81029] rounded-br-sm text-white" : "bg-muted dark:bg-[#302527] rounded-bl-sm"}`}>
                {reply.quote(m)}
                {isImage ? (
                  <PrivateChatAttachment imageRef={!boundary&&m===incoming ? setIncomingImage : undefined} reference={m.content} scope={{kind:'dm',id:chatId??''}} type="image" name={t('directChat.noMsgImg')}/>
                ) : (
                  <div data-find-text className="whitespace-pre-wrap break-words">{m.content}</div>
                )}
                <div data-chat-receipt={!isImage&&receipts.has(m.id)?m.created_at:undefined} ref={m === incoming ? incomingTime : undefined} className={`text-[10px] mt-1 ${isImage ? "px-2 pb-1" : ""} ${mine ? "text-white/80" : "text-muted-foreground"}`}>
                  {new Date(m.created_at).toLocaleTimeString(timeLocale, { hour: "2-digit", minute: "2-digit" })}
                </div>
              </div>
              <MessageActions actor={user.id} sender={m.sender_id} space="dm" thread={chatId} message={m.id} reply={reply.action(m, mine)} />
            </div>
          );
        })}
        <div className="h-px" aria-hidden="true"/>
      </div>
      {unseen&&<Button className="mx-auto rounded-full min-h-11 h-auto whitespace-normal" onClick={jumpToLatest}>{t("directChat.newMessages")}</Button>}

      {reply.composer}
      {(pendingSend||sendError)&&<div role="alert" className="min-h-0 max-h-[40%] overflow-y-auto overscroll-contain space-y-1 border-t border-border px-2 py-1 text-sm [overflow-wrap:anywhere]">
        <p>{t(sendError??(pendingState==='missing'?(pendingSend?.kind==='image'?'dmRecovery.missingImage':'dmRecovery.missing'):'dmRecovery.unverified'))}</p>
        {pendingSend&&<Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" disabled={sending} onClick={()=>void checkPending()}>{t('dmRecovery.check')}</Button>}
        {pendingSend?.kind==='image'&&pendingState==='missing'&&<Button className="h-auto min-h-11 max-w-full whitespace-normal" variant="outline" disabled={block.locked || sending} onClick={()=>void retryPendingImage()}>{t('dmRecovery.retry')}</Button>}
      </div>}
      <div className="flex shrink-0 items-end gap-2 p-2">
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickImage} />
        <Button
          variant="ghost" className="size-11 shrink-0 dark:text-[#edcb94]"
          size="icon"
          onClick={() => fileRef.current?.click()}
          disabled={block.locked || uploading || sending||!!pendingSend||!!sendError}
          title={t("directChat.sendImg")}
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
        </Button>
        <textarea ref={replyInput} rows={1} className={threadField}
          value={text}
          onChange={(e) => {setText(e.target.value);if(!pendingSend||pendingState==='missing')setSendError(null);}}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && isThreadShortcut(e.nativeEvent)) { e.preventDefault(); send(); } }}
          placeholder={t("directChat.typeMsg")}
          maxLength={2000}
          disabled={block.locked || sending || uploading||pendingSend?.kind==='image'||(!!pendingSend&&pendingState!=='missing')}
        />
        <Button aria-label={t("threadActions.send")} onClick={send} disabled={block.locked || !text.trim() || sending||!!sendError||pendingSend?.kind==='image'||(!!pendingSend&&pendingState!=='missing')} className={threadSend}>
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
};

export default DirectChat;
