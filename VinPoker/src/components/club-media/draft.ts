import {verifyClubMediaReceipt,type ClubMediaIntent} from './contract';
type DraftStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const key=(actorId:string,clubId:string)=>'club-media-publication:v1:'+JSON.stringify([actorId,clubId]);
export function readClubMediaDraft(storage:DraftStorage,actorId:string,clubId:string):ClubMediaIntent|null{
 const value=storage.getItem(key(actorId,clubId));if(value===null)return null;
 try{const row=JSON.parse(value) as ClubMediaIntent;if(row.club_id!==clubId)throw new Error('foreign draft');verifyClubMediaReceipt({...row,title:row.title.trim(),body:row.body.trim(),published_at:'2026-01-01T00:00:00Z'},row);return {id:row.id,club_id:row.club_id,title:row.title,body:row.body,media_paths:row.media_paths};}
 catch{storage.removeItem(key(actorId,clubId));return null;}
}
export function saveClubMediaDraft(storage:DraftStorage,actorId:string,intent:ClubMediaIntent):void{
 const existing=readClubMediaDraft(storage,actorId,intent.club_id);
 if(existing&&JSON.stringify(existing)!==JSON.stringify(intent))throw new Error('unresolved_publication_intent');
 storage.setItem(key(actorId,intent.club_id),JSON.stringify(intent));
}
export function clearClubMediaDraft(storage:DraftStorage,actorId:string,intent:ClubMediaIntent):void{
 if(JSON.stringify(readClubMediaDraft(storage,actorId,intent.club_id))!==JSON.stringify(intent))throw new Error('publication_intent_changed');
 storage.removeItem(key(actorId,intent.club_id));
}
