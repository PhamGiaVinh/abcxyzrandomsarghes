import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { observeTrackerContextRead } from '@/lib/tournament/observeTrackerContextRead';
import { parseClubMediaFeed, type ClubMediaPost } from './contract';
export function ClubMediaFeed({clubId,revision=0}:{clubId:string;revision?:number}) {
 return <ClubMediaFeedContext key={clubId} clubId={clubId} revision={revision}/>;
}
function ClubMediaFeedContext({clubId,revision}:{clubId:string;revision:number}) {
 const {t}=useTranslation();const [rows,setRows]=useState<ClubMediaPost[]|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(() => {
   let timer: number | undefined;
   const refresh = () => {
     window.clearTimeout(timer);
     if (document.visibilityState === 'hidden') return;
     // A tab return can fire visibilitychange and focus together.
     timer = window.setTimeout(() => setRetry(value => value + 1), 100);
   };
   window.addEventListener('focus', refresh);
   window.addEventListener('online', refresh);
   document.addEventListener('visibilitychange', refresh);
   return () => {
     window.clearTimeout(timer);
     window.removeEventListener('focus', refresh);
     window.removeEventListener('online', refresh);
     document.removeEventListener('visibilitychange', refresh);
   };
 }, []);
 useEffect(()=>{let alive=true;const abort=new AbortController();setRows(null);setError(false);
 void(async()=>{try{const {data,error}=await observeTrackerContextRead(supabase.rpc('get_club_media_posts_v1' as never,{p_club_id:clubId,p_limit:20} as never).abortSignal(abort.signal));if(error)throw error;const next=parseClubMediaFeed(data,clubId);if(alive)setRows(next);}catch{if(alive)setError(true);}})();
 return()=>{alive=false;abort.abort();};},[clubId,revision,retry]);
 if(error)return <Card role="alert" className="p-4 space-y-2"><p>{t('clubMedia.readError')}</p><Button variant="outline" onClick={()=>setRetry(x=>x+1)}>{t('clubMedia.readRetry')}</Button></Card>;
 if(rows===null)return <p role="status">{t('clubMedia.loading')}</p>;
 return <section aria-label={t('clubMedia.feed')} className="space-y-3"><h2 className="font-display text-lg">{t('clubMedia.feed')}</h2>{rows.length===0?<p className="text-sm text-muted-foreground">{t('clubMedia.empty')}</p>:rows.map(row=><Card key={row.id} className="p-4 space-y-2"><h3 className="font-semibold break-words">{row.title}</h3><p className="whitespace-pre-wrap break-words text-sm">{row.body}</p>{row.media_paths.length>0&&<div className="grid grid-cols-2 gap-2">{row.media_paths.map(path=><img key={path} src={supabase.storage.from('club-media-posts').getPublicUrl(path).data.publicUrl} alt={row.title} loading="lazy" className="w-full rounded object-contain"/>)}</div>}<time dateTime={row.published_at} className="text-xs text-muted-foreground">{new Date(row.published_at).toLocaleString()}</time></Card>)}</section>;
}
