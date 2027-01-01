import type {ClubMediaScope} from './contract';
export type GalleryIntent={id:string;tour:string;path:string};
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const uuid='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const key=(actor:string,tour:string)=>'club-gallery-publication:v1:'+JSON.stringify([actor,tour]);
function valid(value:unknown,tour:string):value is GalleryIntent{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;const r=value as Record<string,unknown>;
 return new RegExp('^'+uuid+'$').test(tour)&&r.tour===tour&&typeof r.id==='string'&&new RegExp('^'+uuid+'$').test(r.id)&&typeof r.path==='string'&&r.path.startsWith(tour+'/')&&new RegExp('^'+uuid+'\\.(jpg|jpeg|png|webp)$').test(r.path.slice(tour.length+1));
}
export function readGalleryIntent(store:Store,actor:string,tour:string):GalleryIntent|null{
 const raw=store.getItem(key(actor,tour));if(raw===null)return null;
 try{const x:unknown=JSON.parse(raw);if(valid(x,tour))return {id:x.id,tour:x.tour,path:x.path};}catch{/* Invalid cached JSON is removed below. */}
 store.removeItem(key(actor,tour));return null;
}
export function saveGalleryIntent(store:Store,actor:string,intent:GalleryIntent):void{
 if(!valid(intent,intent.tour))throw new Error('invalid_gallery_intent');const old=readGalleryIntent(store,actor,intent.tour);
 if(old&&(old.id!==intent.id||old.path!==intent.path))throw new Error('unresolved_gallery_intent');store.setItem(key(actor,intent.tour),JSON.stringify(intent));
}
export function clearGalleryIntent(store:Store,actor:string,intent:GalleryIntent):void{
 const old=readGalleryIntent(store,actor,intent.tour);
 if(!old||old.id!==intent.id||old.path!==intent.path)throw new Error('gallery_intent_changed');store.removeItem(key(actor,intent.tour));
}
export const photoClubIds=(scope:ClubMediaScope[])=>scope.filter(c=>c.can_photos).map(c=>c.club_id);
export function verifiedStorageRemoval(value:unknown,path:string):boolean{
 return Boolean(Array.isArray(value)&&value.length===1&&value[0]&&typeof value[0]==='object'&&value[0].name===path);
}
