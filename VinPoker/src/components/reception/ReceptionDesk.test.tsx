import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({rpc:vi.fn(),actor:'reception-a'}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:f.rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:f.actor},session:{access_token:f.actor},loading:false})}));
vi.mock('@/components/cashier/MemberHandoffPanel',()=>({default:({clubId,memberId}:{clubId:string;memberId:string})=><p>handoff:{clubId}:{memberId}</p>}));
import ReceptionDesk from './ReceptionDesk';
const clubs=[{club_id:'a',club_name:'CLB A',can_manage_staff:false},{club_id:'b',club_name:'CLB B',can_manage_staff:false}];
const hit={id:'m1',club_id:'a',full_name:'TEST Guest',member_card_id:'CARD-1',phone:'090TEST',cccd:'CCCD-TEST',avatar_url:'/linked.jpg'};
async function search(){await screen.findByRole('combobox');await act(async()=>{fireEvent.change(screen.getByLabelText('Tìm khách'),{target:{value:'TEST'}});fireEvent.click(screen.getByRole('button',{name:'Tìm khách'}));});}
describe('reception desk scoped reads',()=>{
 beforeEach(()=>{vi.unstubAllEnvs();f.actor='reception-a';f.rpc.mockReset();f.rpc.mockImplementation(async(name:string)=>({data:name==='reception_club_scope_v1'?clubs:{club_id:'a',hits:[hit],has_more:false},error:null}));});
 it('uses only the reception RPC and exact member identity for handoff',async()=>{
  render(<ReceptionDesk/>);await search();await screen.findByText('CARD-1',{exact:false});
  expect(screen.getByText('CCCD-TEST')).toBeTruthy();expect(screen.getByRole('img')).toHaveAttribute('src','/linked.jpg');
  expect(screen.getByText('handoff:a:m1')).toBeTruthy();expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['reception_club_scope_v1','lookup_reception_members_v1']);
  expect(f.rpc).toHaveBeenLastCalledWith('lookup_reception_members_v1',{p_club_id:'a',p_term:'TEST'});
 });
 it('offers guest photo recovery for the selected exact member when portraits are enabled',async()=>{
  vi.stubEnv('VITE_CLUB_PLAYER_PORTRAITS','true');
  render(<ReceptionDesk/>);await search();await screen.findByText('TEST Guest');
  expect(screen.getByRole('button',{name:'Ảnh hồ sơ khách'})).toBeTruthy();
  expect(f.rpc.mock.calls.map(c=>c[0])).toEqual(['reception_club_scope_v1','lookup_reception_members_v1']);
 });
 it('rejects a member from another club even when the envelope matches',async()=>{
  f.rpc.mockResolvedValueOnce({data:clubs,error:null}).mockResolvedValueOnce({data:{club_id:'a',hits:[{...hit,club_id:'b'}],has_more:false},error:null});
  render(<ReceptionDesk/>);await search();await screen.findByRole('alert');expect(screen.queryByText('TEST Guest')).toBeNull();
 });
 it('discards a late search after changing clubs',async()=>{
  let resolve!:(v:unknown)=>void;f.rpc.mockResolvedValueOnce({data:clubs,error:null}).mockImplementationOnce(()=>new Promise(r=>resolve=r));
  render(<ReceptionDesk/>);await search();await waitFor(()=>expect(f.rpc).toHaveBeenCalledTimes(2));
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'b'}});await act(async()=>resolve({data:{club_id:'a',hits:[hit],has_more:false},error:null}));
  expect(screen.queryByText('TEST Guest')).toBeNull();expect(screen.getByLabelText('Tìm khách')).toHaveValue('');
 });
 it('removes previous customer data immediately when the authenticated actor changes',async()=>{
  const view=render(<ReceptionDesk/>);await search();await screen.findByText('TEST Guest');
  f.actor='reception-b';f.rpc.mockResolvedValueOnce({data:[],error:null});view.rerender(<ReceptionDesk/>);
  expect(screen.queryByText('TEST Guest')).toBeNull();await screen.findByText('Bạn chưa được phân công Lễ tân tại CLB nào.');
 });
 it('does not turn unavailable scope into an empty assignment',async()=>{
  f.rpc.mockResolvedValueOnce({data:null,error:{message:'unavailable'}});render(<ReceptionDesk/>);
  await screen.findByRole('alert');expect(screen.queryByText('Bạn chưa được phân công Lễ tân tại CLB nào.')).toBeNull();
 });
 it('clears previously visible customer details when a later lookup is denied',async()=>{
  render(<ReceptionDesk/>);await search();await screen.findByText('TEST Guest');
  f.rpc.mockResolvedValueOnce({data:null,error:{code:'PT403'}});await search();await screen.findByRole('alert');
  expect(screen.queryByText('CCCD-TEST')).toBeNull();expect(screen.queryByText('handoff:a:m1')).toBeNull();
 });
 it('rejects duplicate member IDs instead of rendering ambiguous handoff targets',async()=>{
  f.rpc.mockResolvedValueOnce({data:clubs,error:null}).mockResolvedValueOnce({data:{club_id:'a',hits:[hit,hit],has_more:false},error:null});
  render(<ReceptionDesk/>);await search();await screen.findByRole('alert');expect(screen.queryByText('TEST Guest')).toBeNull();
 });
});
