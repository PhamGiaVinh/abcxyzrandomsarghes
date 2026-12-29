import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {TaskWorkspace} from './ClubTasks';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const club='00000000-0000-4000-8000-000000000001',booking='00000000-0000-4000-8000-000000000002';
const data={club,owner:false,people:[{id:club,user:booking,dept:'service',name:'An',leads:[]}],tasks:[]};
beforeEach(()=>rpc.mockReset().mockImplementation(async n=>({data:n==='club_task_board_v1'?data:booking})));
it('requires a reviewed blank draft, never sends customer text or attachments and suppresses double submit',async()=>{
 render(<TaskWorkspace club={club} booking={booking}/>);
 fireEvent.click(await screen.findByText('clubTasks.create'));
 const box=screen.getByRole('textbox') as HTMLTextAreaElement;
 expect(box.value).toBe('');
 fireEvent.change(box,{target:{value:'Review capacity'}});
 fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:club}});
 const button=screen.getByText('clubTasks.assign');
 fireEvent.click(button);
 expect(rpc).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('checkbox'));
 fireEvent.click(button);fireEvent.click(button);
 await screen.findByText('clubTasks.saved');
 expect(rpc.mock.calls.filter(([n])=>n==='club_task_create_v1')).toEqual([['club_task_create_v1',{
  p_club:club,p_booking:booking,p_member:club,p_description:'Review capacity',p_priority:'normal',p_due:null,p_request:expect.any(String)
 }]]);
 await waitFor(()=>expect(box.value).toBe(''));
});
it('provides no creation or grant entry to a recipient without delegation',async()=>{
 rpc.mockResolvedValue({data:{...data,people:[]}});
 render(<TaskWorkspace club={club}/>);
 await screen.findByText('clubTasks.empty');
 expect(screen.queryByText('clubTasks.create')).toBeNull();
 expect(screen.queryByText('clubTasks.leaders')).toBeNull();
});
it('fails closed on a mismatched club response',async()=>{
 rpc.mockResolvedValue({data:{...data,club:booking}});
 render(<TaskWorkspace club={club}/>);
 await screen.findByText('clubTasks.retry');
 expect(screen.queryByText('clubTasks.create')).toBeNull();
});

async function approved(){
  const view=render(<TaskWorkspace club={club} booking={booking}/>);
  fireEvent.click(await screen.findByText('clubTasks.create'));
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Review capacity'}});
  fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:club}});
  fireEvent.click(screen.getByRole('checkbox'));
  return view;
}
it('requires another review when a booking task changes after approval',async()=>{
  await approved();
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Different instruction'}});
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  fireEvent.click(screen.getByText('clubTasks.assign'));
  expect(rpc.mock.calls.some(([n])=>n==='club_task_create_v1')).toBe(false);
});
it('removes the review and selected recipient when a staff record is linked to someone else',async()=>{
  await approved();
  rpc.mockResolvedValueOnce({data:{...data,people:[{...data.people[0],user:club,name:'Binh'}]}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
});
it('does not carry the reviewed description or command through a booking change',async()=>{
  const view=await approved();
  view.rerender(<TaskWorkspace club={club} booking={club}/>);
  expect(screen.queryByDisplayValue('Review capacity')).toBeNull();
  expect(await screen.findByText('clubTasks.create')).toBeTruthy();
});
it('bounds a hung task command and preserves the ID on a manual retry',async()=>{
  const view=await approved();
  vi.useFakeTimers();
  try{
    rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    const send=()=>fireEvent.click(screen.getByText('clubTasks.assign'));
    send();
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
    expect(screen.getByText('clubTasks.changed')).toBeVisible();
    const commands=()=>rpc.mock.calls.filter(([n])=>n==='club_task_create_v1');
    expect(commands()).toHaveLength(1);
    await act(async()=>{send()});
    expect(commands()).toHaveLength(2);
    expect(commands()[1]).toEqual(commands()[0]);
  }finally{view.unmount();vi.useRealTimers()}
});
it('hides stale tasks if a board refresh never completes',async()=>{
  const view=await approved();
  vi.useFakeTimers();
  try{
    rpc.mockImplementationOnce(()=>new Promise(()=>{}));
    fireEvent(window,new Event('online'));
    await act(async()=>{await vi.advanceTimersByTimeAsync(12000)});
    expect(screen.queryByDisplayValue('Review capacity')).toBeNull();
    expect(screen.getByText('clubTasks.retry')).toBeVisible();
  }finally{view.unmount();vi.useRealTimers()}
});
