import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {PhotosPanel} from './PhotosPanel';
const m=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/lib/featureFlags',()=>({isClubMediaPublicationEnabled:()=>true}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,fallback?:string)=>fallback??key})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{storage:{from:()=>({getPublicUrl:(p:string)=>({data:{publicUrl:'https://image.example.test/'+p}})})},from:()=>{let tour='';const q={select:()=>q,eq:(_k:string,v:string)=>{tour=v;return q;},order:()=>q,limit:()=>q,abortSignal:()=>q,then:(r:(x:unknown)=>unknown,j:(e:unknown)=>unknown)=>Promise.resolve(m.read(tour)).then(r,j)};return q;}}}));
const a='59cf0000-0000-4000-8000-000000000021',b='59cf0000-0000-4000-8000-000000000022',id='59cf0000-0000-4000-8000-000000000051';
const row=(tour:string)=>({id,tournament_id:tour,storage_path:tour+'/'+id+'.png',photo_url:'/storage/v1/object/public/tournament-photos/'+tour+'/'+id+'.png'});
beforeEach(()=>{m.read.mockReset();m.read.mockResolvedValue({data:[],error:null});});afterEach(()=>{cleanup();vi.useRealTimers();});
describe('public club gallery availability',()=>{
 it('reserves empty for a verified empty list',async()=>{render(<PhotosPanel tournamentId={a}/>);expect(await screen.findByText('Chưa có ảnh')).toBeVisible();expect(screen.queryByRole('alert')).toBeNull();});
 it('reports failed reads and supports retry without claiming empty',async()=>{m.read.mockResolvedValueOnce({data:null,error:{message:'network'}}).mockResolvedValue({data:[row(a)],error:null});render(<PhotosPanel tournamentId={a}/>);await screen.findByRole('alert');expect(screen.queryByText('Chưa có ảnh')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'clubMedia.readRetry'}));expect(await screen.findByRole('img',{name:'Ảnh giải đấu'})).toHaveAttribute('src',expect.stringContaining(a));});
 it('rejects a foreign tournament row',async()=>{m.read.mockResolvedValue({data:[row(b)],error:null});render(<PhotosPanel tournamentId={a}/>);expect(await screen.findByRole('alert')).toBeVisible();expect(screen.queryByRole('img')).toBeNull();});
 it('contains rejected transport promises',async()=>{m.read.mockRejectedValue(new TypeError('offline'));render(<PhotosPanel tournamentId={a}/>);expect(await screen.findByRole('alert')).toBeVisible();});
 it('clears the old tour and ignores its late response',async()=>{let resolve!:(v:unknown)=>void;m.read.mockImplementation(tour=>tour===a?new Promise(r=>resolve=r):{data:[row(b)],error:null});const view=render(<PhotosPanel tournamentId={a}/>);await act(async()=>{});view.rerender(<PhotosPanel tournamentId={b}/>);await screen.findByRole('img');await act(async()=>resolve({data:[row(a)],error:null}));expect(screen.getByRole('img')).toHaveAttribute('src',expect.stringContaining(b));});
 it('bounds a hung read as unknown',async()=>{vi.useFakeTimers();m.read.mockReturnValue(new Promise(()=>{}));render(<PhotosPanel tournamentId={a}/>);await act(async()=>vi.advanceTimersByTimeAsync(10001));expect(screen.getByRole('alert')).toBeVisible();expect(screen.queryByText('Chưa có ảnh')).toBeNull();});
});
