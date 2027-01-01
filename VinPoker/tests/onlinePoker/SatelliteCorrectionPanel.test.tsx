import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {SatelliteCorrectionPanel} from '@/components/cashier/SatelliteCorrectionPanel';
const h=vi.hoisted(()=>({client:{},queue:vi.fn(),begin:vi.fn(),resume:vi.fn(),retire:vi.fn(),outcome:null as unknown,pending:false}));
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>h.client}));
vi.mock('@/lib/onlinePoker/tournamentCorrection',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentCorrection')>(),readCorrectionQueue:(...args:unknown[])=>h.queue(...args)}));
vi.mock('@/lib/onlinePoker/useTournamentCorrection',()=>({useTournamentCorrection:()=>({journal:{intent:h.pending?{operation:'request',expected:{targetTournamentId:'11111111-1111-4111-8111-111111111111',recipientPlayerId:'11111111-1111-4111-8111-111111111111',recipientName:'Recipient',targetName:'Target'}}:null,failed:false,raw:null},busy:false,issue:'',outcome:h.outcome,begin:h.begin,resume:h.resume,retire:h.retire})}));
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',backend='https://test.example',subject={ticketId:id,targetTournamentId:id,entryId:id,recipientPlayerId:id,recipientName:'Recipient',targetName:'Target',entryPriceVnd:'100000',buyInVnd:'100000',feeVnd:'0'};
const row={correctionRequestId:id,ticketId:id,reason:'Original Cashier explanation',requestedBy:id,requesterName:'Cashier',requestedAt:'2026-12-03T00:00:00Z',sourceTournamentId:id,sourceName:'Source',targetTournamentId:id,targetName:'Target',recipientPlayerId:id,recipientName:'Recipient',entryId:id,entryNumber:1,entryPriceVnd:'100000',buyInVnd:'100000',feeVnd:'0',receivedSeat:false,blockedByParticipation:false,status:'held',reversalRequestId:null};
const queue=(owner=false,played=false)=>({version:1,actorId:id,clubId:id,canApprove:owner,offset:0,total:'1',items:[{...row,receivedSeat:played,blockedByParticipation:played}]});
const mount=(tour=id)=>render(<SatelliteCorrectionPanel backend={backend} actorId={id} clubId={id} activeTournamentId={tour} subject={subject} onSelectTournament={vi.fn()} onSettled={vi.fn()}/>);
beforeEach(()=>{h.outcome=null;h.pending=false;h.queue.mockReset().mockResolvedValue(queue());h.begin.mockReset().mockResolvedValue(undefined);h.resume.mockReset();h.retire.mockReset();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});});afterEach(cleanup);
describe('Cashier correction and explicit owner review',()=>{
 it('waits for the initial counter tournament before enabling an original-proof recovery',async()=>{
  h.pending=true;render(<SatelliteCorrectionPanel backend={backend} actorId={id} clubId={id} activeTournamentId={null} subject={subject} onSelectTournament={vi.fn()} onSettled={vi.fn()}/>);await screen.findByText('Yêu cầu điều chỉnh của tôi');expect(screen.getByRole('button',{name:'Kiểm tra yêu cầu điều chỉnh đã lưu'})).toBeDisabled();expect(h.resume).not.toHaveBeenCalled();
 });
 it('requires an explicit reason before sending a held request and offers no Cashier approval',async()=>{
  mount();await screen.findByText('Yêu cầu điều chỉnh của tôi');expect(screen.queryByRole('button',{name:'Xem và duyệt đảo vé chưa dùng'})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Yêu cầu điều chỉnh vé này'}));const submit=screen.getByRole('button',{name:'Gửi yêu cầu để owner xem xét'});expect(submit).toBeDisabled();fireEvent.change(screen.getByLabelText('Lý do yêu cầu điều chỉnh'),{target:{value:'Explicit correction reason'}});fireEvent.click(submit);expect(h.begin).toHaveBeenCalledWith('request',expect.objectContaining({subject,correctionRequestId:null}),'Explicit correction reason');
 });
 it('keeps received-seat requests visible to owner without offering a reversal',async()=>{
  h.queue.mockResolvedValue(queue(true,true));mount();await screen.findByText('Yêu cầu điều chỉnh của CLB');expect(screen.getByText('Original Cashier explanation')).toBeVisible();expect(screen.getByText(/Đã ghi nhận tham dự/)).toBeVisible();expect(screen.queryByRole('button',{name:'Xem và duyệt đảo vé chưa dùng'})).toBeNull();expect(h.begin).not.toHaveBeenCalled();
 });
 it('requires both the owner reason and an explicit unused-voucher confirmation before approval',async()=>{
  h.queue.mockResolvedValue(queue(true));mount();fireEvent.click(await screen.findByRole('button',{name:'Xem và duyệt đảo vé chưa dùng'}));const submit=screen.getByRole('button',{name:'Owner xác nhận đảo vé chưa sử dụng'});expect(submit).toBeDisabled();fireEvent.change(screen.getByLabelText('Lý do owner duyệt đảo vé'),{target:{value:'Owner checked exact unused voucher'}});expect(submit).toBeDisabled();fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(submit);expect(h.begin).toHaveBeenCalledWith('approve',expect.objectContaining({correctionRequestId:id,canApprove:true,blockedByParticipation:false}),'Owner checked exact unused voucher');
 });
 it('requires selecting the target counter tournament before approval',async()=>{
  h.queue.mockResolvedValue(queue(true));mount(other);await screen.findByText('Yêu cầu điều chỉnh của CLB');expect(screen.queryByRole('button',{name:'Xem và duyệt đảo vé chưa dùng'})).toBeNull();expect(screen.getByRole('button',{name:'Chọn giải đích để xử lý'})).toBeEnabled();expect(h.begin).not.toHaveBeenCalled();
 });
 it('keeps the owner confirmation only for the same verified reversal after a queue refresh',async()=>{
  const updated={...queue(true),items:[{...row,status:'reversed',reversalRequestId:other}]};
  h.queue.mockResolvedValue(updated);
  const panel=(tour:string)=><SatelliteCorrectionPanel backend={backend} actorId={id} clubId={id} activeTournamentId={tour} subject={subject} onSelectTournament={vi.fn()} onSettled={vi.fn()}/>;
  const view=render(panel(id));
  await screen.findByText(/Đã đảo vé/);
  h.outcome={proof:{kind:'confirmed',originalReceipt:{status:'reversed',requestId:other}},intent:{requestId:other,expected:subject}};
  view.rerender(panel(id));
  h.outcome=null;
  view.rerender(panel(id));
  expect(screen.getByText(/Đã xác minh đảo vé chưa dùng/)).toBeVisible();
  h.queue.mockResolvedValue({...updated,items:[{...updated.items[0],reversalRequestId:id}]});
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra yêu cầu điều chỉnh'}));
  await screen.findByText(/Đã đảo vé/);
  expect(screen.queryByText(/Đã xác minh đảo vé chưa dùng/)).toBeNull();
  h.queue.mockResolvedValue(updated);
  view.rerender(panel(other));
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra yêu cầu điều chỉnh'}));
  await screen.findByText(/Đã đảo vé/);
  expect(screen.queryByText(/Đã xác minh đảo vé chưa dùng/)).toBeNull();
 });
});
