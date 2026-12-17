import {beforeEach,describe,expect,it} from 'vitest';
import {readGalleryIntent,saveGalleryIntent,clearGalleryIntent,photoClubIds,verifiedStorageRemoval} from './galleryIntent';
const tour='59cf0000-0000-4000-8000-000000000021',id='59cf0000-0000-4000-8000-000000000051';const intent={tour,id,path:tour+'/'+id+'.png'};
beforeEach(()=>sessionStorage.clear());
describe('gallery publication and deletion receipts',()=>{
 it('recovers the same pending photo after remount and separates actors/tours',()=>{saveGalleryIntent(sessionStorage,'a',intent);expect(readGalleryIntent(sessionStorage,'a',tour)).toEqual(intent);expect(readGalleryIntent(sessionStorage,'b',tour)).toBeNull();expect(readGalleryIntent(sessionStorage,'a',id)).toBeNull();});
 it('does not replace or clear a different unresolved photo',()=>{saveGalleryIntent(sessionStorage,'a',intent);expect(()=>saveGalleryIntent(sessionStorage,'a',{...intent,id:tour})).toThrow();expect(()=>clearGalleryIntent(sessionStorage,'a',{...intent,id:tour})).toThrow();clearGalleryIntent(sessionStorage,'a',intent);expect(readGalleryIntent(sessionStorage,'a',tour)).toBeNull();});
 it('rejects a cached foreign or seat-avatar path',()=>{expect(()=>saveGalleryIntent(sessionStorage,'a',{...intent,path:tour+'/seat-avatars/'+id+'.png'})).toThrow();});
 it('uses only explicit approved photo scope, not a legacy Floor list',()=>{expect(photoClubIds([])).toEqual([]);expect(photoClubIds([{club_id:tour,name:'A',can_publish:false,can_photos:true,can_manage_members:false},{club_id:id,name:'B',can_publish:false,can_photos:false,can_manage_members:false}])).toEqual([tour]);});
 it.each([null,[],[{name:'foreign.png'}],[{name:intent.path},{name:'other'}]])('does not call an unverified Storage result success: %j',x=>expect(verifiedStorageRemoval(x,intent.path)).toBe(false));
 it('admits only one exact Storage removal receipt',()=>expect(verifiedStorageRemoval([{name:intent.path}],intent.path)).toBe(true));
});
