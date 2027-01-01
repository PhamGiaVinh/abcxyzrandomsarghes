import { flushSync } from "react-dom";
import { isThreadShortcut } from "@/lib/threadKeyboard";
import { bookingImageMatches } from "@/lib/bookingMedia";
import {bookingDraftKey,threadField,threadFrame,useThreadViewport,useThreadDraft} from '@/hooks/useThreadScreen';
import {bookingWindow,checkBookingPage,compareBookingRows} from '@/lib/bookingHistory';
import { isQuiet } from "@/lib/threadSound";
import { ThreadSound } from "@/components/groups/ThreadSound";
import { FEATURES } from "@/lib/featureFlags";
import {
  directTextHash, matchDirectTextReceipt, readDirectTextIntent,
  retainDirectTextIntent, settleDirectTextIntent, type DirectTextIntent,
} from "@/lib/directTextIntent";
import type { TablesInsert } from "@/integrations/supabase/types";
import { useThreadReply, replyFields } from "@/components/groups/ThreadReply";
import { ThreadFind } from "@/components/groups/ThreadFind";
import { personalBookingReads, useBookingSeen } from "@/hooks/useBookingSeen";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { waitForChatUpload, CHAT_ATTACHMENT_BUCKET, privateChatAttachmentReference } from "@/lib/chatAttachment";
import { PrivateChatAttachment } from "@/components/groups/PrivateChatAttachment";
import { ClubPlayerPortrait } from "@/components/players/ClubPlayerPortrait";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Send, X, ImagePlus, ArchiveRestore, ChevronDown } from "lucide-react";
import { playNotifySound } from "@/lib/notifySound";
import { compressImage } from "@/lib/compressImage";
import { sessionReadEpoch } from '@/lib/sessionReadEpoch';
import { bookingCashierUrl } from '@/lib/bookingCashierTarget';
import type {Tables} from '@/integrations/supabase/types';

type Registration = {id:string;player_id:string;tournament_id:string;club_id:string|null;reference_code:string;status:string;committed_at:string};
type Chat=Tables<'booking_chats'>;
const acceptsMessages = (chat: Chat | null) => chat?.status === "open" && !chat.archived_at;
type Message=Tables<'chat_messages'> & {reply_to_id?:string|null};
type Club=Pick<Tables<'clubs'>,'id'|'name'|'owner_id'|'address'|'bot_enabled'|'bot_qr_url'|'bot_welcome_message'>;
type Tour={id:string;club_id:string;name:string;club:Club|null};
type Profile={user_id:string;display_name:string|null;phone?:string|null};

const BookingChat = () => {
  const {user,session,loading,isAdmin}=useAuth();
  const {tournamentId}=useParams();
  const [params]=useSearchParams();
  if(loading)return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if(!user)return <Navigate to="/auth" replace/>;
  return <BookingReader key={JSON.stringify([user.id,sessionReadEpoch(session),isAdmin,tournamentId,params.getAll('asReceptionist')])}/>;
};

function BookingReader() {
  const {t}=useTranslation();
  const [denied,setDenied]=useState(false);
  if (denied) return <div role="alert" className="p-4 space-y-2">
    <p>{t('bookingSupport.unavailable')}</p>
    <Button onClick={()=>setDenied(false)}>{t('bookingDesk.reload')}</Button>
  </div>;
  return <ScopedBookingChat onDenied={()=>setDenied(true)}/>;
}

