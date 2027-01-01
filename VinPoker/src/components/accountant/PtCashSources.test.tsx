import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {vi,beforeEach,it,expect} from 'vitest';
import {PtCashSources} from './PtCashSources';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(k:string)=>k,i18n:{language:'vi'}})}));
vi.mock('@/lib/financeSummaryRead',()=>({financeBusinessToday:()=> '2026-12-29'}));
const club='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002';
const report={club,actor,canMatch:true,from:'2026-11-30T17:00:00Z',to:'2026-12-31T17:00:00Z',
 vault:120000,separate:80000,matched:0,outstanding:120000,unclassified:1,legacy:[{id:club,amount:100,paidAt:'2026-12-01T01:00:00Z'}],
 pending:[{id:actor,amount:120000,paidAt:'2026-12-12T01:00:00Z'}],vouchers:[]};
beforeEach(()=>{rpc.mockReset().mockResolvedValue({data:report})});
it('keeps finance read-only even for an owner and uses the Vietnam month boundary',async()=>{
 render(<PtCashSources club={club} actor={actor} month="2026-12"/>);
 await screen.findByText('ptCash.vault');
 expect(screen.queryByText('ptCash.match')).toBeNull();
 expect(rpc).toHaveBeenCalledWith('pt_cash_report_v1',{p_club:club,p_from:'2026-12-01T00:00:00+07:00',p_to:'2026-12-31T17:00:00.000Z'});
});
it.each([{legacy:[]},{vault:999},{club:actor},{actor:club},{matched:1},{from:'2026-10-31T17:00:00Z'}])('rejects a mismatched report %o',async change=>{
 rpc.mockResolvedValue({data:{...report,...change}});
 render(<PtCashSources club={club} actor={actor}/>);
 await screen.findByText('ptCash.error');
 expect(screen.queryByText('ptCash.vault')).toBeNull();
});
it('compares the voucher amount and double click sends one match, never a payout',async()=>{
 render(<PtCashSources club={club} actor={actor}/>);
 const submit=await screen.findByText('ptCash.match');
 fireEvent.change(screen.getByLabelText('ptCash.ref'),{target:{value:'V-01'}});
 fireEvent.change(screen.getByLabelText('ptCash.actual'),{target:{value:'110000'}});
 fireEvent.click(submit);
 expect(rpc).toHaveBeenCalledTimes(1);
 fireEvent.change(screen.getByLabelText('ptCash.actual'),{target:{value:'120000'}});
 rpc.mockResolvedValueOnce({data:{actor,club,receipt:actor,amount:120000,reference:'V-01'}});
 fireEvent.click(submit);fireEvent.click(submit);
 await waitFor(()=>expect(rpc).toHaveBeenCalledTimes(3));
 expect(rpc.mock.calls.map(c=>c[0])).toEqual(['pt_cash_report_v1','pt_cash_match_v1','pt_cash_report_v1']);
});
it('does not show the matching form to an accountant',async()=>{
 rpc.mockResolvedValue({data:{...report,canMatch:false}});
 render(<PtCashSources club={club} actor={actor}/>);
 await screen.findByText('ptCash.matched');
 expect(screen.queryByText('ptCash.match')).toBeNull();
});

it('keeps local validation beside the receipt and reserves unknown for an unconfirmed request',async()=>{
 render(<PtCashSources club={club} actor={actor}/>);
 const submit=await screen.findByText('ptCash.match');
 const ref=screen.getByLabelText('ptCash.ref'),amount=screen.getByLabelText('ptCash.actual');
 fireEvent.change(ref,{target:{value:'   '}});
 fireEvent.change(amount,{target:{value:'119999'}});
 fireEvent.click(submit);
 expect(screen.getByRole('alert').textContent).toBe('ptCash.missingReference');
 expect(document.activeElement).toBe(ref);
 fireEvent.change(ref,{target:{value:'V-01'}});
 fireEvent.click(submit);
 expect(screen.getByRole('alert').textContent).toBe('ptCash.amountMismatch');
 expect(document.activeElement).toBe(amount);
 expect(amount.getAttribute('aria-invalid')).toBe('true');
 expect(rpc).toHaveBeenCalledTimes(1);
 fireEvent.change(amount,{target:{value:'120000'}});
 expect(screen.queryByRole('alert')).toBeNull();
 rpc.mockRejectedValueOnce(new Error('offline'));
 fireEvent.click(submit);
 await screen.findByText('ptCash.unknown');
 expect(rpc.mock.calls.map(c=>c[0])).toEqual(['pt_cash_report_v1','pt_cash_match_v1','pt_cash_report_v1']);
});
