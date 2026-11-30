// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { TournamentPhotosManager } from './TournamentPhotosManager';
import {saveGalleryIntent,readGalleryIntent} from '@/components/club-media/galleryIntent';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 'actor-one' }, session: { access_token: 'local-fixture-one' } },
  photoRead: vi.fn(), rpc: vi.fn(), success: vi.fn(), error: vi.fn(),
  enabled:false, remove:vi.fn(), upload:vi.fn(),
  tours: [
    { id: 'tour-a', club_id: 'club-a', name: 'Tour A', status: 'active' },
    { id: 'tour-b', club_id: 'club-b', name: 'Tour B', status: 'active' },
  ],
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/lib/featureFlags',()=>({isClubMediaPublicationEnabled:()=>mocks.enabled}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => <select aria-label="Giải" value={value} onChange={event => onValueChange(event.target.value)}>{children}</select>,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
  SelectTrigger: () => <option value="">Chọn giải</option>, SelectValue: () => null,
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: (...args:unknown[])=>{const result=mocks.rpc(...args);const query={abortSignal:()=>query,then:(resolve:(x:unknown)=>unknown,reject?:(e:unknown)=>unknown)=>Promise.resolve(result).then(resolve,reject)};return query;},
  storage:{from:()=>({remove:mocks.remove,upload:mocks.upload,getPublicUrl:(path:string)=>({data:{publicUrl:'https://photos.example.test/'+path}})})},
  from: (table: string) => {
    const filters: Record<string, unknown> = {};
    const query = {
      select: () => query, order: () => query, abortSignal: () => query,
      in: (key: string, value: unknown) => { filters[key] = value; return query; },
      eq: (key: string, value: unknown) => { filters[key] = value; return query; },
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(table === 'tournaments' ? { data: mocks.tours, error: null } : mocks.photoRead(filters.tournament_id)).then(resolve, reject),
    };
    return query;
  },
} }));
type Result = { data: unknown[] | null; error: { message: string } | null };
function deferred() { let resolve!: (value: Result) => void; const promise = new Promise<Result>(done => { resolve = done; }); return { promise, resolve }; }
const photo = (id: string, tour: string) => ({ id, tournament_id: tour, photo_url: `https://photos.example.test/${id}.jpg`, storage_path: `${tour}/${id}.jpg`, created_at: '2026-11-27T00:00:00Z' });
const choose = async (tour: string) => { await screen.findByRole('combobox'); fireEvent.change(screen.getByRole('combobox'), { target: { value: tour } }); };
afterEach(() => { cleanup(); vi.useRealTimers(); });
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth = { user: { id: 'actor-one' }, session: { access_token: 'local-fixture-one' } };
  mocks.enabled=false;sessionStorage.clear();mocks.remove.mockResolvedValue({data:[],error:null});
  mocks.tours=[{id:'tour-a',club_id:'club-a',name:'Tour A',status:'active'},{id:'tour-b',club_id:'club-b',name:'Tour B',status:'active'}];
  mocks.rpc.mockResolvedValue({ data: ['club-a', 'club-b'], error: null });
  mocks.photoRead.mockImplementation((tour: string) => ({ data: [photo(tour + '-photo', tour)], error: null }));
});

