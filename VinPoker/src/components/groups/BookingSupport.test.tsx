import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {BookingSupport} from './BookingSupport';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const club='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
let revision=0;
beforeEach(()=>{
 revision=0;
 rpc.mockReset().mockImplementation(async(name:string,args:Record<string,string>)=>{
  if(name==='booking_support_clubs_v1')return {data:[{id:club,name:'Lotus',owner:false},{id:other,name:'River',owner:false}]};
  if(args.p_club!==club)return {error:{code:'42501'}};
  if(name==='booking_support_thread_v1')return {data:[{id:club,guest:true,kind:'text',created_at:'2026-12-21',body:'Test guest'}]};
  if(name==='booking_support_act_v1')return {data:++revision};
  return {data:{club,owner:false,agents:[],items:[{id:club,guest:'Lan',tour:'Day one',state:revision?'working':'new',revision,assignee:null,mine:!!revision,canManage:false}]}};
 });
});
it('opening a thread leaves it pending and claim sends one versioned command',async()=>{
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 await screen.findByText('Test guest');
 expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
 const claim=screen.getByText('bookingSupport.claim');
 fireEvent.click(claim);fireEvent.click(claim);
 await screen.findByText('bookingSupport.resolve');
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toEqual([['booking_support_act_v1',expect.objectContaining({p_chat:club,p_club:club,p_action:'claim',p_revision:0,p_request:expect.any(String)})]]);
});
it('clears the previous club before the denied request resolves',async()=>{
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lotus'));
 await screen.findByText('Lan');
 fireEvent.click(screen.getByText('River'));
 expect(screen.queryByText('Lan')).toBeNull();
 await waitFor(()=>expect(screen.getByRole('alert')).toBeTruthy());
 expect(screen.queryByText('Lan')).toBeNull();
});
it('reconciles a lost reply acknowledgement by request ID without sending again',async()=>{
 revision=1;
 const normal=rpc.getMockImplementation()!;
 let key:string|undefined;
 rpc.mockImplementation(async(name,args)=>{
  if(name==='booking_support_act_v1'){
   key=args.p_request;revision++;throw new Error('timeout');
  }
  if(name==='booking_support_thread_v1'&&key)return {data:[{id:other,guest:false,body:'Confirmed',kind:'text',created_at:'2026-12-21',request:key}]};
  return normal(name,args);
 });
 render(<BookingSupport/>);
 fireEvent.click(await screen.findByText('Lotus'));
 fireEvent.click(await screen.findByText('Lan'));
 await screen.findByText('Test guest');
 const input=screen.getByRole('textbox') as HTMLTextAreaElement;
 fireEvent.change(input,{target:{value:'Confirmed'}});
 fireEvent.click(screen.getByRole('button',{name:'bookingSupport.reply'}));
 await waitFor(()=>expect(input.value).toBe(''));
 expect(screen.queryByRole('alert')).toBeNull();
 expect(rpc.mock.calls.filter(([n])=>n==='booking_support_act_v1')).toHaveLength(1);
});
