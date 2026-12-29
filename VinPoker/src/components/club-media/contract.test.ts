import { describe, expect, it } from 'vitest';
import { parseClubMediaScope, parseClubMediaFeed, verifyClubMediaReceipt } from './contract';
const club='59cf0000-0000-4000-8000-000000000011',other='59cf0000-0000-4000-8000-000000000012',id='59cf0000-0000-4000-8000-000000000031';
const scope={version:1,clubs:[{club_id:club,name:'CLB A',can_publish:true,can_photos:true,can_manage_members:false}]};
const post={id,club_id:club,title:'Bài A',body:'Nội dung',media_paths:[],published_at:'2026-11-30T00:00:00Z'};
describe('club Media wire contract',()=>{
 it('accepts explicit current club authority without a global role',()=>expect(parseClubMediaScope(scope)).toEqual(scope.clubs));
 it.each([null,{}, {...scope,version:2},{...scope,clubs:[...scope.clubs,...scope.clubs]},{...scope,clubs:[{...scope.clubs[0],can_publish:'true'}]}])('fails closed for malformed scope %j',x=>expect(()=>parseClubMediaScope(x)).toThrow());
 it('admits only the selected club public feed',()=>{expect(parseClubMediaFeed({version:1,club_id:club,posts:[post]},club)).toEqual([post]);expect(()=>parseClubMediaFeed({version:1,club_id:other,posts:[post]},club)).toThrow();expect(()=>parseClubMediaFeed({version:1,club_id:club,posts:[{...post,club_id:other}]},club)).toThrow();});
 it('rejects duplicate rows and foreign image paths',()=>{expect(()=>parseClubMediaFeed({version:1,club_id:club,posts:[post,post]},club)).toThrow();expect(()=>parseClubMediaFeed({version:1,club_id:club,posts:[{...post,media_paths:[other+'/'+id+'/'+id+'.jpg']}]},club)).toThrow();});
 it('verifies the saved receipt against the exact submitted intent',()=>{expect(verifyClubMediaReceipt(post,{id,club_id:club,title:' Bài A ',body:'Nội dung',media_paths:[]})).toEqual(post);expect(()=>verifyClubMediaReceipt({...post,title:'Changed'},{id,club_id:club,title:'Bài A',body:'Nội dung',media_paths:[]})).toThrow();expect(()=>verifyClubMediaReceipt({...post,id:other},{id,club_id:club,title:'Bài A',body:'Nội dung',media_paths:[]})).toThrow();});
});
