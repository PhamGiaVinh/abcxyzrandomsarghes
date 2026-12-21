export type ClubMediaScope = { club_id: string; name: string; can_publish: boolean; can_photos: boolean; can_manage_members: boolean };
export type ClubMediaPost = { id: string; club_id: string; title: string; body: string; media_paths: string[]; published_at: string };
export type ClubMediaIntent = Omit<ClubMediaPost, 'published_at'>;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const record=(x:unknown):x is Record<string,unknown>=>typeof x==='object'&&x!==null&&!Array.isArray(x);
const fail=():never=>{throw new Error('club_media_response_unverified');};
export function parseClubMediaScope(value: unknown): ClubMediaScope[] {
 if(!record(value)||value.version!==1||!Array.isArray(value.clubs))return fail();
 const seen=new Set<string>();
 return value.clubs.map(row=>{
  if(!record(row)||typeof row.club_id!=='string'||!uuid.test(row.club_id)||seen.has(row.club_id)
   ||typeof row.name!=='string'||!row.name.trim()||typeof row.can_publish!=='boolean'||typeof row.can_photos!=='boolean'||typeof row.can_manage_members!=='boolean')return fail();
  seen.add(row.club_id);return row as ClubMediaScope;
 });
}
function parsePost(value:unknown,clubId:string):ClubMediaPost {
 if(!record(value)||typeof value.id!=='string'||!uuid.test(value.id)||value.club_id!==clubId
 ||typeof value.title!=='string'||!value.title.trim()||value.title.length>200||typeof value.body!=='string'||value.body.length>20000
 ||typeof value.published_at!=='string'||!Number.isFinite(Date.parse(value.published_at))||!Array.isArray(value.media_paths)||value.media_paths.length>8)return fail();
 const prefix=clubId+'/'+value.id+'/';
 if(value.media_paths.some(p=>typeof p!=='string'||!p.startsWith(prefix)||!new RegExp('^[a-f0-9-]{36}\\.(jpg|jpeg|png|webp)$').test(p.slice(prefix.length)))||new Set(value.media_paths).size!==value.media_paths.length)return fail();
 return value as ClubMediaPost;
}
export function parseClubMediaFeed(value:unknown,clubId:string):ClubMediaPost[]{
 if(!record(value)||value.version!==1||value.club_id!==clubId||!Array.isArray(value.posts)||value.posts.length>50)return fail();
 const rows=value.posts.map(p=>parsePost(p,clubId));if(new Set(rows.map(p=>p.id)).size!==rows.length)return fail();return rows;
}
export function verifyClubMediaReceipt(value:unknown,intent:ClubMediaIntent):ClubMediaPost {
 const row=parsePost(value,intent.club_id);
 if(row.id!==intent.id||row.title!==intent.title.trim()||row.body!==intent.body.trim()||JSON.stringify(row.media_paths)!==JSON.stringify(intent.media_paths))return fail();
 return row;
}
