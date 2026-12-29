import {render,screen,fireEvent,waitFor,renderHook} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import {PayrollDelegation,usePayrollActions} from './PayrollDelegation';
const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{payrollDelegation:true}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(k:string)=>k})}));
const club='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002';
const member={id:'00000000-0000-4000-8000-000000000003',actor:'00000000-0000-4000-8000-000000000004',name:'Accountant',approve:false,pay:false,void:false};
const rights={club,actor,owner:true,submit:true,approve:false,pay:true,void:true,reconcile:true,period:null,accounts:[member]};
beforeEach(()=>rpc.mockReset().mockResolvedValue({data:rights}));
it('requires a fresh server read after delegating a single capability',async()=>{
 render(<PayrollDelegation club={club} actor={actor}/>);
 fireEvent.click(await screen.findByText('payAccess.title'));
 rpc.mockResolvedValueOnce({data:true}).mockResolvedValue({data:{...rights,accounts:[{...member,pay:true}]}});
 fireEvent.click(screen.getByLabelText('payAccess.pay'));
 await waitFor(()=>expect(screen.getByLabelText('payAccess.pay')).toBeChecked());
 expect(screen.getByLabelText('payAccess.approve')).not.toBeChecked();
 expect(screen.getByLabelText('payAccess.void')).not.toBeChecked();
 expect(rpc.mock.calls[1]).toEqual(['set_payroll_delegate_v1',{p_club:club,p_accountant:member.id,p_actor:member.actor,p_action:'pay',p_enabled:true}]);
});
it('drops prior rights immediately on club change and rejects stale responses',async()=>{
 const h=renderHook((c:string)=>usePayrollActions(c,actor,null,null),{initialProps:club});
 await waitFor(()=>expect(h.result.current.rights?.pay).toBe(true));
 h.rerender(member.id);
 expect(h.result.current.rights).toBeUndefined();
 await waitFor(()=>expect(h.result.current.rights).toBeNull());
});
it('does not render the owner controls for a delegated accountant',async()=>{
 rpc.mockResolvedValue({data:{...rights,owner:false}});
 const h=renderHook(()=>usePayrollActions(club,actor,null,null));
 await waitFor(()=>expect(h.result.current.rights?.owner).toBe(false));
 render(<PayrollDelegation club={club} actor={actor}/>);
 await waitFor(()=>expect(rpc).toHaveBeenCalledTimes(2));
 expect(screen.queryByText('payAccess.title')).toBeNull();
});