const ScopedBookingChat = ({onDenied}:{onDenied:()=>void}) => {
  const { t } = useTranslation();
  const { tournamentId } = useParams();
  const [params] = useSearchParams();
  const asReceptionistChatId = params.get("asReceptionist");
  const nav = useNavigate();
  const { user, session, loading: authLoading, isAdmin } = useAuth();
  const [chat, setChat] = useState<Chat|null>(null);
  const writable = acceptsMessages(chat);
  const [tournament, setTournament] = useState<Tour|null>(null);
  const [club, setClub] = useState<Club|null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [profiles, setProfiles] = useState<Record<string,Profile>>({});
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [setupError,setSetupError]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const [registrations,setRegistrations]=useState<Registration[]|null>(null);
  const [registrationError,setRegistrationError]=useState(false);
  const mounted=useRef(false);
  const writeBusy=useRef(false);
  const [chatActionError,setChatActionError]=useState<string|null>(null);
  const [chatActionPending,setChatActionPending]=useState(false);
  const messageFlight=useRef(false);
  const verifying=useRef(false);
  const [restoring,setRestoring]=useState(false);
  const [checkingChat,setCheckingChat]=useState(false);
  const chatVersion=useRef(0);
  const [messageError,setMessageError]=useState<string|null>(null);
  // Only restore when the send journal can reconcile an ambiguous prior submission.
  const draftKey = FEATURES.bookingSendRecovery && !authLoading && !loading && !setupError
    && session && user && chat && club && tournament && writable
    ? bookingDraftKey(session, user.id, isAdmin, !!asReceptionistChatId,
        club.id, tournament.id, chat.id, chat.player_id)
    : null;
  const {text, setText, draftReply, discardDraft} = useThreadDraft(session, draftKey);
  const draftRef=useRef(text);draftRef.current=text;
  const chatRef=useRef(chat);chatRef.current=chat;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const infoRef=useRef<HTMLDivElement>(null);
  const entriesRef = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  const compact = folded && !registrationError && !chatActionError && !chatActionPending;
  useLayoutEffect(() => {
    const info = infoRef.current;
    const entries = entriesRef.current;
    if (!info || !entries) return;
    info.scrollTop = compact ? 0 : info.scrollTop + entries.getBoundingClientRect().top - info.getBoundingClientRect().top - 8;
  }, [compact]);
  const frame=useThreadViewport(!authLoading&&!loading&&!setupError&&!!chat&&!!club&&!!tournament);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const recovery = FEATURES.bookingSendRecovery;
  const [pending, setPending] = useState<DirectTextIntent | null>(null);
  const showRecovery = pending && !sending && !uploading;
  const recoveryFailed = showRecovery && messageError === "bookingRetry.failed";
  const [missing, setMissing] = useState(false);
  const [journalError, setJournalError] = useState(false);
  const locked = journalError || (!!pending && (!missing || pending.kind === "image"));

  useLayoutEffect(() => {
    if (!recovery || !user || !chat) return;
    try {
      setPending(readDirectTextIntent(sessionStorage, user.id, chat.id, "booking"));
      setJournalError(false);
    } catch {
      setJournalError(true);
    }
    setMissing(false);
  }, [recovery, user?.id, chat?.id]);
  const pinned = useRef(true);
  const anchor = useRef<{row: HTMLElement; offset: number; scrollTop: number}>();
  const displayedTail = useRef<string>();
  const rememberReader = (paging=false) => {
    const area=scrollRef.current;
    if (!area || (!paging && pinned.current)) return;
    // Rows are in chronological order after the optional history button.
    const top=area.getBoundingClientRect().top;
    const rows=area.children;
    let lo=rows[0]?.hasAttribute("data-find-id") ? 0 : 1;
    let hi=rows.length;
    while (lo<hi) {
      const mid=(lo+hi)>>>1;
      if (rows[mid].getBoundingClientRect().bottom<=top) lo=mid+1;
      else hi=mid;
    }
    const row=rows[lo];
    if (row instanceof HTMLElement && row.hasAttribute("data-find-id")) {
      anchor.current={row,scrollTop:area.scrollTop,offset:row.getBoundingClientRect().top-top};
    }
  };
  const pagingRef = useRef(false);
  const [more, setMore] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [page, setPage] = useState<"idle" | "busy" | "failed">("idle");
  const historyPaging = { more, busy: page === "busy", failed: page === "failed", load: () => loadOlder() };
  const reply = useThreadReply(messages, replyInput, scrollRef,
    sending || uploading || !!pending || !writable, pending?.replyTo, { ...draftReply, paging: historyPaging });
  const imageReady=useBookingSeen(scrollRef, user?.id, chat?.club_id,
    !loading && !setupError && writable ? chat?.id : undefined, messages, ()=>{
      discardDraft();
      onDenied();
    }, checkingChat);
  const fileRef = useRef<HTMLInputElement>(null);

  const isReceptionist = !!club && !!user && (club.owner_id === user.id || isAdmin) && chat?.player_id !== user.id;

  const setup = async (signal:AbortSignal) => {
    if (!tournamentId || !user || params.getAll('asReceptionist').length>1) throw new Error('invalid_chat_route');
    setLoading(true);
    const { data: tour,error:tourError } = await supabase.from("tournaments")
      .select("*, club:clubs(id,name,owner_id,address,bot_enabled,bot_qr_url,bot_welcome_message)").eq("id", tournamentId).abortSignal(signal).maybeSingle();
    if(signal.aborted)return;
    if (tourError||!tour||tour.id!==tournamentId||!tour.club||tour.club.id!==tour.club_id) throw new Error('invalid_chat_tournament');
    setTournament(tour);
    setClub(tour.club);

    let existing:Chat|null = null;

    if (asReceptionistChatId) {
      // Receptionist opening a specific player's chat
      if(tour.club.owner_id!==user.id&&!isAdmin)throw new Error('chat_actor_not_allowed');
      const { data,error } = await supabase.from("booking_chats").select("*")
        .eq("id", asReceptionistChatId).eq('tournament_id',tournamentId).eq('club_id',tour.club.id).abortSignal(signal).maybeSingle();
      if(signal.aborted)return;
      if(error)throw error;
      existing = data;
    } else {
      const { data,error:readError } = await supabase.from("booking_chats").select("*")
        .eq("tournament_id", tournamentId).eq("player_id", user.id).eq('club_id',tour.club.id).abortSignal(signal).maybeSingle();
      if(signal.aborted)return;
      if(readError)throw readError;
      existing = data;

      if (!existing && tour.club?.owner_id !== user.id && !isAdmin) {
        const { data, error } = await supabase.rpc('ensure_booking_chat_v1',{p_tournament_id:tournamentId}).abortSignal(signal);
        if(signal.aborted)return;
        const result=data as {ok?:boolean;chat?:Chat}|null;
        if(error||result?.ok!==true||!result.chat)throw new Error('chat_create_unverified');
        existing=result.chat;
      }
    }

    if(signal.aborted)return;
    if (!existing||existing.tournament_id!==tournamentId||existing.club_id!==tour.club.id
      ||(asReceptionistChatId?existing.id!==asReceptionistChatId:existing.player_id!==user.id))throw new Error('chat_scope_mismatch');
    setChat(existing);
    writeBusy.current=false;setChatActionPending(false);setChatActionError(null);
    await loadMessages(existing.id,signal);
    if(signal.aborted)return;
    // Legacy clients only. Personal receipts wait for a visible bubble.
    await markRead(existing);
    if(signal.aborted)return;
    // Load player profile for receptionist view
    if (existing.player_id) {
      const { data: prof } = await supabase.from("profiles").select("user_id, display_name, phone").eq("user_id", existing.player_id).maybeSingle();
      if (!signal.aborted&&prof) setProfiles(prev => ({ ...prev, [prof.user_id]: prof }));
    }
  };

  const lastPage=useRef<Message>();
  // Keep the history cursor independent of live inserts and delivery receipts.
  const historyStart=useRef<Message>();
  const readMessages = async (chatId: string, signal: AbortSignal, before?: Message) => {
    const source = supabase.from("chat_messages").select("*").eq("chat_id",chatId);
    if (before) {
      const { created_at: time, id } = before;
      source.or(`created_at.lt.${time},and(created_at.eq.${time},id.lt.${id})`);
    }
    const {data: msgs,error} = personalBookingReads
      ? await source.order("created_at",{ascending:false}).order("id",{ascending:false}).limit(61).abortSignal(signal)
      : await source.order("created_at",{ascending:true});
    if(signal.aborted||error||!Array.isArray(msgs)||msgs.some(m=>m.chat_id!==chatId))throw new Error('chat_messages_unavailable');
    return msgs;
  };
  const loadMessages = async (chatId:string,signal:AbortSignal,before?:Message)=>{
    const msgs=await readMessages(chatId,signal,before);
    if(!mounted.current||signal.aborted)return;
    if (personalBookingReads) {
      const older = checkBookingPage(msgs.slice(0,60).reverse(),before);
      if(!before)lastPage.current=older.at(-1);
      if (before) rememberReader(true);
      historyStart.current=msgs.length>60?older[0]:undefined;
      setMore(msgs.length>60);
      setMessages(current=>{
        const ids=new Set(older.map(m=>m.id));
        return [...older,...current.filter(m=>m.chat_id===chatId && !ids.has(m.id))].sort(compareBookingRows);
      });
    } else setMessages(msgs);
    const ids = Array.from(new Set(msgs.map(m => m.sender_id).filter(Boolean)));
    if (ids.length) {
      const { data: profs } = await supabase.from("profiles").select("user_id, display_name").in("user_id", ids as string[]);
      if(mounted.current)setProfiles(prev => ({ ...prev, ...Object.fromEntries((profs ?? []).map(p => [p.user_id, p])) }));
    }
  };

  useEffect(() => {
    const controller=new AbortController();
    const deadline=window.setTimeout(()=>{controller.abort();setSetupError('bookingDesk.setup');setLoading(false);},15000);
    setSetupError(null);
    void setup(controller.signal).then(()=>{
      if(!controller.signal.aborted)setLoading(false);
    }).catch(()=>{
      if(!controller.signal.aborted){setSetupError('bookingDesk.setup');setLoading(false);}
    }).finally(()=>window.clearTimeout(deadline));
    return()=>{controller.abort();window.clearTimeout(deadline);};
    // Keyed outer component owns actor/session/route lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision]);

  useEffect(()=>{
    if(!chat||!tournament||!club||setupError)return;
    let active=true;const controller=new AbortController();
    const deadline=window.setTimeout(()=>{controller.abort();if(active){setRegistrations(null);setRegistrationError(true);}},10000);
    setRegistrationError(false);setRegistrations(null);
    void Promise.resolve(supabase.from('tournament_registrations')
      .select('id,player_id,tournament_id,club_id,reference_code,status,committed_at')
      .eq('player_id',chat.player_id).eq('tournament_id',tournament.id).eq('club_id',club.id)
      .order('committed_at',{ascending:false}).abortSignal(controller.signal)).then(({data,error})=>{
      if(!active||controller.signal.aborted)return;
      if(error||!Array.isArray(data)||data.some(row=>row.player_id!==chat.player_id||row.tournament_id!==tournament.id||row.club_id!==club.id
        ||typeof row.reference_code!=='string'||!row.reference_code||!row.id||!row.status)
        ||new Set(data.map(row=>row.id)).size!==data.length)throw new Error('invalid_chat_registrations');
      // Validate routing IDs without treating a chat marker or screenshot as money.
      data.forEach(row=>bookingCashierUrl(club.id,tournament.id,row.id));
      setRegistrations(data);
    }).catch(()=>{if(active&&!controller.signal.aborted){setRegistrations(null);setRegistrationError(true);}})
      .finally(()=>window.clearTimeout(deadline));
    return()=>{active=false;controller.abort();window.clearTimeout(deadline);};
  // Only identity, not read markers or unrelated messages, invalidates this read.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[chat?.id,tournament?.id,club?.id,revision,setupError]);

  const markRead = async (c:Chat) => {
    if (personalBookingReads || !acceptsMessages(c) || !user||!mounted.current) return;
    const isPlayer = c.player_id === user.id;
    const payload = isPlayer
      ? { player_last_read_at: new Date().toISOString() }
      : { club_last_read_at: new Date().toISOString() };
    await supabase.from("booking_chats").update(payload).eq("id", c.id);
    if(mounted.current)setChat(prev => prev ? { ...prev, ...payload } : prev);
  };

  useEffect(() => {
    if (!chat?.id||setupError||(personalBookingReads&&loading)) return;
    const chatId=chat.id;
    let alive=true,pending:AbortController|undefined;
    let cached=false;
    let interrupted=false;
    let timer:number|undefined;
    const schedule=()=>{
      if(cached || !alive || !interrupted || !personalBookingReads || pending || document.hidden || !navigator.onLine || timer!==undefined)return;
      timer=window.setTimeout(()=>{timer=undefined;void recover();},30_000);
    };
    const recover=async()=>{
      if(cached||!personalBookingReads||!alive||document.hidden||!navigator.onLine)return;
      window.clearTimeout(timer);
      timer=undefined;
      pending?.abort();
      const controller=new AbortController();
      pending=controller;
      const version=chatVersion.current;
      verifying.current=true;
      setCheckingChat(true);
      const fail=()=>{
        if(!alive||pending!==controller)return;
        pending=undefined;
        controller.abort();
        // Retire the entire reader so a late Storage callback cannot publish.
        mounted.current=false;
        onDenied();
      };
      const deadline=window.setTimeout(fail,15000);
      const current=()=>alive&&pending===controller&&!controller.signal.aborted;
      try{
        // An empty message page alone cannot prove the actor still owns this booking.
        const {data:state,error}=await supabase.from("booking_chats")
          .select("id,club_id,tournament_id,player_id,status,archived_at")
          .eq("id",chatId).eq("club_id",chat.club_id).eq("tournament_id",chat.tournament_id)
          .eq("player_id",chat.player_id).abortSignal(controller.signal).maybeSingle();
        if(!current())return;
        if(error || !state || state.id!==chatId || state.club_id!==chat.club_id ||
          state.tournament_id!==chat.tournament_id || state.player_id!==chat.player_id ||
          (state.status!=="open" && state.status!=="closed")) {
          if(!error || error.code==="42501")discardDraft();
          fail();
          return;
        }
        // A live update or a local close committed after this read began wins.
        if(version===chatVersion.current) {
          setChat(prev=>prev?.id===chatId?{...prev,status:state.status,archived_at:state.archived_at}:prev);
        }
        const previous=lastPage.current;
        const batch=await bookingWindow<Message>(previous,async before=>{
          const msgs=await readMessages(chatId,controller.signal,before);
          return {rows:msgs.slice(0,60).reverse(),more:msgs.length>60};
        },current);
        if(!batch||!current())return;
        const {rows}=batch;
        if(previous&&!rows.some(row=>row.id===previous.id))throw new Error('booking_missing_history');
        if(!previous){
          historyStart.current=batch.more?rows[0]:undefined;
          setMore(batch.more);
        }
        setRestoring(false);
        lastPage.current=rows.at(-1);
        rememberReader();
        const start=historyStart.current;
        setMessages(existing=>{
          const ids=new Set(existing.map(m=>m.id));
          const incoming=rows.filter(m=>!ids.has(m.id)&&(!start||compareBookingRows(m,start)>=0));
          return incoming.length?[...existing,...incoming].sort(compareBookingRows):existing;
        });
      }catch{
        fail();
      }finally{
        clearTimeout(deadline);
        if(controller===pending){
          pending=undefined;
          verifying.current=false;
          setCheckingChat(false);
          schedule();
        }
      }
    };
    // A page restored from history may receive neither online nor visibilitychange.
    // Conceal it before the browser freezes the document, including the draft.
    const hide=(event:PageTransitionEvent)=>{
      if(!personalBookingReads || !event.persisted)return;
      cached=true;
      window.clearTimeout(timer);
      timer=undefined;
      pending?.abort();
      pending=undefined;
      verifying.current=true;
      flushSync(()=>{
        setCheckingChat(true);
        setRestoring(true);
      });
    };
    const show=(event:PageTransitionEvent)=>{
      if(!event.persisted || !cached)return;
      cached=false;
      void recover();
    };
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    window.addEventListener('online',recover);
    document.addEventListener('visibilitychange',recover);
    const ch = supabase.channel(`chat-${chat.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter: `chat_id=eq.${chat.id}` },
        (payload) => {
          if(!alive||!mounted.current||payload.new.chat_id!==chat.id)return;
          const message=payload.new as Message;
          if(historyStart.current && compareBookingRows(message,historyStart.current)<0)return;
          rememberReader();
          setMessages(prev => prev.some(row=>row.id===message.id)?prev:[...prev,message].sort(compareBookingRows));
          // Play sound + mark read for messages from the other party
          if (payload.new.sender_id !== user?.id) {
            if (user && !isQuiet({ actor: user.id, space: "booking", id: chat.id })) playNotifySound();
            if (document.visibilityState === "visible" && chatRef.current) void markRead(chatRef.current);
          }
        })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "booking_chats", filter: `id=eq.${chat.id}` },
        (payload) => {
          if(alive&&mounted.current&&payload.new.id===chat.id&&payload.new.tournament_id===chat.tournament_id
            &&payload.new.club_id===chat.club_id&&payload.new.player_id===chat.player_id){
            chatVersion.current++;
            setChat(prev=>prev?{...prev,...payload.new}:prev);
          }
        })
      .subscribe(status=>{
        if(!alive||!personalBookingReads)return;
        if(status==='SUBSCRIBED'){
          interrupted=false;
          window.clearTimeout(timer);
          timer=undefined;
          void recover();
        }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
          interrupted=true;
          schedule();
        }
      });
    return () => {
      alive=false;
      window.clearTimeout(timer);
      pending?.abort();
      verifying.current=false;
      setCheckingChat(false);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',show);
      window.removeEventListener('online',recover);
      document.removeEventListener('visibilitychange',recover);
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat?.id,setupError,loading]);

  const loadOlder = async () => {
    const before=historyStart.current;
    if (!chat || !before || pagingRef.current) return;
    pagingRef.current=true;
    setPage("busy");
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),15000);
    try {
      await loadMessages(chat.id,controller.signal,before);
      if(mounted.current)setPage(controller.signal.aborted?"failed":"idle");
    } catch {
      if(mounted.current)setPage("failed");
    } finally {
      clearTimeout(timer);
      pagingRef.current=false;
    }
  };

  useLayoutEffect(()=>{
    const area=scrollRef.current;
    if (!area || loading) return;
    const tail=messages.at(-1)?.id;
    const changed=tail!==displayedTail.current;
    displayedTail.current=tail;
    const saved=anchor.current;
    anchor.current=undefined;
    if (saved && saved.scrollTop===area.scrollTop && area.contains(saved.row)) {
      // Ignore height added below this row in the same render as a prepend.
      area.scrollTop+=saved.row.getBoundingClientRect().top-area.getBoundingClientRect().top-saved.offset;
    } else if (pinned.current) area.scrollTop=area.scrollHeight;
    if (!pinned.current && changed && tail) setNewBelow(true);
  },[loading,messages]);

  async function confirmMessage(intent: DirectTextIntent) {
    const { data, error } = await waitForManualPlayerResponse(supabase.from("chat_messages").select("*")
      .eq("id", intent.messageId).eq("chat_id", intent.chatId)
      .eq("sender_id", intent.actorId).maybeSingle());
    if (error) throw error;
    if (data === null) {
      if (mounted.current) setMissing(true);
      return;
    }
    const receipt = await matchDirectTextReceipt(intent, data);
    if (!receipt) throw new Error("booking_receipt_mismatch");
    const clearText = !intent.kind && receipt.content === draftRef.current.trim();
    if (!mounted.current || chatRef.current?.id !== intent.chatId) return;
    settleDirectTextIntent(sessionStorage, intent, "booking");
    rememberReader();
    setMessages(rows => rows.some(row => row.id === receipt.id) ? rows : [...rows, receipt]
      .sort(compareBookingRows));
    setPending(null);
    setMissing(false);
    if (clearText) setText("");
    if (fileRef.current) fileRef.current.value = "";
    reply.clear();
  }

  async function publish(content: string, kind: "image" | "text") {
    if (verifying.current || !user || !chat || (kind === "image" && !FEATURES.bookingPrivateUploads)) return;
    const contentHash = await directTextHash(content);
    if (verifying.current || !mounted.current || chatRef.current?.id !== chat.id || !acceptsMessages(chatRef.current)) return;
    const saved = readDirectTextIntent(sessionStorage, user.id, chat.id, "booking");
    if (saved && (!missing || saved.messageId !== pending?.messageId ||
      (saved.kind ?? "text") !== kind || saved.contentHash !== contentHash ||
      saved.replyTo !== (reply.id ?? undefined))) {
      setMessageError("bookingRetry.mismatch");
      return;
    }
    if (pending && !saved) throw new Error("booking_pending_changed");
    const intent: DirectTextIntent = saved ?? {
      version: 1, actorId: user.id, chatId: chat.id, messageId: crypto.randomUUID(), contentHash,
      ...(kind === "image" ? { kind, attachment: content } : {}),
      ...(reply.id ? { replyTo: reply.id } : {}),
    };
    const fields = replyFields(intent.replyTo);
    retainDirectTextIntent(sessionStorage, intent, "booking");
    setPending(intent);
    setMissing(false);
    // A timeout leaves the original ID in the journal for explicit receipt verification.
    const { error } = await waitForManualPlayerResponse(supabase.from("chat_messages")
      .insert<TablesInsert<"chat_messages">>({
        id: intent.messageId, chat_id: chat.id, sender_id: user.id, kind, content, ...fields,
      }));
    if (error && error.code !== "23505") throw error;
    if (mounted.current) await confirmMessage(intent);
  }

  async function resolvePending(action: "check" | "image" | "discard") {
    if (!pending || !mounted.current || messageFlight.current) return;
    if (action === "discard" && (!missing || !window.confirm(t("bookingRetry.confirm")))) return;
    messageFlight.current = true;
    setSending(true);
    setMessageError(null);
    try {
      if (action === "check") {
        setMissing(false);
        await confirmMessage(pending);
      } else if (action === "discard") {
        settleDirectTextIntent(sessionStorage, pending, "booking");
        setPending(null);
        setMissing(false);
        reply.clear();
        if (fileRef.current) fileRef.current.value = "";
      } else if (FEATURES.bookingPrivateUploads && missing && pending.kind === "image" && pending.attachment) {
        await publish(pending.attachment, "image");
      }
    } catch {
      if (mounted.current) setMessageError("bookingRetry.failed");
    } finally {
      messageFlight.current = false;
      if (mounted.current) setSending(false);
    }
  }

  const send = async () => {
    if (verifying.current || locked || (recovery && text.trim().length > 2000)) return;
    if (!text.trim() || !chat || !writable || !mounted.current || messageFlight.current) return;
    const submitted=text;messageFlight.current=true;setSending(true);setMessageError(null);
    try{
      if (recovery) return await publish(submitted.trim(), "text");
      const { error } = await supabase.from("chat_messages").insert<TablesInsert<"chat_messages">>({
        chat_id: chat.id, sender_id: user!.id, content: submitted.trim(), kind: "text", ...replyFields(reply.id),
      });
      if(!mounted.current)return;
      if(error)throw error;
      reply.clear();
      if(draftRef.current===submitted)setText('');
    }catch{
      if(mounted.current)setMessageError(recovery ? 'bookingRetry.failed' : 'bookingDesk.sendFailed');
    }finally{
      messageFlight.current=false;if(mounted.current)setSending(false);
    }
  };

  const handleImageUpload = async (raw: File) => {
    if (verifying.current || !FEATURES.bookingPrivateUploads || !chat || !user || !writable || !mounted.current || messageFlight.current) return;
    if (pending || journalError) return;
    if (!raw.type.startsWith("image/")) { toast.error(t("bookingChat.imagesOnly")); return; }
    if (raw.size > 10 * 1024 * 1024) { toast.error(t("bookingChat.max10")); return; }
    messageFlight.current=true;setUploading(true);setMessageError(null);
    try{
      const file = await compressImage(raw, { maxEdge: 1600, quality: 0.8 });
      if(verifying.current || !FEATURES.bookingPrivateUploads || !mounted.current || chatRef.current?.id !== chat.id || !acceptsMessages(chatRef.current)) return;
      if(!["image/jpeg","image/png"].includes(file.type)) { toast.error(t("supportImage.format")); return; }
      const ext = file.type === "image/png" ? "png" : "jpg";
      const path = `${user.id}/booking/${chat.id}/${crypto.randomUUID()}.${ext}`;
      const uploaded = await waitForChatUpload(supabase.storage.from(CHAT_ATTACHMENT_BUCKET).upload(path, file, { upsert: false, contentType: file.type }));
      if(verifying.current || !FEATURES.bookingPrivateUploads || !mounted.current || chatRef.current?.id !== chat.id || !acceptsMessages(chatRef.current)) return;
      if (!uploaded) {
        setMessageError("threadActions.uploadInterrupted");
        return;
      }
      const { error: upErr } = uploaded;
      if(upErr)throw upErr;
      if (recovery) return await publish(privateChatAttachmentReference(path), "image");
      const { error: msgErr } = await supabase.from("chat_messages").insert<TablesInsert<"chat_messages">>({
        chat_id: chat.id, sender_id: user.id, content: privateChatAttachmentReference(path), kind: "image", ...replyFields(reply.id),
      });
      if(!mounted.current)return;
      if(msgErr)throw msgErr;
      reply.clear();
      if(fileRef.current)fileRef.current.value='';
    }catch{
      if(mounted.current)setMessageError(recovery ? 'bookingRetry.failed' : 'bookingDesk.imageFailed');
    }finally{
      messageFlight.current=false;
      if(mounted.current){
        if(fileRef.current)fileRef.current.value='';
        setUploading(false);
      }
    }
  };

  const unarchiveConversation=async()=>{
    if(!(isReceptionist||isAdmin)||!chat?.archived_at||!tournament||!club||!mounted.current||writeBusy.current)return;
    writeBusy.current=true;setChatActionPending(true);setChatActionError(null);
    const controller=new AbortController();let deadline:number|undefined;
    try{
      const result=await Promise.race([
        supabase.from('booking_chats').update({archived_at:null}).eq('id',chat.id)
          .eq('tournament_id',tournament.id).eq('club_id',club.id).eq('archived_at',chat.archived_at)
          .select('id,archived_at').abortSignal(controller.signal).maybeSingle(),
        new Promise<never>((_,reject)=>{deadline=window.setTimeout(()=>{controller.abort();reject(new Error('unarchive_unknown'));},15000);}),
      ]);
      if(!mounted.current)return;
      if(result.error||result.data?.id!==chat.id||result.data.archived_at!==null)throw new Error('unarchive_unverified');
      chatVersion.current++;
      setChat(current=>current?{...current,archived_at:null}:current);
      writeBusy.current=false;setChatActionPending(false);
    }catch{
      if(mounted.current){setChatActionPending(false);setChatActionError('bookingDesk.restoreFailed');}
    }finally{window.clearTimeout(deadline);controller.abort();}
  };

  const closeConversation = async () => {
    if(!isReceptionist||!chat||!tournament||!club||chat.status==='closed'||writeBusy.current||!mounted.current)return;
    writeBusy.current=true;setChatActionPending(true);setChatActionError(null);
    let deadline:number|undefined;
    try{
      const {data,error}=await Promise.race([
        supabase.from('booking_chats').update({status:'closed',closed_by:user!.id,closed_at:new Date().toISOString()})
          .eq('id',chat.id).eq('tournament_id',tournament.id).eq('club_id',club.id).eq('status',chat.status).select('id,status').maybeSingle(),
        new Promise<never>((_,reject)=>{deadline=window.setTimeout(()=>reject(new Error('unknown_chat_close')),15000);}),
      ]);
      if(!mounted.current)return;
      if(error||data?.id!==chat.id||data.status!=='closed')throw new Error('chat_close_unverified');
      chatVersion.current++;
      setChat(current=>current?{...current,status:'closed'}:current);
      setChatActionPending(false);writeBusy.current=false;
    }catch{
      if(mounted.current){setChatActionPending(false);setChatActionError('bookingDesk.closeFailed');}
      // Unknown outcome: no automatic second write from this mounted screen.
    }finally{window.clearTimeout(deadline);}
  };

  if (authLoading || loading) return <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!user) { nav("/auth"); return null; }
  if(setupError)return <div role="alert" className="p-4 space-y-2"><p>{t(setupError)}</p><Button onClick={()=>{writeBusy.current=false;setChatActionError(null);setRevision(n=>n+1);}}>{t('bookingDesk.reload')}</Button></div>;
  if(!chat||!tournament||!club)return <p role="alert">{t('bookingDesk.setup')}</p>;

  const playerName = profiles[chat?.player_id]?.display_name ?? t("bookingChat.defaultPlayer");
  const playerPhone = profiles[chat?.player_id]?.phone;

  return (
    <>
    {restoring && <p role="status" className="p-4 text-muted-foreground">
      {t(navigator.onLine ? 'dmResume.loading' : 'dmResume.disconnected')}
    </p>}
    <div ref={frame} style={restoring ? {display:'none'} : undefined} className={threadFrame+" max-lg:!mt-0 px-3 lg:p-4"}>
      <div className="relative flex min-h-11 shrink-0 items-center">
      <button onClick={() => nav(-1)} className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="w-4 h-4" /> {t("bookingChat.back")}
      </button>
      <button type="button" className="ml-auto min-h-11 min-w-0 px-2 text-sm font-medium text-primary" aria-controls="booking-details"
        aria-expanded={!compact}
        disabled={registrationError || !!chatActionError || chatActionPending}
        onClick={() => setFolded(!folded)}>
        {t("bookingDesk.entries")}{registrations?.length ? " · " + registrations.length : ""}
        <ChevronDown className={compact ? "ml-1 inline size-4" : "ml-1 inline size-4 rotate-180"} aria-hidden="true"/>
      </button>
      <div><ThreadSound actor={user.id} space="booking" id={chat.id} /></div>
      <ThreadFind key={chat.id} history={scrollRef} paging={historyPaging} messages={messages}/>
      </div>

      <Card ref={infoRef} tabIndex={0} role="region" aria-label={t("bookingDesk.entries")} className={`min-h-0 max-h-[42%] shrink overflow-y-auto overscroll-contain gradient-card border-primary/30 mb-2 [overflow-wrap:anywhere] ${compact ? "px-3 py-2" : "p-3"}`}>
        <div className="text-xs text-muted-foreground">
          {isReceptionist ? t("bookingChat.receptionist", { club: club?.name }) : t("bookingChat.stackBooking", { club: club?.name })}
        </div>
        <div className={compact ? "truncate font-display text-sm" : "font-display text-lg"} title={tournament?.name}>{tournament?.name}</div>
        {isReceptionist && (
          <div className="text-xs text-muted-foreground mt-0.5">{profiles[chat.player_id]?.display_name&&t("bookingChat.playerLabel")} <span className="text-foreground font-medium">{playerName}</span>{playerPhone && ` · ${playerPhone}`}</div>
        )}
        <div className="text-xs text-muted-foreground mt-0.5">
          {(!chat.archived_at || chat.status === "closed") && <>{t("bookingChat.status")} <span className={chat?.status === "closed" ? "text-muted-foreground" : "text-primary"}>{chat?.status === "closed" ? t("bookingChat.closed") : t("bookingChat.active")}</span></>}
        </div>
        {chat?.archived_at && (
          <div className="mt-2 flex items-center justify-between gap-2 text-xs bg-muted/40 border border-dashed rounded-md px-2 py-1.5">
            <span className="text-muted-foreground">{t("bookingChat.archivedNote")}</span>
            {(isReceptionist || isAdmin) && (
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-[10px]"
                onClick={unarchiveConversation} disabled={chatActionPending||!!chatActionError}
              >
                <ArchiveRestore className="w-3 h-3 mr-1" /> {t("bookingChat.unarchive")}
              </Button>
            )}
          </div>
        )}
        <div className={compact ? "mt-1 text-xs" : "mt-2 space-y-2 text-xs"}>
          <p>{t('bookingDesk.safety')}</p>
          {chat?.payment_confirmed&&<p className="text-muted-foreground">{t('bookingDesk.legacy')}</p>}
        </div>
        <div id="booking-details" hidden={compact}>
          {isReceptionist && club.owner_id === user?.id && chat && tournament && <ClubPlayerPortrait
            client={supabase} name={playerName}
            target={{ kind: "booking", tour: tournament.id, chat: chat.id, player: chat.player_id }} />}
          <div className="mt-2 text-xs">
            <div ref={entriesRef} id="booking-entries" className="space-y-2">
            {registrationError?<p role="alert">{t('bookingDesk.failed')}</p>
              :registrations===null?<p role="status">{t('bookingDesk.loading')}</p>
              :registrations.length===0?<p>{t('bookingDesk.empty')}</p>
              :<ul className="space-y-2">{registrations.map(reg=><li key={reg.id} className="flex flex-wrap items-center gap-2">
                <span className="break-all">{reg.reference_code} · {['pending','confirmed','rejected','cancelled'].includes(reg.status)?t('bookingDesk.'+reg.status):reg.status}</span>
                {isReceptionist&&['pending','confirmed'].includes(reg.status)&&<Link className="min-w-0 text-primary underline [overflow-wrap:anywhere]" to={bookingCashierUrl(club.id,tournament.id,reg.id)}>{t('bookingDesk.cashier')}<span className="sr-only"> · {reg.reference_code}</span></Link>}
              </li>)}</ul>}
            {registrationError&&<Button size="sm" variant="outline" onClick={()=>setRevision(n=>n+1)}>{t('bookingDesk.reloadEntries')}</Button>}
            {!isReceptionist&&<Link className="inline-block text-primary underline" to={`/tournament/${tournament.id}`}>{t('bookingDesk.tournament')}</Link>}
            </div>
          </div>
          {chatActionError&&<div role="alert" className="text-sm space-y-2"><p>{t(chatActionError)}</p><Button variant="outline" size="sm" onClick={()=>setRevision(n=>n+1)}>{t('bookingDesk.check')}</Button></div>}
          {isReceptionist && chat?.status !== "closed" && (
            <div className="mt-2 shrink-0">
              <Button
                size="sm"
                variant="outline"
                className="h-auto min-h-11 max-w-full whitespace-normal border-destructive/40 text-destructive hover:bg-destructive/10"
                onClick={closeConversation} disabled={chatActionPending||!!chatActionError}
              >
                <X className="w-4 h-4 mr-1" />{t('bookingDesk.close')}
              </Button>
            </div>
          )}
        </div>
      </Card>

      <div data-thread-history ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] space-y-2 px-1" onScroll={event=>{
        const area=event.currentTarget;
        pinned.current=area.scrollHeight-area.scrollTop-area.clientHeight<36;
        if(pinned.current)setNewBelow(false);
      }}>
        {more&&<Button className="mx-auto flex" variant="ghost" disabled={page==="busy"} onClick={()=>void loadOlder()}>
          {t(page==="failed"?"chatInbox.retry":"bookingSupport.older")}
        </Button>}
        {messages.map(m => {
          if (m.kind === "system") {
            return (
              <div data-find-id={m.id} key={m.id} data-booking-incoming={personalBookingReads && (chat.player_id===user.id ? m.sender_id!==user.id : m.sender_id===chat.player_id) ? m.id : undefined} className="text-center text-xs text-muted-foreground italic py-1">
                <span data-find-text>{m.content}</span>
              </div>
            );
          }
          const isBot = !m.sender_id;
          const mine = !isBot && m.sender_id === user.id;
          const incomingId=personalBookingReads && (chat.player_id===user.id ? !mine : m.sender_id===chat.player_id) ? m.id : undefined;
          const name = isBot ? t("bookingChat.botName") : (profiles[m.sender_id]?.display_name ?? t("bookingChat.defaultUser"));
          return (
            <div data-find-id={m.id} key={m.id} data-booking-incoming={m.kind==="image" ? undefined : incomingId} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${mine ? "bg-primary text-primary-foreground" : isBot ? "bg-muted/60 border border-primary/20 text-foreground" : "bg-muted text-foreground"}`}>
                {!mine && <div className={`text-[10px] mb-0.5 ${isBot ? "text-primary font-medium" : "opacity-70"}`}>{name}</div>}
                {reply.quote(m)}
                {m.kind === "image" ? (
                  bookingImageMatches(m.content, m.sender_id, chat.id) ?
                    <PrivateChatAttachment imageRef={incomingId ? imageReady : undefined} bookingIncoming={incomingId} reference={m.content} scope={{kind:"booking",id:chat?.id ?? ""}} type="image" name={t("directChat.noMsgImg")} />
                    : <span className="text-xs">{t("bookingChat.unverifiedImage")}</span>
                ) : (
                  <div data-find-text className="whitespace-pre-wrap break-words">{m.content}</div>
                )}
              </div>
              {writable && reply.action(m, mine)}
            </div>
          );
        })}
      </div>

      <div className="min-h-0 max-h-[38%] shrink-0 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]">
        {newBelow&&<Button className="flex mx-auto min-h-11 h-auto shrink-0 self-center whitespace-normal rounded-full" variant="outline" onClick={()=>{
          const area=scrollRef.current;
          if(area)area.scrollTop=area.scrollHeight;
          anchor.current=undefined;
          pinned.current=true;
          setNewBelow(false);
        }}>{t("bookingSupport.more")}</Button>}

        {writable && reply.composer}
        {checkingChat && <p role="status" className="text-xs text-muted-foreground">{t("dmResume.loading")}</p>}
        {journalError && <p role="alert">{t("bookingRetry.storage")}</p>}
        {showRecovery && (
          <div className="space-y-1 text-sm" role="status">
            {recoveryFailed ?
              <p role="alert">{t(messageError)}</p> :
              <p>{t(missing ? pending.kind ? "bookingRetry.imageMissing" : "bookingRetry.missing" : "bookingRetry.wait")}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void resolvePending("check")}>{t("bookingRetry.check")}</Button>
              {FEATURES.bookingPrivateUploads && missing && pending.kind && writable &&
                <Button onClick={() => void resolvePending("image")}>{t("bookingRetry.image")}</Button>}
              {missing && <Button variant="ghost" onClick={() => void resolvePending("discard")}>{t("bookingRetry.discard")}</Button>}
            </div>
          </div>
        )}
        {messageError && !recoveryFailed && <p role="alert" className="text-sm mt-2">{t(messageError)}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2 py-2">
        {FEATURES.bookingPrivateUploads && <>
        <input
          ref={fileRef}
          type="file"
          disabled={!writable || checkingChat || !!pending || journalError || uploading || sending}
          accept="image/*"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && handleImageUpload(e.target.files[0])}
        />
        <Button
          variant="outline"
          size="icon" className="size-11 shrink-0 rounded-full"
          onClick={() => fileRef.current?.click()}
          disabled={checkingChat || !!pending || journalError || uploading || sending || !writable}
          aria-label={t("bookingChat.photoTip")} title={t("bookingChat.photoTip")}
        >
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
        </Button>
        </>}
        <textarea ref={replyInput} rows={1} className={threadField}
          maxLength={recovery ? 2000 : undefined} value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key !== "Enter" || e.shiftKey) return;
            if (e.repeat) e.preventDefault();
            if (!isThreadShortcut(e.nativeEvent)) return;
            e.preventDefault();
            void send();
          }}
          placeholder={chat?.status === "closed" ? t("bookingChat.conversationClosed") : chat.archived_at ? t("bookingChat.archivedNote") : t("bookingChat.typeMsg")}
          disabled={locked || !writable || sending ||uploading} />
        <Button className="size-11 shrink-0 rounded-full p-0" aria-label={t('bookingDesk.send')} onClick={send} disabled={checkingChat || locked || sending ||uploading|| !text.trim() || !writable}>
          <Send className="w-4 h-4" />
        </Button>
      </div>
    </div>
    </>
  );
};

export default BookingChat;