describe('approved club gallery lifecycle',()=>{
 const club='59cf0000-0000-4000-8000-000000000011',tour='59cf0000-0000-4000-8000-000000000021',id='59cf0000-0000-4000-8000-000000000051',path=tour+'/'+id+'.png';
 const scope={version:1,clubs:[{club_id:club,name:'A',can_publish:false,can_photos:true,can_manage_members:false}]};
 const saved={id,tournament_id:tour,storage_path:path,photo_url:'/storage/v1/object/public/tournament-photos/'+path,created_at:'2026-11-30T00:00:00Z'};
 const setup=()=>{mocks.enabled=true;mocks.tours=[{id:tour,club_id:club,name:'Gallery A',status:'active'}];};
 it('does not union a legacy pending Floor club into the approved-only scope',async()=>{
  setup();mocks.rpc.mockImplementation(async name=>{if(name!=='get_my_club_media_scope_v1')throw new Error('legacy scope must not be called');return {data:{version:1,clubs:[]},error:null};});render(<TournamentPhotosManager/>);
  expect(await screen.findByText(/Bạn chưa được gán CLB/)).toBeVisible();expect(mocks.rpc.mock.calls.map(c=>c[0])).toEqual(['get_my_club_media_scope_v1']);expect(screen.queryByRole('combobox')).toBeNull();
 });
 it('reports unverified scope instead of promising an empty assignment',async()=>{
  setup();mocks.rpc.mockResolvedValue({data:null,error:{message:'offline'}});render(<TournamentPhotosManager/>);expect(await screen.findByRole('alert')).toHaveTextContent('clubMedia.scopeReadError');expect(screen.queryByText(/Bạn chưa được gán CLB/)).toBeNull();
 });
 it('recovers and retries the same unknown photo after remount without another upload',async()=>{
  setup();saveGalleryIntent(sessionStorage,'actor-one',{id,tour,path});mocks.photoRead.mockResolvedValue({data:[],error:null});mocks.rpc.mockImplementation(async name=>{if(name==='get_my_club_media_scope_v1')return {data:scope,error:null};mocks.photoRead.mockResolvedValue({data:[saved],error:null});return {data:saved,error:null};});render(<TournamentPhotosManager/>);await choose(tour);expect(await screen.findByRole('alert')).toHaveTextContent('clubMedia.photoUnknown');fireEvent.click(screen.getByRole('button',{name:'clubMedia.retry'}));await waitFor(()=>expect(readGalleryIntent(sessionStorage,'actor-one',tour)).toBeNull());expect(mocks.upload).not.toHaveBeenCalled();expect(mocks.rpc).toHaveBeenCalledWith('publish_club_gallery_photo_v1',{p_tournament_id:tour,p_photo_id:id,p_storage_path:path});
 });
 it('keeps other gallery actions available while recovering a capacity-raced intent',async()=>{
  setup();vi.spyOn(window,'confirm').mockReturnValue(true);const pendingId='59cf0000-0000-4000-8000-000000000999',pendingPath=tour+'/'+pendingId+'.png';saveGalleryIntent(sessionStorage,'actor-one',{id:pendingId,tour,path:pendingPath});let capacityFull=true;
  mocks.photoRead.mockResolvedValue({data:[saved],error:null});mocks.remove.mockResolvedValue({data:[{name:path}],error:null});mocks.rpc.mockImplementation(async(name,args)=>{if(name==='get_my_club_media_scope_v1')return {data:scope,error:null};if(name==='remove_club_gallery_photo_v1'){capacityFull=false;mocks.photoRead.mockResolvedValue({data:[],error:null});return {data:{id,tournament_id:tour,storage_path:path,removed:true},error:null};}return capacityFull?{data:null,error:{code:'22023',message:'gallery capacity reached'}}:{data:{...saved,id:pendingId,storage_path:pendingPath,photo_url:'/storage/v1/object/public/tournament-photos/'+pendingPath},error:null};});
  render(<TournamentPhotosManager/>);await choose(tour);fireEvent.click(await screen.findByRole('button',{name:'clubMedia.retry'}));await waitFor(()=>expect(mocks.error).toHaveBeenCalledWith('clubMedia.photoUnknown'));
  const remove=screen.getByRole('button',{name:'clubMedia.removePhoto'});expect(remove).toBeEnabled();fireEvent.click(remove);await waitFor(()=>expect(mocks.success).toHaveBeenCalledWith('clubMedia.photoRemoved'));fireEvent.click(screen.getByRole('button',{name:'clubMedia.retry'}));await waitFor(()=>expect(readGalleryIntent(sessionStorage,'actor-one',tour)).toBeNull());const attempts=mocks.rpc.mock.calls.filter(c=>c[0]==='publish_club_gallery_photo_v1');expect(attempts).toHaveLength(2);expect(attempts[0][1]).toEqual(attempts[1][1]);
 });
 it.each([false,true])('verifies the exact file deletion receipt: %s',async verified=>{
  setup();vi.spyOn(window,'confirm').mockReturnValue(true);mocks.photoRead.mockResolvedValue({data:[saved],error:null});mocks.remove.mockResolvedValue({data:verified?[{name:path}]:[],error:null});mocks.rpc.mockImplementation(async name=>name==='get_my_club_media_scope_v1'?{data:scope,error:null}:{data:{id,tournament_id:tour,storage_path:path,removed:true},error:null});render(<TournamentPhotosManager/>);await choose(tour);fireEvent.click(await screen.findByRole('button',{name:'clubMedia.removePhoto'}));
  if(verified)await waitFor(()=>expect(mocks.success).toHaveBeenCalledWith('clubMedia.photoRemoved'));else{await waitFor(()=>expect(mocks.error).toHaveBeenCalledWith('clubMedia.fileCleanupPending'));expect(mocks.success).not.toHaveBeenCalled();}
 });
});

