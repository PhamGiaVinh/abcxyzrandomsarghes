import {useTranslation} from 'react-i18next';
import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {supabase} from '@/integrations/supabase/client';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {CHAT_ATTACHMENT_BUCKET,CHAT_ATTACHMENT_TTL_SECONDS,isPrivateChatAttachment,privateChatAttachmentPath,safeChatAttachmentUrl,type ChatAttachmentScope} from '@/lib/chatAttachment';
import {Button} from '@/components/ui/button';
import {MessageAttachment,type ImageReadTarget} from './MessageAttachment';

type Props=ImageReadTarget & {reference:string;scope:ChatAttachmentScope;type:string|null;name?:string|null;size?:number|null};
export function PrivateChatAttachment(props:Props){
 if(props.type!=='image')return <AttachmentContent {...props}/>;
 // Reserve the same box while signing, downloading, renewing and retrying.
 return <div className="grid h-[clamp(9rem,54vw,15rem)] w-[min(54vw,15rem)] max-w-full grid-cols-1 grid-rows-1 items-center overflow-auto rounded-lg bg-card text-foreground">
   <AttachmentContent {...props}/>
 </div>;
}

function AttachmentContent(props:Props){
 const {t}=useTranslation();
 const {user,session,loading}=useAuth();
 if(!isPrivateChatAttachment(props.reference)){
  const url=safeChatAttachmentUrl(props.reference);
  return url?<MessageAttachment imageRef={props.imageRef} bookingIncoming={props.bookingIncoming} url={url} type={props.type} name={props.name} size={props.size}/>:<p role="alert">{t('chatFile.invalid')}</p>;
 }
 const path=privateChatAttachmentPath(props.reference,props.scope);
 if(!path)return <p role="alert">{t('chatFile.scope')}</p>;
 if(loading)return <p role="status">{t('chatFile.checking')}</p>;
 if(!user)return <p role="status">{t('chatFile.login')}</p>;
 return <SignedChatAttachment key={JSON.stringify([user.id,sessionReadEpoch(session),path])} {...props} path={path}/>;
}

function SignedChatAttachment({path,type,name,size,imageRef,bookingIncoming}:Props&{path:string}){
 const {t}=useTranslation();
 const [url,setUrl]=useState<string|null>(null),[error,setError]=useState<'access'|'image'|null>(null),[attempt,setAttempt]=useState(0);
 const [checking,setChecking]=useState(true);
 const inFlight=useRef(false),expiresAt=useRef(0);
 const failed=useRef(false);
 useEffect(()=>{
  let active=true,renew:ReturnType<typeof setTimeout>|undefined,expire:ReturnType<typeof setTimeout>|undefined;
  inFlight.current=true;failed.current=false;setError(null);setChecking(true);
  const started=Date.now();
  if(expiresAt.current>started)expire=setTimeout(()=>{if(active)setUrl(null);},expiresAt.current-started);
  else setUrl(null);
  const refresh=()=>{
   if(!active)return;
   // Mobile browsers may suspend expiry timers until after a page is restored.
   const now=Date.now();
   if(now>=expiresAt.current)setUrl(null);
   if(failed.current||inFlight.current||document.visibilityState!=='visible'||!navigator.onLine||now<expiresAt.current-5000)return;
   inFlight.current=true;setAttempt(value=>value+1);
  };
  document.addEventListener('visibilitychange',refresh);window.addEventListener('online',refresh);window.addEventListener('focus',refresh);window.addEventListener('pageshow',refresh);
  void (async()=>{
   try{
    const response=await waitForManualPlayerResponse(supabase.storage.from(CHAT_ATTACHMENT_BUCKET).createSignedUrl(path,CHAT_ATTACHMENT_TTL_SECONDS));
    if(!active)return;
    const signed=safeChatAttachmentUrl(response.data?.signedUrl);
    if(response.error||!signed)throw new Error('PRIVATE_CHAT_SIGNED_READ_UNVERIFIED');
    expiresAt.current=started+CHAT_ATTACHMENT_TTL_SECONDS*1000;
    const remaining=expiresAt.current-Date.now();
    if(remaining<=0)throw new Error('PRIVATE_CHAT_SIGNED_READ_EXPIRED');
    setUrl(signed);
    // Visibility/online guards stop background renewal; expiry still removes a
    // stale bearer URL. No URL is persisted into messages, logs or a journal.
    renew=setTimeout(refresh,Math.max(0,remaining-5000));
    clearTimeout(expire);
    expire=setTimeout(()=>{if(active)setUrl(null);},Math.max(0,remaining));
   }catch{if(active){failed.current=true;setUrl(null);setError('access');}}
   finally{if(active){inFlight.current=false;setChecking(false);}}
  })();
  return()=>{active=false;clearTimeout(renew);clearTimeout(expire);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh);window.removeEventListener('focus',refresh);window.removeEventListener('pageshow',refresh);};
 },[path,attempt]);
 if(url)return <MessageAttachment imageRef={imageRef} bookingIncoming={bookingIncoming} url={url} type={type} name={name} size={size} onLoadError={()=>{failed.current=true;setUrl(null);setError('image');}}/>;
 return <div className="space-y-2 rounded-lg bg-card px-2 py-1 text-sm text-foreground [overflow-wrap:anywhere]">
  <p role={error?'alert':'status'}>{error==='image'?t('chatFile.imageFailed'):error?t('chatFile.failed'):t('chatFile.waiting')}</p>
  {!checking&&<Button type="button" size="sm" className="min-h-11 h-auto max-w-full whitespace-normal" variant="outline" onClick={()=>{if(!inFlight.current){inFlight.current=true;setAttempt(value=>value+1);}}}>{t('chatFile.retry')}</Button>}
 </div>;
}
