import {canonicalVoiceJson} from '@/lib/trackerVoice/canonicalRequest';
import {isReceptionUuid as uuid} from './receptionProfileContract';

export type PortraitReference={actor:string;club:string;member:string;backend:string;id:string;expected:string|null};
export type PortraitIntent=PortraitReference&{jpeg:string};
export type PortraitJournal={state:'pending';intent:PortraitIntent}|{state:'settled'|'cancelled';intent:PortraitReference};
export type PortraitReceipt={id:string;actor_id:string;club_id:string;member_id:string;state:'published'|'prepared'|'cancelled';published_at:string|null;cancelled_at?:string|null;expires_at:string;is_current:boolean;current_version:string|null;replaces:string|null;url:string|null;can_retry:boolean};
type Store=Pick<Storage,'getItem'|'setItem'>;
type Scope=Pick<PortraitReference,'actor'|'club'|'member'|'backend'>;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const nullableUuid=(v:unknown)=>v===null||uuid(v);
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export function portraitBackend(value:string):string {
 const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('PORTRAIT_BACKEND');
 return url.origin+url.pathname.replace(/\/+$/,'');
}
export function portraitKey(scope:Scope):string {
 if(![scope.actor,scope.club,scope.member].every(uuid))throw Error('PORTRAIT_SCOPE');
 return 'vinpoker:reception-portrait:v1:'+JSON.stringify([portraitBackend(scope.backend),scope.actor,scope.club,scope.member]);
}
function reference(value:unknown,scope:Scope):PortraitReference {
 if(!object(value)||value.actor!==scope.actor||value.club!==scope.club||value.member!==scope.member
  ||value.backend!==portraitBackend(scope.backend)||!uuid(value.id)||!nullableUuid(value.expected))throw Error('PORTRAIT_JOURNAL');
 portraitKey(scope);return {actor:scope.actor,club:scope.club,member:scope.member,backend:value.backend,id:value.id,expected:value.expected as string|null};
}
export function portraitBlob(jpeg:string):Blob {
 if(typeof jpeg!=='string'||jpeg.length>174764||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg)||jpeg.length%4)throw Error('PORTRAIT_JPEG');
 const raw=atob(jpeg);if(raw.length<4||raw.length>131072||btoa(raw)!==jpeg)throw Error('PORTRAIT_JPEG');
 return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'image/jpeg'});
}
export async function portraitBase64(blob:Blob):Promise<string> {
 if(blob.type!=='image/jpeg'||blob.size<4||blob.size>131072)throw Error('PORTRAIT_JPEG');
 const bytes=new Uint8Array(await blob.arrayBuffer());let raw='';
 for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));
 const jpeg=btoa(raw);portraitBlob(jpeg);return jpeg;
}
export function readPortraitJournal(store:Store,scope:Scope):PortraitJournal|null {
 const raw=store.getItem(portraitKey(scope));if(raw===null)return null;const row:unknown=JSON.parse(raw);
 if(!object(row)||Object.keys(row).length!==2||!['pending','settled','cancelled'].includes(String(row.state)))throw Error('PORTRAIT_JOURNAL');
 const ref=reference(row.intent,scope);if(!object(row.intent))throw Error('PORTRAIT_JOURNAL');
 if(row.state==='settled'||row.state==='cancelled'){
  if(Object.keys(row.intent).length!==6)throw Error('PORTRAIT_JOURNAL');return {state:row.state,intent:ref};
 }
 if(Object.keys(row.intent).length!==7||typeof row.intent.jpeg!=='string')throw Error('PORTRAIT_JOURNAL');
 portraitBlob(row.intent.jpeg);return {state:'pending',intent:{...ref,jpeg:row.intent.jpeg}};
}
function write(store:Store,scope:Scope,row:PortraitJournal):void {
 const key=portraitKey(scope),raw=canonicalVoiceJson(row);store.setItem(key,raw);
 if(store.getItem(key)!==raw)throw Error('PORTRAIT_STORAGE');
}
/** Caller holds this exact portraitKey Web Lock for the entire mutation. */
export function persistPortraitIntent(store:Store,value:PortraitIntent):void {
 reference(value,value);portraitBlob(value.jpeg);const prior=readPortraitJournal(store,value);
 if(prior?.state==='pending'&&canonicalVoiceJson(prior.intent)!==canonicalVoiceJson(value))throw Error('PORTRAIT_UNRESOLVED');
 if(prior&&prior.state!=='pending'&&prior.intent.id===value.id)throw Error('PORTRAIT_SETTLED');
 write(store,value,{state:'pending',intent:value});
}
export function validatePortraitReceipt(intent:PortraitReference,packet:unknown):PortraitReceipt|null {
 try{reference(intent,intent);}catch{return null;}
 if(!object(packet)||packet.id!==intent.id||packet.actor_id!==intent.actor||packet.club_id!==intent.club||packet.member_id!==intent.member
  ||packet.replaces!==intent.expected||!['published','prepared','cancelled'].includes(String(packet.state))||!date(packet.expires_at)
  ||typeof packet.is_current!=='boolean'||!nullableUuid(packet.current_version)||typeof packet.can_retry!=='boolean')return null;
 if(packet.state==='published'){
  if(!date(packet.published_at)||packet.cancelled_at!=null||packet.can_retry||packet.is_current!==(packet.current_version===intent.id)
   ||packet.url!==intent.backend+'/storage/v1/object/public/club-player-portraits/'+intent.id+'.jpg')return null;
 }else{
  if(packet.published_at!==null||packet.url!==null||packet.is_current||packet.current_version===intent.id)return null;
  if(packet.state==='cancelled'){
   if(!date(packet.cancelled_at)||packet.can_retry)return null;
  }else if(packet.cancelled_at!=null||packet.can_retry&&packet.current_version!==intent.expected)return null;
 }
 return packet as unknown as PortraitReceipt;
}
export function settlePortraitIntent(store:Store,value:PortraitReference,packet:unknown):void {
 const receipt=validatePortraitReceipt(value,packet),prior=readPortraitJournal(store,value);
 if(!receipt||!['published','cancelled'].includes(receipt.state)||!prior||canonicalVoiceJson(reference(prior.intent,value))!==canonicalVoiceJson(reference(value,value)))throw Error('PORTRAIT_UNCONFIRMED');
 write(store,value,{state:receipt.state==='cancelled'?'cancelled':'settled',intent:reference(value,value)});
}
