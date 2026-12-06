import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),actor:'actor-a',epoch:'token-a'}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.epoch},loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(name:string,args:unknown)=>{const q={setHeader:()=>q,abortSignal:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>f.rpc(name,args).then(r,j)};return q;}}}));
vi.mock('./ReceptionCardPrintPanel',()=>({default:({receipt}:{receipt:{reissue_code:string}})=><p>selected:{receipt.reissue_code}</p>}));
import ReceptionCardHistoryPanel from './ReceptionCardHistoryPanel';
const club=crypto.randomUUID(),member=crypto.randomUUID(),onError=vi.fn(),readCurrent=vi.fn(),onCurrent=vi.fn();
const row=(id=crypto.randomUUID())=>({id,actor_id:crypto.randomUUID(),request_id:crypto.randomUUID(),club_id:club,state:'print_requested',reissue_code:'R-'+id,reason:'TEST history',created_at:'2026-12-06T00:00:00Z',member:{id:member,club_id:club,full_name:'TEST Guest',member_card_id:'CARD',player_user_id:null}});
const page=(events:unknown[],more=false)=>({club_id:club,member_id:member,events,has_more:more,next_cursor:more?{id:(events.at(-1) as {id:string}).id,created_at:'2026-12-06T00:00:00Z'}:null});
const view=()=> <ReceptionCardHistoryPanel clubId={club} memberId={member} readCurrent={readCurrent} onCurrent={onCurrent} onError={onError}/>;
beforeEach(()=>{f.actor='actor-a';f.epoch='token-a';f.rpc.mockReset();onError.mockReset();readCurrent.mockReset();f.rpc.mockResolvedValue({data:page([]),error:null});});
it('loads only on explicit opening and reads all pages with the exact server cursor',async()=>{
 const rows=Array.from({length:30},()=>row()),last=row();f.rpc.mockResolvedValueOnce({data:page(rows,true),error:null}).mockResolvedValueOnce({data:page([last]),error:null});render(view());expect(f.rpc).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByText(rows[0].reissue_code);fireEvent.click(screen.getByRole('button',{name:'Tải thêm lịch sử'}));await screen.findByText(last.reissue_code);expect(f.rpc.mock.calls[1]).toEqual(['list_reception_member_card_history_v1',{p_club_id:club,p_member_id:member,p_before_created_at:'2026-12-06T00:00:00Z',p_before_id:rows[29].id}]);expect(screen.getAllByRole('button',{name:'Chọn chứng từ để in'})).toHaveLength(31);expect(readCurrent).not.toHaveBeenCalled();
});
it('does not turn an unavailable history read into verified empty history',async()=>{
 f.rpc.mockResolvedValue({data:null,error:{code:'NETWORK'}});render(view());fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByRole('alert');expect(screen.queryByText('Khách chưa có yêu cầu thẻ.')).toBeNull();
});
it('rejects another member receipt even when the envelope matches',async()=>{
 const r=row();r.member.id=crypto.randomUUID();f.rpc.mockResolvedValue({data:page([r]),error:null});render(view());fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByRole('alert');expect(screen.queryByText(r.reissue_code)).toBeNull();
});
it('allows explicit selection of a historical actor receipt and never offers printing for cancellation',async()=>{
 const r=row(),cancelled={id:crypto.randomUUID(),club_id:club,member_id:member,actor_id:crypto.randomUUID(),request_id:crypto.randomUUID(),state:'cancelled',created_at:'2026-12-06T00:00:00Z'};f.rpc.mockResolvedValue({data:page([r,cancelled]),error:null});render(view());fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByText(r.reissue_code);expect(screen.getAllByRole('button',{name:'Chọn chứng từ để in'})).toHaveLength(1);expect(screen.queryByText('selected:'+r.reissue_code)).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Chọn chứng từ để in'}));await screen.findByText('selected:'+r.reissue_code);expect(readCurrent).not.toHaveBeenCalled();
});
it('discards a history response after the authenticated session changes',async()=>{
 let finish!:(v:unknown)=>void;const r=row();f.rpc.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const v=render(view());fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await waitFor(()=>expect(finish).toBeTypeOf('function'));f.epoch='token-b';v.rerender(view());await act(async()=>finish({data:page([r]),error:null}));expect(screen.queryByText(r.reissue_code)).toBeNull();
});
it('rejects a cursor that does not identify the last receipt of its page',async()=>{
 const rows=Array.from({length:30},()=>row()),packet=page(rows,true);packet.next_cursor!.id=crypto.randomUUID();f.rpc.mockResolvedValue({data:packet,error:null});render(view());fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByRole('alert');expect(screen.queryByText(rows[0].reissue_code)).toBeNull();
});
it('keeps the previous page with an error when a subsequent page repeats an existing receipt',async()=>{
 const rows=Array.from({length:30},()=>row());f.rpc.mockResolvedValueOnce({data:page(rows,true),error:null}).mockResolvedValueOnce({data:page([rows[0]]),error:null});render(view());fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByText(rows[0].reissue_code);fireEvent.click(screen.getByRole('button',{name:'Tải thêm lịch sử'}));await screen.findByRole('alert');expect(screen.getAllByRole('button',{name:'Chọn chứng từ để in'})).toHaveLength(30);
});
