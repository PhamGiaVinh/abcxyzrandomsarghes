import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Reply, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FEATURES } from "@/lib/featureFlags";

type Row = {
  id: string;
  content: string | null;
  kind?: string;
  deleted_at?: string | null;
  attachment_url?: string | null;
  _optimistic?: boolean;
  reply_to_id?: string | null;
  reply_excerpt?: string;
};

// Only resolve IDs from this mounted conversation and its own history. No
// cross-thread snippet cache, no attachment URI in the quote or journal.
export function useThreadReply(
  rows: readonly Row[], input: RefObject<HTMLElement>, history: RefObject<HTMLElement>,
  locked: boolean, pendingId?: string,
  options?: { selectedId?:string|null; enabled?:boolean; onSelect?:(id:string|null)=>void;
    paging?: {more:boolean;busy:boolean;failed:boolean;load:()=>Promise<void>} },
) {
  const { t } = useTranslation();
  const [selected, select] = useState<string | null>(null);
  const enabled = options?.enabled ?? FEATURES.chatReplies;
  const choose = options?.onSelect ?? select;
  const available = useMemo(() => new Map((enabled ? rows : [])
    .filter(m => !m._optimistic && !m.deleted_at)
    .map(m => [m.id, m])), [enabled, rows]);
  const target = options?.selectedId === undefined ? selected : options.selectedId;
  const id = pendingId ?? (enabled ? target : null);

  const [jump,setJump]=useState<{
    origin:string; target:string; before:string; remaining:number;
    state:"loading"|"settled"|"retry"|"continue";
  }>();
  const version=useRef(0);
  const paging=options?.paging;
  const scanning=jump?.state==="loading"||jump?.state==="settled";
  function stop(){
    version.current++;
    setJump(undefined);
  }
  useLayoutEffect(()=>{
    if(!enabled)return;
    const invalidate=()=>{version.current++};
    const hide=()=>{if(document.hidden)stop()};
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('offline',stop);
    return ()=>{
      invalidate();
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('offline',stop);
    };
  },[enabled]);
  useLayoutEffect(()=>{
    if(jump&&(!enabled||available.get(jump.origin)?.reply_to_id!==jump.target))stop();
  },[available,enabled,jump]);

  const reveal=useCallback((target:string)=>{
    const row=Array.from(history.current?.querySelectorAll<HTMLElement>("[data-find-id]")??[])
      .find(el=>el.dataset.findId===target);
    if(!row||document.hidden)return;
    row.scrollIntoView({block:"center",behavior:"instant"});
    row.tabIndex=-1;
    row.focus({preventScroll:true});
  },[history]);

  // Use the same scoped cursor as the history button, never a global message lookup.
  const fetchOlder=useCallback((origin:string,target:string,remaining:number)=>{
    if(!paging?.more||paging.busy||!rows.length||document.hidden||!navigator.onLine)return;
    const token=++version.current;
    const page={origin,target,remaining,before:rows[0].id};
    setJump({...page,state:"loading"});
    void paging.load().then(()=>{
      // A cached response may settle before the prepended rows are mounted.
      requestAnimationFrame(()=>{
        if(version.current===token)setJump({...page,state:"settled"});
      });
    },()=>{
      if(version.current===token)setJump({...page,state:"retry"});
    });
  },[paging,rows]);
  useEffect(()=>{
    if(jump?.state!=="settled"||paging?.busy)return;
    if(document.hidden||!navigator.onLine||available.get(jump.origin)?.reply_to_id!==jump.target)return stop();
    if(available.has(jump.target)){
      stop();
      reveal(jump.target);
    }else if(paging?.failed||!rows.some(m=>m.id===jump.before)||paging?.more&&rows[0]?.id===jump.before){
      setJump({...jump,state:"retry"});
    }else if(!paging?.more){
      stop();
    }else if(jump.remaining===1){
      setJump({...jump,state:"continue"});
    }else fetchOlder(jump.origin,jump.target,jump.remaining-1);
  },[jump,paging,available,rows,fetchOlder,reveal]);

  function preview(messageId: string) {
    const m = available.get(messageId);
    if (!m) return t("chatReply.unavailable");
    if (m.kind === "image" || m.content?.startsWith("private-chat:") || (!m.content && m.attachment_url))
      return t("chatReply.attachment");
    return m.content?.trim().slice(0, 150) || t("chatReply.unavailable");
  }

  function action(m: Row, mine: boolean) {
    if (!enabled || m._optimistic || m.deleted_at) return null;
    return <button type="button" disabled={locked} aria-label={t("chatReply.reply")} aria-pressed={m.id === id}
      className={"grid size-10 shrink-0 self-center place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 " + (mine ? "order-first" : "")}
      onClick={() => { choose(m.id); input.current?.focus(); }}>
      <Reply className="size-4" aria-hidden/>
    </button>;
  }

  function quote(m: Row) {
    const parent = m.reply_to_id;
    if (!enabled || !parent) return null;
    const loaded=available.has(parent);
    const active=jump?.origin===m.id&&jump.target===parent;
    const running=active&&scanning;
    const notice=active&&!scanning?jump.state:undefined;
    const excerpt=loaded?preview(parent):m.reply_excerpt||t("chatReply.unavailable");
    const hint=running?t("threadFind.stop"):notice?t("threadFind."+notice):"";
    return <button type="button" disabled={!running&&!loaded&&(!paging?.more||paging.busy)}
      aria-label={[t("chatReply.original"),excerpt,hint].filter(Boolean).join(" · ")}
      className="mb-1 block w-full min-w-0 rounded-md border-s-2 border-current bg-black/15 px-2 py-1.5 text-start text-xs"
      onClick={()=>{
        stop();
        if(running)return;
        if(loaded)reveal(parent);
        else fetchOlder(m.id,parent,10);
      }}>
      <span className="block truncate font-semibold">{t("chatReply.original")}</span>
      <span className="line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{excerpt}</span>
      {!loaded&&paging?.more&&<span className="mt-1 block font-medium underline [overflow-wrap:anywhere]" aria-live="polite">
        {running?t("threadFind.scanning")+" · "+hint:hint||t("threadFind.extend")}
      </span>}
    </button>;
  }

  const composer = enabled && id && <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card px-3 py-1.5">
    <div className="min-w-0 flex-1 border-s-2 border-primary ps-3" role="status">
      <div className="text-xs font-semibold text-primary">{t("chatReply.replying")}</div>
      <p className="truncate text-sm text-foreground">{preview(id)}</p>
    </div>
    <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-muted" disabled={locked}
      aria-label={t("chatReply.cancel")} onClick={() => { choose(null); input.current?.focus(); }}><X className="size-4" aria-hidden/></button>
  </div>;

  return { action, quote, composer, clear: () => choose(null), id };
}

export function replyFields(id?: string | null) {
  if (!id) return {};
  if (!FEATURES.chatReplies) throw new Error("reply_disabled");
  return { reply_to_id: id };
}
