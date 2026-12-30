import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import type { ScheduleRow } from "@/lib/tournamentScheduleBatch";

export function agendaEnabled(club: string): boolean {
  const clubs = import.meta.env.VITE_ASSISTANT_AGENDA_CLUBS;
  return !!club && typeof clubs === "string" && clubs.split(",").some(item => item.trim() === club);
}

const id = z.string().uuid();
const date = z.string().datetime({offset:true});
const scope = z.object({
  viewer:id, owner:z.boolean(), club_id:id, revision:z.number().int().nonnegative(), zone:z.string().min(1),
});
const version = z.object({
  id, actor:id, club_id:id, revision:z.number().int().positive(), expires_at:date, expired:z.boolean(),
  source:z.literal("parse-tournament-schedule"), audience:z.literal("club_calendar"),
  rows:z.array(z.object({
    club_id:id, name:z.string().trim().min(1), start_time:date, location:z.string().nullish(),
    game_type:z.enum(["nlh","plo","mixed"]), buy_in:z.number().int().safe().nonnegative(),
    starting_stack:z.number().int().safe().positive(),
  })).min(1).max(100),
  decision:z.enum(["approve","reject"]).nullable(), reviewer:id.nullable(),
  receipt:z.object({
    ok:z.literal(true), actor_id:id, request_id:id, count:z.number().int().positive(),
    tournaments:z.array(z.object({ok:z.literal(true),tournament_id:id,club_id:id})),
  }).nullable(),
});
type InboxReview = {
  id:string; revision:string; creator?:string; deadline?:string; source:string; stage:string;
  onDenied:()=>void;
  onChanged:(ids:string[])=>void;
};
type Props = {inbox?:InboxReview; club:string; viewer:string; rows:ScheduleRow[]; disabled:boolean; onPublished:()=>void; onStaff?:(club:string)=>void};
type Action = "save"|"approve"|"reject"|"publish";
type Agenda = z.infer<typeof scope> & {draft?:z.infer<typeof version>};

// The two RPCs may serialize one timestamptz in different zones. Date.parse loses sub-millisecond precision.
function sameDeadline(value:string, expected?:string) {
  const fraction=(time:string)=>(time.match(/\.(\d+)/)?.[1]??"").replace(/0+$/,"");
  return !!expected && Date.parse(value)===Date.parse(expected) && fraction(value)===fraction(expected);
}

function decode(data:unknown,club:string,viewer:string):Agenda {
  const meta=scope.parse(data);
  if (meta.club_id!==club || meta.viewer!==viewer) throw Error();
  new Intl.DateTimeFormat("vi-VN",{timeZone:meta.zone});
  if (!meta.revision) return meta;
  const draft=version.parse(data);
  const r=draft.receipt;
  if (draft.rows.some(row=>row.club_id!==club) || !!draft.decision!==!!draft.reviewer ||
      draft.actor===draft.reviewer || (r && (draft.decision!=="approve" || r.actor_id!==draft.reviewer ||
      r.request_id!==draft.id || r.count!==draft.rows.length || r.tournaments.length!==r.count ||
      r.tournaments.some(t=>t.club_id!==club) || new Set(r.tournaments.map(t=>t.tournament_id)).size!==r.count))) throw Error();
  return {...meta,draft};
}

export function AgendaReview(props:Props) {
  return <Panel key={props.club+props.viewer+(props.inbox?.id??"")} {...props}/>;
}

