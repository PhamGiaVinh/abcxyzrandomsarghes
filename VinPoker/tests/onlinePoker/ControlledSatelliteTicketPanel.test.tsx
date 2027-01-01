import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ControlledSatelliteTicketPanel} from '@/components/cashier/ControlledSatelliteTicketPanel';
const h=vi.hoisted(()=>({client:{rpc:vi.fn(),functions:{invoke:vi.fn()}},verify:vi.fn(),choices:vi.fn(),apply:vi.fn()}));
const queueResponse=(code?:string)=>({abortSignal:async()=>code?{error:{code}}:{data:{version:1,clubId:id,actorId:id,canApprove:false,total:'0',offset:0,items:[]}}});
vi.mock('@/integrations/supabase/SupabaseClientContext',()=>({useSupabaseClient:()=>h.client,useSupabaseBackendScope:()=> 'https://test.example'}));
vi.mock('@/lib/onlinePoker/tournamentTicket',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentTicket')>(),verifyTicket:(...args:unknown[])=>h.verify(...args),readBearerChoices:(...args:unknown[])=>h.choices(...args),applyTicketIntent:(...args:unknown[])=>h.apply(...args)}));
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',code='33333333-3333-4333-8333-333333333333';
const view={version:1,actorId:id,clubId:id,ticketId:id,codeHash:'a'.repeat(64),status:'issued',serial:1,winnerPlayerId:id,winnerName:'Winner',targetTournamentId:id,targetTournamentName:'Target',targetEntryPriceVnd:'100000',targetBuyInVnd:'100000',targetFeeVnd:'0',redeemedForPlayerId:null,effectiveReceipt:null};
const options={version:1,actorId:id,clubId:id,ticketId:id,targetTournamentId:id,query:'',choices:[{playerId:id,displayName:'Winner',entryMode:'fresh',sourceEntryId:null,latestEntryNumber:null,latestEntryStatus:null}]};
beforeEach(()=>{h.client.rpc.mockReset().mockReturnValue(queueResponse());h.verify.mockReset().mockResolvedValue(view);h.choices.mockReset().mockResolvedValue(options);h.apply.mockReset();localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});});
afterEach(cleanup);
const mount=(tour=id,select=vi.fn(),onPermissionDenied=vi.fn())=>render(<ControlledSatelliteTicketPanel scope="test" onPermissionDenied={onPermissionDenied} actorId={id} clubId={id} activeTournamentId={tour} onSelectTournament={select} onSettled={vi.fn()}/>);
const scan=()=>{fireEvent.change(screen.getByLabelText('Mã vé riêng'),{target:{value:code}});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra vé',}));};
describe('Controlled Cashier named ticket selection',()=>{
 it('clears a scanned ticket after a denied queue read but keeps it on transient errors',async()=>{
  const recheck=vi.fn();mount(id,vi.fn(),recheck);scan();await screen.findByRole('radio');
  const refresh=()=>fireEvent.click(screen.getByRole('button',{name:'Kiểm tra yêu cầu điều chỉnh'}));
  h.client.rpc.mockReturnValue(queueResponse('57014'));refresh();
  await screen.findByText(/Chưa xác minh được hàng chờ/);expect(screen.getByRole('radio')).toBeTruthy();
  expect(recheck).not.toHaveBeenCalled();
  h.client.rpc.mockReturnValue(queueResponse('42501'));refresh();
  await screen.findByText(/Không còn quyền xử lý vé/);
  expect(recheck).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('radio')).toBeNull();expect(screen.queryByLabelText('Mã vé riêng')).toBeNull();
  expect(h.apply).not.toHaveBeenCalled();
 });
 it('hides an old verified receipt when the current server read loses authority',async()=>{
  const receipt={status:'redeemed',receiptCode:'R-TEST',entryId:id,buyInVnd:'100000',feeVnd:'0'};h.verify.mockResolvedValueOnce({...view,status:'redeemed',effectiveReceipt:receipt}).mockRejectedValue(Object.assign(Error('role revoked'),{reason:'not_allowed'}));mount();scan();await screen.findByText('Chưa cập nhật được chứng từ hiện tại. Kiểm tra lại kết nối và quyền.');expect(screen.queryByRole('region',{name:'Chứng từ đổi vé'})).toBeNull();expect(h.apply).not.toHaveBeenCalled();
 });
 it('refreshes an already verified ticket receipt after a separate owner reversal',async()=>{
  const receipt={ok:true,status:'redeemed',ticketId:id,sourceTournamentId:id,targetTournamentId:id,winnerPlayerId:id,redeemedForPlayerId:id,registrationId:id,entryId:id,seatId:id,receiptId:id,receiptCode:'R-TEST',sourceDebitVnd:'100000',targetCreditVnd:'100000',buyInVnd:'100000',feeVnd:'0',effectiveRequestId:id,redeemedBy:id,reversalRequestId:null};h.verify.mockResolvedValueOnce({...view,status:'redeemed',redeemedForPlayerId:id,effectiveReceipt:receipt}).mockResolvedValue({...view,status:'reversed',redeemedForPlayerId:id,effectiveReceipt:{...receipt,status:'reversed',reversalRequestId:other}});mount();scan();await waitFor(()=>expect(screen.getByText('Lượt đổi vé đã được đảo; chứng từ gốc được giữ trong lịch sử.')).toBeVisible(),{timeout:3500});expect(h.apply).not.toHaveBeenCalled();
 });
 it('does not start original receipt recovery before the initial counter tournament is known',async()=>{
  localStorage.setItem('vinpoker:ticket-redeem:v1:'+encodeURIComponent('https://test.example')+':'+id+':'+id,JSON.stringify({version:1,actorId:id,backend:'https://test.example',clubId:id,requestId:id,operation:'redeem',payload:{ticketId:id,targetTournamentId:id,codeHash:'a'.repeat(64),redeemedForPlayerId:id,sourceEntryId:null},expected:{winnerPlayerId:id,recipientName:'Winner',targetName:'Target',buyInVnd:'100000',feeVnd:'0',entryPriceVnd:'100000'}}));
  await act(async()=>{render(<ControlledSatelliteTicketPanel scope="test" actorId={id} clubId={id} activeTournamentId={null} onSelectTournament={vi.fn()} onSettled={vi.fn()}/>);});expect(screen.getByRole('button',{name:'Kiểm tra và tiếp tục yêu cầu đã lưu'})).toBeDisabled();expect(h.apply).not.toHaveBeenCalled();
 });
 it('requires explicit recipient and the correct counter tournament before offering dispatch',async()=>{
  const select=vi.fn();mount(other,select);scan();const radio=await screen.findByRole('radio'),submit=screen.getByRole('button',{name:'Xác nhận đổi vé và nhận ghế'});expect(radio).not.toBeChecked();expect(submit).toBeDisabled();fireEvent.click(radio);expect(submit).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Chọn giải đích của vé'}));expect(select).toHaveBeenCalledWith(id);expect(h.apply).not.toHaveBeenCalled();
 });
 it('does not reuse a late verification after the private code changes',async()=>{
  let finish:(value:unknown)=>void;h.verify.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));mount();scan();await waitFor(()=>expect(h.verify).toHaveBeenCalledTimes(1));fireEvent.change(screen.getByLabelText('Mã vé riêng'),{target:{value:other}});await act(async()=>finish(view));expect(screen.queryByRole('radio')).toBeNull();expect(h.choices).not.toHaveBeenCalled();expect(h.apply).not.toHaveBeenCalled();
 });
 it('clears the private code and ignores a late verification after visibility retirement',async()=>{
  let finish:(value:unknown)=>void;h.verify.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));mount();scan();await waitFor(()=>expect(h.verify).toHaveBeenCalledTimes(1));act(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await act(async()=>finish(view));expect(screen.getByLabelText('Mã vé riêng')).toHaveValue('');expect(screen.queryByRole('radio')).toBeNull();expect(h.apply).not.toHaveBeenCalled();
 });
});
describe('ticket lookup authority',()=>{
 it.each(['verify','choices'] as const)('retires private code and requests permission refresh on %s denial',async stage=>{
  const refresh=vi.fn();
  h[stage].mockRejectedValueOnce(Object.assign(Error('TICKET_RESULT_UNCONFIRMED'),{reason:'not_allowed'}));
  mount(id,vi.fn(),refresh);scan();
  await screen.findByText(/Chưa xác minh được vé hoặc người nhận/);
  expect((screen.getByLabelText('Mã vé riêng') as HTMLInputElement).value).toBe('');
  expect(screen.queryByRole('radio')).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
 });
 it('keeps the code on transient lookup failure',async()=>{
  const refresh=vi.fn();
  h.verify.mockRejectedValueOnce(Object.assign(Error('TICKET_RESULT_UNCONFIRMED'),{reason:'unconfirmed'}));
  mount(id,vi.fn(),refresh);scan();
  await screen.findByText(/Chưa xác minh được vé hoặc người nhận/);
  expect((screen.getByLabelText('Mã vé riêng') as HTMLInputElement).value).toBe(code);
  expect(refresh).not.toHaveBeenCalled();
 });
});
describe('original redemption proof',()=>{
 it.each(['redeemed','reversed'])('labels the original code separately from current seating for %s',async status=>{
  const receipt={status,registrationId:other,targetTournamentId:id,receiptCode:'R-ORIGINAL',entryId:id,buyInVnd:'100000',feeVnd:'0'};
  h.verify.mockResolvedValue({...view,status,effectiveReceipt:receipt});
  mount();scan();
  const proof=await screen.findByRole('region',{name:'Chứng từ đổi vé'});
  expect(proof).toHaveTextContent('Chứng từ gốc khi đổi vé');
  expect(proof).toHaveTextContent('R-ORIGINAL');
  expect(proof).toHaveTextContent('Mã này không xác nhận ghế hiện tại.');
  const action=screen.queryByRole('button',{name:'Xem phiếu tại giải đích'});
  if(status==='reversed')expect(action).toBeNull();
  else {
   h.client.functions.invoke.mockReset().mockResolvedValue({data:null,error:new Error('denied')});
   fireEvent.click(screen.getByRole('button',{name:'Xem phiếu tại giải đích'}));
   await waitFor(()=>expect(h.client.functions.invoke).toHaveBeenCalledWith('get-buyin-receipt',expect.objectContaining({body:{registration_id:other}})));
   await screen.findByText(/Chưa xác minh được trạng thái phiếu/);
   expect(screen.getByRole('button',{name:/PDF/i})).toBeDisabled();
   expect(screen.getByRole('dialog')).not.toHaveTextContent('R-ORIGINAL');
  }
  expect(h.apply).not.toHaveBeenCalled();
 });
});
