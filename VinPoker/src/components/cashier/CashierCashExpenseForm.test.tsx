import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(_key:string,fallback:string)=>fallback})}));
import CashierCashExpenseForm from './CashierCashExpenseForm';
const actor='11111111-1111-4111-8111-111111111111',club='22222222-2222-4222-8222-222222222222',shift='33333333-3333-4333-8333-333333333333';
const rpc=vi.fn(),recorded=vi.fn();
const key=`vinpoker:cash-expense:v1:${actor}:${club}`;
const props={actorId:actor,clubId:club,clubName:'TEST CLB',sessionEpoch:1,shiftId:shift,shiftOpenedAt:'2026-12-10T00:00:00+07:00',rpc,onRecorded:recorded};
const receipt=(args:Record<string,unknown>)=>({status:'ok',idempotent:false,expense_id:'44444444-4444-4444-8444-444444444444',request_id:args.p_request_id,shift_id:args.p_shift_id,amount_vnd:args.p_amount_vnd,paid_at:'2026-12-10T01:00:00+07:00'});
async function fill(date?:string){fireEvent.click(screen.getByRole('button',{name:'Chi phí từ két'}));fireEvent.change(screen.getByLabelText('Số tiền (VND)'),{target:{value:'10000'}});if(date)fireEvent.change(screen.getByLabelText('Ngày chi'),{target:{value:date}});fireEvent.change(screen.getByLabelText('Mô tả khoản chi'),{target:{value:'TEST cash expense'}});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra khoản chi'}));}
beforeEach(()=>{sessionStorage.clear();rpc.mockReset().mockImplementation(async(_name,args)=>({data:receipt(args),error:null}));recorded.mockReset();});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers();});
it('requires explicit confirmation and binds one server command to actor, club and selected open till',async()=>{
 render(<CashierCashExpenseForm {...props}/>);await fill();expect(rpc).not.toHaveBeenCalled();expect(screen.getByRole('dialog')).toHaveTextContent('TEST CLB');
 fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await waitFor(()=>expect(recorded).toHaveBeenCalledTimes(1));
 expect(rpc).toHaveBeenCalledTimes(1);const [name,args]=rpc.mock.calls[0];expect(name).toBe('record_cashier_club_expense_v1');expect(args).toMatchObject({p_club_id:club,p_shift_id:shift,p_amount_vnd:10000,p_category:'misc',p_description:'TEST cash expense'});expect(args).not.toHaveProperty('p_actor_id');expect(sessionStorage.getItem(key)).toBeNull();
 expect(screen.getByRole('status')).toHaveTextContent('44444444');
});
it('restores the exact request after lost ACK and remount, even when the original till has since closed',async()=>{
 rpc.mockRejectedValueOnce(Error('TEST ACK lost'));const v=render(<CashierCashExpenseForm {...props}/>);await fill();fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await screen.findByRole('alert');const first=rpc.mock.calls[0];expect(sessionStorage.getItem(key)).not.toBeNull();v.unmount();
 render(<CashierCashExpenseForm {...props} shiftId={null}/>);expect(rpc).toHaveBeenCalledTimes(1);fireEvent.click(screen.getByRole('button',{name:'Kiểm tra / ghi nhận lại khoản chi'}));await waitFor(()=>expect(recorded).toHaveBeenCalledTimes(1));expect(rpc.mock.calls[1]).toEqual(first);
});
it('blocks a second click while the first request is pending',async()=>{
 let finish!:(v:unknown)=>void;rpc.mockImplementation((_name,args)=>new Promise(r=>{finish=()=>r({data:receipt(args),error:null});}));render(<CashierCashExpenseForm {...props}/>);await fill();const b=screen.getByRole('button',{name:'Xác nhận đã chi'});fireEvent.click(b);fireEvent.click(b);expect(rpc).toHaveBeenCalledTimes(1);await act(async()=>finish(null));
});
it.each(['wrong-shift','wrong-request','wrong-amount','contradictory'])('retains an unverified %s response without success',async(kind)=>{
 rpc.mockImplementation(async(_name,args)=>({data:{...receipt(args),...(kind==='wrong-shift'?{shift_id:club}:kind==='wrong-request'?{request_id:club}:kind==='wrong-amount'?{amount_vnd:9999}:{error:'TEST rejected'})},error:null}));render(<CashierCashExpenseForm {...props}/>);await fill();fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await screen.findByRole('alert');expect(recorded).not.toHaveBeenCalled();expect(sessionStorage.getItem(key)).not.toBeNull();
});
it('does not send when the request journal cannot be persisted',async()=>{
 render(<CashierCashExpenseForm {...props}/>);await fill();vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('TEST unavailable');});fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await screen.findByRole('alert');expect(rpc).not.toHaveBeenCalled();
});
it('does not overwrite a corrupt journal or enable a new expense without an open till',()=>{
 sessionStorage.setItem(key,'corrupt');render(<CashierCashExpenseForm {...props}/>);expect(screen.getByRole('alert')).toBeVisible();expect(screen.queryByRole('button',{name:'Chi phí từ két'})).toBeNull();expect(sessionStorage.getItem(key)).toBe('corrupt');cleanup();sessionStorage.clear();render(<CashierCashExpenseForm {...props} shiftId={null}/>);expect(screen.getByRole('button',{name:'Chi phí từ két'})).toBeDisabled();
});
it('rejects a captured form after the selected till changes before confirmation',async()=>{
 const v=render(<CashierCashExpenseForm {...props}/>);await fill();v.rerender(<CashierCashExpenseForm {...props} shiftId={club}/>);fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await screen.findByRole('alert');expect(rpc).not.toHaveBeenCalled();
});
it('does not deliver a prior actor success into the next session or clear its pending journal',async()=>{
 let finish!:(v:unknown)=>void;rpc.mockImplementation((_name,args)=>new Promise(r=>{finish=()=>r({data:receipt(args),error:null});}));const v=render(<CashierCashExpenseForm {...props}/>);await fill();fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));v.rerender(<CashierCashExpenseForm {...props} actorId={club} sessionEpoch={2}/>);await act(async()=>finish(null));expect(recorded).not.toHaveBeenCalled();expect(sessionStorage.getItem(key)).not.toBeNull();
});
it('releases only a fresh definite rollback so input can be corrected',async()=>{
 rpc.mockResolvedValueOnce({data:null,error:{code:'55000',message:'FINANCE_EXPENSE_CASH_INSUFFICIENT'}});render(<CashierCashExpenseForm {...props}/>);await fill();fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await screen.findByRole('alert');expect(sessionStorage.getItem(key)).toBeNull();expect(recorded).not.toHaveBeenCalled();
});
it('bounds a stalled response and never automatically sends another command',async()=>{
 vi.useFakeTimers();rpc.mockReturnValue(new Promise(()=>{}));render(<CashierCashExpenseForm {...props}/>);await fill();fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await act(async()=>vi.advanceTimersByTimeAsync(20001));expect(rpc).toHaveBeenCalledTimes(1);expect(screen.getByRole('alert')).toBeVisible();expect(sessionStorage.getItem(key)).not.toBeNull();
});
it('keeps an earlier unknown request after a later definite denial, then opens the original expense month',async()=>{
 rpc.mockRejectedValueOnce(Error('TEST lost ACK'));let v=render(<CashierCashExpenseForm {...props}/>);await fill('2026-11-30');fireEvent.click(screen.getByRole('button',{name:'Xác nhận đã chi'}));await screen.findByRole('alert');v.unmount();
 rpc.mockResolvedValueOnce({data:null,error:{code:'42501'}});v=render(<CashierCashExpenseForm {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Kiểm tra / ghi nhận lại khoản chi'}));await screen.findByRole('alert');expect(sessionStorage.getItem(key)).not.toBeNull();fireEvent.click(screen.getByRole('button',{name:'Kiểm tra / ghi nhận lại khoản chi'}));await waitFor(()=>expect(recorded).toHaveBeenCalledTimes(1));expect(rpc.mock.calls[2]).toEqual(rpc.mock.calls[1]);expect(screen.getByRole('link',{name:'Mở sổ chi phí'})).toHaveAttribute('href',expect.stringContaining('month=2026-11'));
});
it.each(['-1','0','1.2','9007199254740992'])('refuses invalid amount %s before any request',value=>{
 render(<CashierCashExpenseForm {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Chi phí từ két'}));fireEvent.change(screen.getByLabelText('Số tiền (VND)'),{target:{value}});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra khoản chi'}));expect(screen.getByRole('alert')).toBeVisible();expect(rpc).not.toHaveBeenCalled();expect(screen.queryByRole('dialog')).toBeNull();
});