function Panel({club,viewer,rows,disabled,onPublished,onStaff,inbox}:Props) {
  const {t,i18n}=useTranslation();
  const [state,setState]=useState<Agenda>();
  const [deadline,setDeadline]=useState("");
  const [failure,setFailure]=useState(false);
  const [busy,setBusy]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const lock=useRef(false);
  const active=useRef(false);
  const pending=useRef("");
  const pinned=useRef(inbox);
  pinned.current=inbox;
  const refresh=useRef(onPublished);
  refresh.current=onPublished;
  function reload() {
    setState(undefined);
    setFailure(false);
    setAttempt(v=>v+1);
  }
  useEffect(()=>{
    active.current=true;
    let stale=false;
    async function load(){
      try {
        const {data,error,status}=await supabase.rpc("assistant_tour_agenda" as never,{p_club:club} as never);
        if (stale) return;
        const expected=pinned.current;
        if (expected && (status===403 || status===401 || error?.code==="42501")) return expected.onDenied();
        if (error) throw Error();
        const next=decode(data,club,viewer);
        if (expected) {
          const v=next.draft;
          if (!next.owner || !v || v.id!==expected.id || String(v.revision)!==expected.revision ||
            v.actor!==expected.creator || v.source!==expected.source || !sameDeadline(v.expires_at,expected.deadline) ||
            v.expired || (v.reviewer && v.reviewer!==viewer)) throw Error();
          if (v.receipt || v.decision==="reject" || (expected.stage==="review" && v.decision==="approve")) {
            expected.onChanged(v.receipt?.tournaments.map(t=>t.tournament_id)??[]);
            return;
          }
          if (expected.stage==="publish" && v.decision!=="approve") throw Error();
        }
        setState(next);
        if (next.draft?.receipt && pending.current===next.draft.id) {
          pending.current="";
          refresh.current();
        }
      } catch { if (!stale) setFailure(true); }
    }
    void load();
    return ()=>{stale=true;active.current=false;};
  },[club,viewer,attempt]);

  const draft=state?.draft;
  useEffect(()=>{
    onStaff?.(state && !state.owner ? club : "");
    return ()=>onStaff?.("");
  },[club,state,onStaff]);
  const expires=new Date(deadline).getTime();
  const valid=rows.length>0 && rows.length<=100 && Number.isFinite(expires) && expires>Date.now() &&
    rows.every(row=>row.club_id===club && row.name.trim() && Date.parse(row.start_time)>expires &&
      Number.isSafeInteger(row.buy_in) && row.buy_in>=0 && Number.isSafeInteger(row.starting_stack) && row.starting_stack>0);
  async function send(action:Action){
    if (!state || lock.current || disabled) return;
    const save=action==="save";
    if (save ? state.owner || !valid : !draft || !state.owner || draft.actor===viewer || draft.expired || draft.receipt) return;
    if (action==="publish" && !window.confirm(t("tourAgenda.confirm",{revision:state.revision,n:draft.rows.length}))) return;
    lock.current=true;
    setBusy(true);
    const request=save?crypto.randomUUID():draft.id;
    if (action==="publish") pending.current=request;
    try {
      const args=save ? {p_club:club,p_expected:state.revision,p_id:request,p_rows:rows,p_expires:new Date(expires).toISOString()}
        : {p_club:club,p_id:request,p_revision:state.revision,p_action:action};
      const {data,error,status}=await supabase.rpc((save?"assistant_propose_agenda":"assistant_decide_agenda") as never,args as never);
      if (!active.current) return;
      if (inbox && (status===403 || status===401 || error?.code==="42501")) return inbox.onDenied();
      if (error) throw Error();
      const result=version.parse(data);
      if (result.club_id!==club || result.id!==request || result.revision!==state.revision+Number(save) ||
          (action==="publish" ? !result.receipt : result.decision!==(save?null:action))) throw Error();
      if (!active.current) return;
      if (save) setDeadline("");
      reload();
    } catch {
      if (active.current) { setState(undefined); setFailure(true); }
    } finally { lock.current=false; if (active.current) setBusy(false); }
  }
  const fmt=(value:string)=>new Date(value).toLocaleString(i18n.language,{timeZone:state.zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
  const canReview=state?.owner && draft && draft.actor!==viewer && !draft.receipt && !draft.expired;
  const label=!draft?"empty":draft.receipt?"published":draft.expired?"expired":
    draft.decision==="approve"?"approved":draft.decision==="reject"?"rejected":"waiting";

  return <section aria-label={t("tourAgenda.title")} aria-busy={busy || (!failure && !state)}
    className="min-w-0 space-y-3 rounded-md border border-border p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{t("tourAgenda.title")}</h3>
      <Button size="sm" variant="outline" disabled={busy || (!state && !failure)} onClick={reload}>{t("tourAgenda.reload")}</Button>
    </div>
    {failure?<p role="alert" className="text-destructive">{t("tourAgenda.unknown")}</p>:
      !state?<p role="status">{t("tourAgenda.loading")}</p>:<>
      <p role="status" className="font-medium text-primary">{t("tourAgenda."+label,{revision:state.revision})}</p>
      {draft && <>
        <p className="break-words text-xs text-muted-foreground">{t("tourAgenda.until",{time:fmt(draft.expires_at),zone:state.zone})}</p>
        {inbox && draft.reviewer && <p className="break-all text-xs">{t("ownerApproval.reviewer")} · {draft.reviewer}</p>}
        <ol className="divide-y divide-border">
          {draft.rows.map((row,i)=><li key={i} className="space-y-1 break-words py-2">
            <div className="flex flex-wrap justify-between gap-x-3">
              <strong className="min-w-0">{row.name}</strong><time dateTime={row.start_time}>{fmt(row.start_time)}</time>
            </div>
            <p className="text-xs text-muted-foreground">{row.game_type.toUpperCase()} · Buy-in {row.buy_in.toLocaleString(i18n.language)} · Stack {row.starting_stack.toLocaleString(i18n.language)} {row.location && "· "+row.location}</p>
            {draft.receipt && <code className="break-all text-xs">{draft.receipt.tournaments[i].tournament_id}</code>}
          </li>)}
        </ol>
        {canReview && <div className="flex flex-wrap gap-2">
          {!draft.decision && <>
            <Button disabled={busy || disabled} onClick={()=>send("approve")}>{t("tourAgenda.approve",{revision:state.revision})}</Button>
            <Button disabled={busy || disabled} variant="outline" onClick={()=>send("reject")}>{t("tourAgenda.reject")}</Button>
          </>}
          {draft.decision==="approve" && draft.reviewer===viewer &&
            <Button disabled={busy || disabled} onClick={()=>send("publish")}>{t("tourAgenda.publish",{revision:state.revision})}</Button>}
        </div>}
      </>}
      {!state.owner && rows.length>0 && <div className="space-y-2">
        <label className="block text-xs">{t("tourAgenda.deadline",{zone:Intl.DateTimeFormat().resolvedOptions().timeZone})}
          <Input className="mt-1 min-w-0" type="datetime-local" disabled={disabled || busy} value={deadline} onChange={e=>setDeadline(e.target.value)}/>
        </label>
        <p className="text-xs text-muted-foreground">{t("tourAgenda.note")}</p>
        <Button disabled={disabled || busy || !valid} onClick={()=>send("save")}>{t("tourAgenda.submit",{n:rows.length})}</Button>
      </div>}
    </>}
  </section>;
}
