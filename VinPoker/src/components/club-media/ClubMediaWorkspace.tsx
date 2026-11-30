import { readClubMediaDraft, saveClubMediaDraft, clearClubMediaDraft } from './draft';
import { waitForPublicationReceipt } from '@/components/club-media/publicationReceipt';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ClubMediaFeed } from './ClubMediaFeed';
import { verifyClubMediaReceipt, type ClubMediaIntent, type ClubMediaScope } from './contract';
export function ClubMediaWorkspace({clubs,actorId}:{clubs:ClubMediaScope[];actorId:string}) {
 const {t}=useTranslation();const allowed=clubs.filter(c=>c.can_publish),[clubId,setClubId]=useState(allowed[0]?.club_id??'');
 return <div className="space-y-4"><label className="block text-sm space-y-1"><span>{t('clubMedia.club')}</span><select className="min-h-11 w-full rounded-md border border-input bg-background px-3 focus-visible:ring-2 focus-visible:ring-ring" value={clubId} onChange={e=>setClubId(e.target.value)}>{allowed.map(c=><option key={c.club_id} value={c.club_id}>{c.name}</option>)}</select></label>{allowed.some(c=>c.club_id===clubId)&&<ClubMediaComposer key={JSON.stringify([actorId,clubId])} clubId={clubId} actorId={actorId}/>}</div>;
}
function ClubMediaComposer({clubId,actorId}:{clubId:string;actorId:string}) {
 const {t}=useTranslation();const [recovered]=useState(()=>{try{return readClubMediaDraft(sessionStorage,actorId,clubId);}catch{return null;}});const [title,setTitle]=useState(recovered?.title??''),[body,setBody]=useState(recovered?.body??''),[busy,setBusy]=useState(false),[state,setState]=useState<'idle'|'unknown'|'saved'>(recovered?'unknown':'idle'),[revision,setRevision]=useState(0);
 const intent=useRef<ClubMediaIntent|null>(recovered),alive=useRef(true),inFlight=useRef(false);
 const mutationAbort=useRef(new AbortController());
 useEffect(()=>{alive.current=true;mutationAbort.current=new AbortController();return()=>{alive.current=false;mutationAbort.current.abort();};},[]);
 const publish=async()=>{
  if(inFlight.current||!title.trim()||!body.trim())return;
  const submitted=intent.current??{id:crypto.randomUUID(),club_id:clubId,title:title.trim(),body:body.trim(),media_paths:[]};intent.current=submitted;inFlight.current=true;setBusy(true);
  try{saveClubMediaDraft(sessionStorage,actorId,submitted);const {data,error}=await waitForPublicationReceipt(supabase.rpc('publish_club_media_post_v1' as never,{p_club_id:submitted.club_id,p_post_id:submitted.id,p_title:submitted.title,p_body:submitted.body,p_media_paths:submitted.media_paths} as never).abortSignal(mutationAbort.current.signal));if(error)throw error;verifyClubMediaReceipt(data,submitted);if(alive.current){clearClubMediaDraft(sessionStorage,actorId,submitted);intent.current=null;setTitle('');setBody('');setState('saved');setRevision(x=>x+1);}}
  catch{if(alive.current)setState('unknown');}finally{inFlight.current=false;if(alive.current)setBusy(false);}
 };
 const locked=busy||state==='unknown';
 return <><Card className="p-4 space-y-3"><h2 className="font-display text-lg">{t('clubMedia.compose')}</h2><p className="text-sm text-muted-foreground">{t('clubMedia.direct')}</p><form className="space-y-3" onSubmit={e=>{e.preventDefault();void publish();}}><label className="block text-sm space-y-1"><span>{t('clubMedia.title')}</span><Input value={title} onChange={e=>{setTitle(e.target.value);setState('idle');}} maxLength={200} required disabled={locked}/></label><label className="block text-sm space-y-1"><span>{t('clubMedia.body')}</span><Textarea value={body} onChange={e=>{setBody(e.target.value);setState('idle');}} maxLength={20000} required disabled={locked}/></label>{state==='unknown'&&<p role="alert" className="text-sm">{t('clubMedia.unknown')}</p>}{state==='saved'&&<p role="status" className="text-sm">{t('clubMedia.saved')}</p>}<Button type="submit" disabled={busy||!title.trim()||!body.trim()}>{busy?t('clubMedia.sending'):state==='unknown'?t('clubMedia.retry'):t('clubMedia.publish')}</Button></form></Card><ClubMediaFeed clubId={clubId} revision={revision}/></>;
}
