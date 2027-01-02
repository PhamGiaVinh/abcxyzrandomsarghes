import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {it,expect,vi,beforeEach} from 'vitest';
import {WorkChat} from './WorkChat';
const h=vi.hoisted(()=>({rpc:vi.fn(),removeChannel:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{...h,channel:()=>({on:()=>({subscribe:()=>({})})})}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const key='dm:peer';
const page=[{seq:1,body:'Only A',mine:false,name:'An',request:null,sent_at:'2026-12-29'}];
beforeEach(()=>{
 h.rpc.mockReset().mockImplementation(async(name,args)=>{
  if(name==='work_inbox_v1')return {data:[{key,label:'An '+args.p_club,writable:true,last:null,canAssign:false,unread:1}]};
  if(name==='work_page_v1')return {data:args.p_club==='A'?page:[]};
  return {error:'timeout'};
 });
});
it('clears the previous club and does not migrate drafts or task authority',async()=>{
 const view=render(<WorkChat club="A" actor="one"/>);
 fireEvent.click(await screen.findByText('An A'));
 await screen.findByText('Only A');
 expect(screen.queryByLabelText('clubTasks.create')).toBeNull();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'private draft'}});
 view.rerender(<WorkChat club="B" actor="one"/>);
 expect(screen.queryByText('Only A')).toBeNull();
 fireEvent.click(await screen.findByText('An B'));
 expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('');
 expect(h.removeChannel).toHaveBeenCalled();
});
it('retains the same request ID for retries and sends no read receipt without visibility',async()=>{
 render(<WorkChat club="A" actor="one"/>);
 fireEvent.click(await screen.findByText('An A'));
 await screen.findByText('Only A');
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'handover'}});
 fireEvent.click(screen.getByLabelText('workChat.send'));
 await screen.findByRole('alert');
 fireEvent.click(screen.getByLabelText('workChat.send'));
 await waitFor(()=>expect(h.rpc.mock.calls.filter(([n])=>n==='work_send_v1')).toHaveLength(2));
 const writes=h.rpc.mock.calls.filter(([n])=>n==='work_send_v1');
 expect(writes[0]).toEqual(writes[1]);
 expect(h.rpc.mock.calls.some(([n])=>n==='work_seen_v1')).toBe(false);
});