describe('tournament photo read context', () => {
  it('ignores a late A photo response after choosing B', async () => {
    const a = deferred(); mocks.photoRead.mockImplementation((tour: string) => tour === 'tour-a' ? a.promise : { data: [photo('b-photo', 'tour-b')], error: null });
    render(<TournamentPhotosManager />); await choose('tour-a');
    await waitFor(() => expect(mocks.photoRead).toHaveBeenCalledWith('tour-a'));
    await choose('tour-b'); await waitFor(() => expect(document.querySelector('img')?.getAttribute('src')).toContain('b-photo'));
    await act(async () => a.resolve({ data: [photo('a-late', 'tour-a')], error: null }));
    expect(document.querySelector('img')?.getAttribute('src')).toContain('b-photo');
  });
  it('shows a B read error as unknown, preserving no stale A gallery', async () => {
    mocks.photoRead.mockImplementation((tour: string) => tour === 'tour-a' ? { data: [photo('a-photo', tour)], error: null } : { data: null, error: { message: 'fixture read failure' } });
    render(<TournamentPhotosManager />); await choose('tour-a'); await waitFor(() => expect(document.querySelector('img')).toBeTruthy());
    await choose('tour-b');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh'));
    expect(document.querySelector('img')).toBeNull(); expect(screen.queryByText(/Chưa có ảnh/)).toBeNull();
  });
  it('clears selected photos immediately when the actor changes', async () => {
    const view = render(<TournamentPhotosManager />); await choose('tour-a'); await waitFor(() => expect(document.querySelector('img')).toBeTruthy());
    mocks.auth = { user: { id: 'actor-two' }, session: { access_token: 'local-fixture-two' } }; view.rerender(<TournamentPhotosManager />);
    expect(document.querySelector('img')).toBeNull(); expect(screen.queryByText(/Tour A ·/)).toBeNull();
  });
  it('contains rejected photo reads as an explicit retryable error', async () => {
    mocks.photoRead.mockRejectedValue(new TypeError('fixture unavailable'));
    render(<TournamentPhotosManager />); await choose('tour-b');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh'));
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeVisible();
  });
  it('removes old photos and disables upload while the next tour is unverified', async () => {
    const pending = deferred(); mocks.photoRead.mockImplementation((tour: string) => tour === 'tour-b' ? pending.promise : { data: [photo('a-photo', tour)], error: null });
    render(<TournamentPhotosManager />); await choose('tour-a'); await waitFor(() => expect(document.querySelector('img')).toBeTruthy());
    await choose('tour-b');
    expect(document.querySelector('img')).toBeNull(); expect(document.querySelector('input[type=file]')).toBeDisabled();
    await act(async () => pending.resolve({ data: [], error: null }));
    await waitFor(() => expect(document.querySelector('input[type=file]')).not.toBeDisabled());
    expect(screen.getByText(/Chưa có ảnh/)).toBeVisible();
  });
  it('rejects a response containing photos for another tournament', async () => {
    mocks.photoRead.mockResolvedValue({ data: [photo('a-foreign', 'tour-a')], error: null });
    render(<TournamentPhotosManager />); await choose('tour-b');
    await waitFor(() => expect(screen.getByRole('alert')).toBeVisible()); expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('input[type=file]')).toBeDisabled();
  });
  it('allows retry to publish only the current tour after an error', async () => {
    mocks.photoRead.mockResolvedValueOnce({ data: null, error: { message: 'fixture failure' } }).mockResolvedValue({ data: [photo('b-retry', 'tour-b')], error: null });
    render(<TournamentPhotosManager />); await choose('tour-b');
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(document.querySelector('img')?.getAttribute('src')).toContain('b-retry'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('clears a previous session even for the same actor', async () => {
    const view = render(<TournamentPhotosManager />); await choose('tour-a'); await waitFor(() => expect(document.querySelector('img')).toBeTruthy());
    mocks.auth = { ...mocks.auth, session: { access_token: 'local-fixture-refresh' } }; view.rerender(<TournamentPhotosManager />);
    expect(document.querySelector('img')).toBeNull();
  });
  it('bounds a hung photo read and aborts delivery of its late result', async () => {
    const pending = deferred(); mocks.photoRead.mockReturnValue(pending.promise);
    render(<TournamentPhotosManager />); await choose('tour-b'); await waitFor(() => expect(mocks.photoRead).toHaveBeenCalled());
    vi.useFakeTimers();
    // The observer timer was created with real timers; restart this read under the controlled clock.
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'tour-a' } });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10001); });
    expect(screen.getByRole('alert')).toBeVisible();
    await act(async () => pending.resolve({ data: [photo('a-late', 'tour-a')], error: null }));
    expect(document.querySelector('img')).toBeNull();
  });
});
