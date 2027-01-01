import {beforeEach,describe,expect,it} from 'vitest';
import {readClubMediaDraft,saveClubMediaDraft,clearClubMediaDraft} from './draft';
const club='59cf0000-0000-4000-8000-000000000011',id='59cf0000-0000-4000-8000-000000000031';
const intent={id,club_id:club,title:'Bài A',body:'Nội dung',media_paths:[]};
beforeEach(()=>sessionStorage.clear());
describe('club publication recovery',()=>{
 it('survives a remount in the same tab for the same actor and club',()=>{saveClubMediaDraft(sessionStorage,'actor',intent);expect(readClubMediaDraft(sessionStorage,'actor',club)).toEqual(intent);});
 it('does not recover another actor or club',()=>{saveClubMediaDraft(sessionStorage,'actor',intent);expect(readClubMediaDraft(sessionStorage,'other',club)).toBeNull();expect(readClubMediaDraft(sessionStorage,'actor','59cf0000-0000-4000-8000-000000000012')).toBeNull();});
 it('refuses to replace an unresolved request with a different ID',()=>{saveClubMediaDraft(sessionStorage,'actor',intent);expect(()=>saveClubMediaDraft(sessionStorage,'actor',{...intent,id:club})).toThrow();expect(readClubMediaDraft(sessionStorage,'actor',club)).toEqual(intent);});
 it('clears only the exact request after a verified receipt',()=>{saveClubMediaDraft(sessionStorage,'actor',intent);expect(()=>clearClubMediaDraft(sessionStorage,'actor',{...intent,id:club})).toThrow();clearClubMediaDraft(sessionStorage,'actor',intent);expect(readClubMediaDraft(sessionStorage,'actor',club)).toBeNull();});
 it('does not send a malformed cached intent',()=>{saveClubMediaDraft(sessionStorage,'actor',intent);const key=sessionStorage.key(0)!;sessionStorage.setItem(key,JSON.stringify({...intent,club_id:'foreign'}));expect(readClubMediaDraft(sessionStorage,'actor',club)).toBeNull();});
});
