import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),packet:null as unknown,actor:'actor-a',session:{access_token:'actor-a'}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:f.session,loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(name:string,args:unknown)=>{const q={setHeader:()=>q,abortSignal:()=>q,then:(r:(v:unknown)=>unknown,j:(e:unknown)=>unknown)=>f.rpc(name,args).then(r,j)};return q;}}}));
vi.mock('@/components/cashier/CardIssuanceActions',()=>({default:({member,onReceipt,canCreate}:{member:unknown;canCreate:boolean;onReceipt:(r:unknown,p:boolean)=>void})=><button disabled={!member||!canCreate} onClick={()=>onReceipt(f.packet,true)}>TEST record card</button>}));
vi.mock('./ReceptionCardPrintPanel',()=>({default:()=> <p>TEST explicit print panel</p>}));
import ReceptionMemberCardPanel from './ReceptionMemberCardPanel';
const member='00000000-0000-4000-8000-000000000001',profile={club_id:'club',member_id:member,full_name:'TEST Guest',phone:null,cccd:null,member_card_id:'CARD',player_user_id:null,version:'a'.repeat(32)},onCurrent=vi.fn(),onUnavailable=vi.fn();
const view=()=> <ReceptionMemberCardPanel clubId="club" memberId={member} onCurrent={onCurrent} onUnavailable={onUnavailable}/>;
beforeEach(()=>{f.actor='actor-a';f.session={access_token:'actor-a'};f.rpc.mockReset();onCurrent.mockReset();onUnavailable.mockReset();f.rpc.mockResolvedValue({data:profile,error:null});f.packet={id:crypto.randomUUID(),actor_id:'actor-a',request_id:crypto.randomUUID(),club_id:'club',state:'print_requested',reissue_code:'R-TEST',created_at:'2026-12-06T00:00:00Z',reason:'TEST',member:{id:member,club_id:'club',full_name:'TEST Guest',member_card_id:'CARD',player_user_id:null}};});
it('reads exact selected profile only after opening and requires a reason before recording',async()=>{
 render(view());expect(f.rpc).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Cấp lại thẻ'}));await screen.findByDisplayValue('CARD');expect(f.rpc).toHaveBeenCalledWith('get_reception_member_profile_v1',{p_club_id:'club',p_member_id:member});expect(screen.getByRole('button',{name:'TEST record card'})).toBeDisabled();fireEvent.change(screen.getByLabelText('Lý do cấp lại thẻ'),{target:{value:'TEST lost card'}});expect(screen.getByRole('button',{name:'TEST record card'})).toBeEnabled();
});
it('reloads current profile after a matching receipt and exposes a separate explicit print action',async()=>{
 render(view());fireEvent.click(screen.getByRole('button',{name:'Cấp lại thẻ'}));await screen.findByDisplayValue('CARD');fireEvent.change(screen.getByLabelText('Lý do cấp lại thẻ'),{target:{value:'TEST lost card'}});fireEvent.click(screen.getByRole('button',{name:'TEST record card'}));await screen.findByText('TEST explicit print panel');expect(f.rpc).toHaveBeenCalledTimes(2);expect(onCurrent).toHaveBeenCalledWith(profile);
});
it('rejects another selected member receipt before publishing or printing',async()=>{
 (f.packet as {member:{id:string}}).member.id=crypto.randomUUID();render(view());fireEvent.click(screen.getByRole('button',{name:'Cấp lại thẻ'}));await screen.findByDisplayValue('CARD');fireEvent.change(screen.getByLabelText('Lý do cấp lại thẻ'),{target:{value:'TEST lost card'}});fireEvent.click(screen.getByRole('button',{name:'TEST record card'}));await screen.findByRole('alert');expect(screen.queryByText('TEST explicit print panel')).toBeNull();expect(onCurrent).not.toHaveBeenCalled();expect(f.rpc).toHaveBeenCalledTimes(1);
});
it('removes profile and calls scope eviction when its current authority is denied',async()=>{
 f.rpc.mockResolvedValue({data:null,error:{code:'PT403'}});render(view());fireEvent.click(screen.getByRole('button',{name:'Cấp lại thẻ'}));await waitFor(()=>expect(onUnavailable).toHaveBeenCalled());expect(screen.queryByRole('button',{name:'TEST record card'})).toBeNull();
});
it('replaces the current receipt with the selected historical receipt instead of showing two print panels',async()=>{
 const id=crypto.randomUUID(),historical={...(f.packet as object),id,actor_id:crypto.randomUUID(),reissue_code:'R-'+id};f.rpc.mockImplementation(async(name:string)=>({data:name==='list_reception_member_card_history_v1'?{club_id:'club',member_id:member,events:[historical],has_more:false,next_cursor:null}:profile,error:null}));
 render(view());fireEvent.click(screen.getByRole('button',{name:'Cấp lại thẻ'}));await screen.findByDisplayValue('CARD');fireEvent.change(screen.getByLabelText('Lý do cấp lại thẻ'),{target:{value:'TEST lost card'}});fireEvent.click(screen.getByRole('button',{name:'TEST record card'}));await screen.findByText('TEST explicit print panel');fireEvent.click(screen.getByRole('button',{name:'Lịch sử thẻ của khách'}));await screen.findByText(historical.reissue_code);fireEvent.click(screen.getByRole('button',{name:'Chọn chứng từ để in'}));await waitFor(()=>expect(screen.getAllByText('TEST explicit print panel')).toHaveLength(1));
});
