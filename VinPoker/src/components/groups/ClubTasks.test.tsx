import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {ClubTasks,TaskWorkspace,useTaskClubs} from './ClubTasks';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const club='00000000-0000-4000-8000-000000000001',booking='00000000-0000-4000-8000-000000000002';
const data={club,owner:false,people:[{id:club,user:booking,dept:'service',name:'An',leads:[]}],tasks:[]};
beforeEach(()=>{rpc.mockReset().mockImplementation(async n=>({data:n==='club_task_board_v1'?data:booking}))});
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
 expect(rpc.mock.calls.filter(([n])=>n==='club_task_create_v2')).toEqual([['club_task_create_v2',{
  p_club:club,p_booking:booking,p_reviewed:true,p_key:null,p_seq:null,p_user:booking,p_dept:'service',p_member:club,p_description:'Review capacity',p_priority:'normal',p_due:null,p_request:expect.any(String)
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
  expect(rpc.mock.calls.some(([n])=>n==='club_task_create_v2')).toBe(false);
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
    const commands=()=>rpc.mock.calls.filter(([n])=>n==='club_task_create_v2');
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

it.each([true,false])('binds the recipient and keeps booking review out of work or manual creation (work=%s)',async work=>{
 render(<TaskWorkspace club={club} origin={work?{room:'dept:service',seq:12}:undefined}/>);
 fireEvent.click(await screen.findByText('clubTasks.create'));
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'Check seats'}});
 fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:club}});
 fireEvent.click(screen.getByText('clubTasks.assign'));
 await screen.findByText('clubTasks.saved');
 expect(rpc.mock.calls[1]).toEqual(['club_task_create_v2',expect.objectContaining({
  p_member:club,p_user:booking,p_dept:'service',p_booking:null,p_reviewed:false,
  p_key:work?'dept:service':null,p_seq:work?12:null,
 })]);
});
it('drops a reviewed choice on a server recipient conflict without reassigning automatically',async()=>{
 await approved();
 rpc.mockResolvedValueOnce({error:{code:'40001',message:'task_recipient_changed'}});
 fireEvent.click(screen.getByText('clubTasks.assign'));
 await screen.findByText('clubTasks.recipientChanged');
 expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
 expect(screen.getByRole('checkbox')).not.toBeChecked();
 expect(screen.getByRole('textbox')).toHaveValue('Review capacity');
 expect(rpc.mock.calls.filter(([n])=>n==='club_task_create_v2')).toHaveLength(1);
});
it('requires a new transfer selection when the same staff id now represents another account',async()=>{
 const task={id:club,code:1,description:'Check seats',priority:'normal',dept:'service',member:booking,name:'Mai',due:null,revision:1,state:'assigned',mine:false,manager:true,history:[]};
 const current={...data,tasks:[task]};
 rpc.mockResolvedValueOnce({data:current});
 render(<TaskWorkspace club={club}/>);
 const recipient=await screen.findByRole('combobox',{name:'clubTasks.transfer'});
 fireEvent.change(recipient,{target:{value:club}});
 expect(screen.getByRole('button',{name:'clubTasks.transfer'})).toBeVisible();
 const relinked={...current,people:[{...current.people[0],user:club,name:'Binh'}]};
 rpc.mockResolvedValueOnce({data:relinked});
 await act(async()=>{fireEvent(window,new Event('online'))});
 expect(recipient).toHaveValue('');
 expect(screen.queryByRole('button',{name:'clubTasks.transfer'})).toBeNull();
 fireEvent.change(recipient,{target:{value:club}});
 rpc.mockResolvedValueOnce({data:2});
 fireEvent.click(screen.getByRole('button',{name:'clubTasks.transfer'}));
 await screen.findByText('clubTasks.saved');
 expect(rpc.mock.calls[2]).toEqual(['club_task_act_v2',expect.objectContaining({p_member:club,p_user:club,p_dept:'service',p_revision:1,p_action:'transfer'})]);
});

function taskRow(code:number,state:string,mine=false,manager=false){
 return {id:club.slice(0,-2)+String(code).padStart(2,'0'),code,state,mine,manager,member:club,name:'Đức An',
   description:'Đối soát bàn '+code,dept:'service',priority:'normal',revision:1,due:'2020-01-01T01:00:00Z',history:[]};
}
const toggleFilter=async(key:string)=>fireEvent.click(await screen.findByRole('button',{name:new RegExp('clubTasks.'+key+'\\b')}));
it('filters only authorized tasks locally, separates completed work and preserves unsent evidence',async()=>{
 const tasks=[taskRow(11,'working',true),taskRow(12,'finished',true),taskRow(13,'verified',false,true),
   taskRow(14,'closed',true,true),{...taskRow(15,'help',false,true),due:null}];
 rpc.mockResolvedValue({data:{...data,people:[],tasks}});
 render(<TaskWorkspace club={club}/>);
 await screen.findByText('Đối soát bàn 11');
 expect(screen.getAllByRole('article')).toHaveLength(4);
 fireEvent.change(screen.getByLabelText('clubTasks.evidence'),{target:{value:'REF-123'}});
 await toggleFilter('overdue');
 expect(screen.getAllByRole('article')).toHaveLength(1);
 expect(screen.getByText('Đối soát bàn 11')).toBeVisible();
 await toggleFilter('toReview');
 expect(screen.getAllByRole('article')).toHaveLength(1);
 expect(screen.getByText('Đối soát bàn 13')).toBeVisible();
 await toggleFilter('help');
 expect(screen.getByText('Đối soát bàn 15')).toBeVisible();
 await toggleFilter('closed');
 expect(screen.getAllByRole('article')).toHaveLength(1);
 expect(screen.getByText('Đối soát bàn 14')).toBeVisible();
 expect(screen.queryByRole('button',{name:'clubTasks.close'})).toBeNull();
 await toggleFilter('myTasks');
 expect(screen.getByLabelText('clubTasks.evidence')).toHaveValue('REF-123');
 expect(rpc.mock.calls.map(([n])=>n)).toEqual(['club_task_board_v1']);
});
it('matches accented names, descriptions and task codes and clears filters on club switch',async()=>{
 rpc.mockResolvedValue({data:{...data,people:[],tasks:[taskRow(11,'assigned',true),{...taskRow(12,'assigned'),name:'Thảo'}]}});
 const view=render(<TaskWorkspace club={club}/>);
 const input=await screen.findByRole('searchbox');
 for(const value of ['duc an','doi soat ban 11','task-000011']){
   fireEvent.change(input,{target:{value}});
   expect(screen.getAllByRole('article')).toHaveLength(1);
   expect(screen.getByText('Đối soát bàn 11')).toBeVisible();
 }
 fireEvent.change(input,{target:{value:'absent'}});
 expect(screen.getByText('clubTasks.noMatch')).toBeVisible();
 rpc.mockResolvedValue({data:{...data,club:booking,people:[],tasks:[taskRow(13,'assigned')]}});
 view.rerender(<TaskWorkspace club={booking}/>);
 expect(await screen.findByRole('searchbox')).toHaveValue('');
 expect(screen.getByText('Đối soát bàn 13')).toBeVisible();
});
it('shows evidence before manager verification and follows server state through close',async()=>{
 const task={...taskRow(11,'assigned',true,true),history:[] as {action:string;actor:string;at:string;evidence:string|null}[]};
 const transitions=[['accept','accepted'],['start','working'],['help','help'],['resume','working'],['finish','finished'],['verify','verified'],['close','closed']];
 rpc.mockImplementation(async(name,args)=>{
   if(name==='club_task_board_v1')return {data:{...data,people:[],tasks:[task]}};
   const [action,state]=transitions[task.revision-1];
   if(name!=='club_task_act_v2'||args.p_action!==action||args.p_revision!==task.revision)throw Error('unexpected write');
   task.history.push({action,actor:club,at:'2026-12-30T00:00:00Z',evidence:args.p_evidence});
   task.state=state;
   return {data:++task.revision};
 });
 render(<TaskWorkspace club={club}/>);
 for(const [action] of transitions){
   const button=await screen.findByRole('button',{name:'clubTasks.'+action});
   if(action==='finish')fireEvent.change(screen.getByLabelText('clubTasks.evidence'),{target:{value:'REF-123'}});
   if(action==='verify')expect(screen.getAllByText(/REF-123/).some(el=>!el.closest('details'))).toBe(true);
   await act(async()=>{fireEvent.click(button)});
 }
 await toggleFilter('closed');
 fireEvent.click(screen.getByText('clubTasks.history'));
 expect(screen.getAllByRole('listitem')).toHaveLength(7);
 expect(rpc.mock.calls.filter(([n])=>n==='club_task_act_v2')).toHaveLength(7);
});

const orphan={id:booking,code:2,description:'Check seats',priority:'normal',dept:'service',member:club,name:null,due:null,revision:3,state:'working',mine:false,manager:true,history:[]};
it('requires an explicit handoff even if the new account has the same staff record',async()=>{
 const current={...data,tasks:[orphan,{...orphan,id:club,name:'An',description:'Assigned'}]};
 rpc.mockResolvedValueOnce({data:current});
 render(<TaskWorkspace club={club}/>);
 fireEvent.click(await screen.findByRole('button',{name:'clubTasks.reassign 1'}));
 expect(screen.queryByText('Assigned')).toBeNull();
 const select=screen.getByRole('combobox',{name:'clubTasks.transfer'});
 expect(select).toHaveValue('');
 expect(screen.queryByRole('button',{name:'clubTasks.transfer'})).toBeNull();
 fireEvent.change(select,{target:{value:club}});
 expect(rpc).toHaveBeenCalledTimes(1);
 rpc.mockResolvedValueOnce({data:4});
 fireEvent.click(screen.getByRole('button',{name:'clubTasks.transfer'}));
 await screen.findByText('clubTasks.saved');
 expect(rpc.mock.calls[1]).toEqual(['club_task_act_v2',expect.objectContaining({
  p_club:club,p_member:club,p_user:booking,p_task:booking,p_dept:'service',p_revision:3,p_action:'transfer'
 })]);
});
it('excludes completed tasks and unrelated departments and reports no eligible recipient',async()=>{
 rpc.mockResolvedValueOnce({data:{...data,people:[{...data.people[0],dept:'dealer'}],
  tasks:[orphan,{...orphan,id:club,state:'finished',description:'Review'}]}});
 render(<TaskWorkspace club={club}/>);
 fireEvent.click(await screen.findByRole('button',{name:'clubTasks.reassign 1'}));
 expect(screen.getByText('clubTasks.noReplacement')).toBeVisible();
 expect(screen.queryByText('Review')).toBeNull();
 expect(screen.queryByRole('combobox',{name:'clubTasks.transfer'})).toBeNull();
 expect(rpc).toHaveBeenCalledTimes(1);
});
it('drops a handoff choice when the original account returns without a new task revision',async()=>{
 const current={...data,tasks:[orphan]};
 rpc.mockResolvedValueOnce({data:current});
 render(<TaskWorkspace club={club}/>);
 fireEvent.change(await screen.findByRole('combobox',{name:'clubTasks.transfer'}),{target:{value:club}});
 rpc.mockResolvedValueOnce({data:{...data,tasks:[{...orphan,name:'An'}]}});
 await act(async()=>{fireEvent(window,new Event('online'))});
 expect(screen.queryByRole('button',{name:'clubTasks.transfer'})).toBeNull();
 expect(screen.queryByRole('combobox',{name:'clubTasks.transfer'})).toBeNull();
 expect(rpc).toHaveBeenCalledTimes(2);
});
it('shows recipients per managed revision without guessing from the latest assignment',async()=>{
 const event={action:'create',actor:club,at:'2026-12-30T00:00:00Z',evidence:null};
 const task={...orphan,name:'An',history:[
   {...event,recipientName:'Mai'},
   {...event,action:'transfer',recipientName:null},
   {...event,action:'transfer',recipientName:'An'},
   {...event,action:'accept'}
 ]};
 rpc.mockResolvedValueOnce({data:{...data,tasks:[task]}});
 render(<TaskWorkspace club={club}/>);
 fireEvent.click(await screen.findByText('clubTasks.history'));
 const entries=screen.getAllByRole('listitem');
 expect(entries[0].textContent).toContain('clubTasks.recipient · Mai');
 expect(entries[1].textContent).toContain('clubTasks.recipient · —');
 expect(entries[2].textContent).toContain('clubTasks.recipient · An');
 expect(entries[3].textContent).not.toContain('clubTasks.recipient');
});
it('keeps legacy history and hides recipient metadata on worker boards',async()=>{
 const event={action:'create',actor:club,at:'2026-12-30T00:00:00Z',evidence:null};
 const task={...orphan,name:'An',manager:false,mine:true,history:[event,{...event,action:'transfer',recipientName:'Hidden'}]};
 rpc.mockResolvedValueOnce({data:{...data,people:[],tasks:[task]}});
 render(<TaskWorkspace club={club}/>);
 fireEvent.click(await screen.findByText('clubTasks.history'));
 expect(screen.queryByText(/Hidden/)).toBeNull();
 expect(screen.getAllByRole('listitem')).toHaveLength(2);
});

const lead = {...data.people[0], leads:['dealer']};
const ownerBoard = {...data,owner:true,people:[lead]};
async function openLeaders(department:string){
  rpc.mockResolvedValue({data:ownerBoard});
  render(<TaskWorkspace club={club}/>);
  fireEvent.click(await screen.findByText('clubTasks.leaders'));
  fireEvent.change(screen.getByLabelText('clubTasks.department'),{target:{value:department}});
}
const leadCalls=()=>rpc.mock.calls.filter(([name])=>name==='club_task_lead_v1');

it('keeps an empty department available only to review and revoke an existing delegation',async()=>{
  await openLeaders('dealer');
  expect(screen.getByText('clubTasks.emptyDepartment')).toBeVisible();
  expect(screen.queryByText('clubTasks.grant')).toBeNull();
  fireEvent.click(screen.getByText('clubTasks.revoke'));
  expect(leadCalls()).toHaveLength(0);
  fireEvent.click(screen.getByText('clubTasks.cancelReview'));
  expect(screen.queryByText('clubTasks.confirmRevoke')).toBeNull();
  fireEvent.click(screen.getByText('clubTasks.revoke'));
  const confirm=screen.getByText('clubTasks.confirmRevoke');
  rpc.mockResolvedValueOnce({data:true});
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText('clubTasks.saved');
  expect(leadCalls()).toEqual([['club_task_lead_v1',{p_club:club,p_member:club,p_user:booking,p_dept:'dealer',p_enabled:false}]]);
});

it('discards a pending grant when switching departments or closing the settings',async()=>{
  await openLeaders('service');
  fireEvent.click(screen.getByText('clubTasks.grant'));
  expect(screen.getByText('clubTasks.confirmGrant')).toBeVisible();
  fireEvent.change(screen.getByLabelText('clubTasks.department'),{target:{value:'dealer'}});
  expect(screen.queryByText('clubTasks.confirmGrant')).toBeNull();
  fireEvent.change(screen.getByLabelText('clubTasks.department'),{target:{value:'service'}});
  fireEvent.click(screen.getByText('clubTasks.grant'));
  fireEvent.click(screen.getByText('clubTasks.leaders'));
  await waitFor(()=>expect(screen.queryByText('clubTasks.confirmGrant')).toBeNull());
  expect(leadCalls()).toHaveLength(0);
});

it.each([{user:club},{dept:'floor'},{name:'An 2'},{leads:['service']}])('invalidates an unconfirmed delegation after a roster change %o',async change=>{
  await openLeaders('service');
  fireEvent.click(screen.getByText('clubTasks.grant'));
  expect(screen.getByText('clubTasks.confirmGrant')).toBeVisible();
  rpc.mockResolvedValueOnce({data:{...ownerBoard,people:[{...lead,...change}]}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByText('clubTasks.confirmGrant')).toBeNull();
  expect(leadCalls()).toHaveLength(0);
});

it('grants only the department explicitly selected, even for a lead working in another department',async()=>{
  rpc.mockResolvedValue({data:{...ownerBoard,people:[lead,{...lead,id:booking,user:club,dept:'floor',name:'Mai',leads:[]}]}});
  render(<TaskWorkspace club={club}/>);
  fireEvent.click(await screen.findByText('clubTasks.leaders'));
  fireEvent.change(screen.getByLabelText('clubTasks.department'),{target:{value:'floor'}});
  fireEvent.change(screen.getByLabelText('clubTasks.findMember'),{target:{value:'An'}});
  fireEvent.click(screen.getByText('clubTasks.grant'));
  expect(leadCalls()).toHaveLength(0);
  rpc.mockResolvedValueOnce({data:true});
  fireEvent.click(screen.getByText('clubTasks.confirmGrant'));
  await screen.findByText('clubTasks.saved');
  expect(leadCalls()).toEqual([['club_task_lead_v1',{p_club:club,p_member:club,p_user:booking,p_dept:'floor',p_enabled:true}]]);
});

async function evidenceDraft(){
  const task=taskRow(17,'working',true);
  const board={...data,people:[],tasks:[task]};
  rpc.mockResolvedValue({data:board});
  const view=render(<TaskWorkspace club={club}/>);
  fireEvent.change(await screen.findByLabelText('clubTasks.evidence'),{target:{value:'UNSENT-71'}});
  return {view,board,task};
}
function changeVisibility(hidden:boolean){
  vi.spyOn(document,'hidden','get').mockReturnValue(hidden);
  fireEvent(document,new Event('visibilitychange'));
}

it.each(['offline','hidden'])('restores only revalidated unsent evidence after %s, never sending it automatically',async reason=>{
  const {board}=await evidenceDraft();
  try{
    if(reason==='offline'){
      vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
      fireEvent(window,new Event('offline'));
      expect(screen.getByText('clubTasks.offline')).toBeVisible();
      expect(screen.queryByText('clubTasks.retry')).toBeNull();
      expect(rpc).toHaveBeenCalledTimes(1);
    }else changeVisibility(true);
    expect(screen.queryByDisplayValue('UNSENT-71')).toBeNull();
    let resolve!:(reply:unknown)=>void;
    rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
    if(reason==='offline'){
      vi.spyOn(navigator,'onLine','get').mockReturnValue(true);
      fireEvent(window,new Event('online'));
    }else changeVisibility(false);
    expect(screen.queryByLabelText('clubTasks.evidence')).toBeNull();
    await act(async()=>resolve({data:board}));
    expect(await screen.findByLabelText('clubTasks.evidence')).toHaveValue('UNSENT-71');
    expect(screen.getByText('clubTasks.draftRestored')).toBeVisible();
    expect(rpc.mock.calls.map(([name])=>name)).toEqual(['club_task_board_v1','club_task_board_v1']);
    expect(JSON.stringify([sessionStorage,localStorage])).not.toContain('UNSENT-71');
    fireEvent.change(screen.getByLabelText('clubTasks.evidence'),{target:{value:''}});
    expect(screen.queryByText('clubTasks.draftRestored')).toBeNull();
    changeVisibility(true);
    changeVisibility(false);
    expect(await screen.findByLabelText('clubTasks.evidence')).toHaveValue('');
  }finally{vi.restoreAllMocks()}
});

it.each(['removed','changed','reassigned','member','dept','state','denied','other club'])('discards unsent evidence after %s even if the old board later returns',async reason=>{
  const {board,task}=await evidenceDraft();
  const updated={...task,...({
    changed:{revision:2},reassigned:{mine:false,manager:true},member:{member:booking},
    dept:{dept:'dealer'},state:{state:'finished'},
  } as Record<string,Partial<typeof task>>)[reason]};
  rpc.mockResolvedValueOnce(reason==='denied'?{error:{code:'42501'}}:
    {data:{...board,club:reason==='other club'?booking:club,tasks:reason==='removed'?[]:[updated]}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByDisplayValue('UNSENT-71')).toBeNull();
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(await screen.findByLabelText('clubTasks.evidence')).toHaveValue('');
  expect(rpc.mock.calls.every(([name])=>name==='club_task_board_v1')).toBe(true);
});

it('never restores the same task ID across clubs or after leaving the workspace',async()=>{
  const {view,board}=await evidenceDraft();
  rpc.mockResolvedValueOnce({data:{...board,club:booking}});
  view.rerender(<TaskWorkspace club={booking}/>);
  const field=await screen.findByLabelText('clubTasks.evidence');
  expect(field).toHaveValue('');
  fireEvent.change(field,{target:{value:'SECOND'}});
  view.rerender(<TaskWorkspace club={club}/>);
  expect(await screen.findByLabelText('clubTasks.evidence')).toHaveValue('');
  view.unmount();
  render(<TaskWorkspace club={booking}/>);
  expect(await screen.findByText('clubTasks.retry')).toBeVisible();
  expect(screen.queryByDisplayValue('SECOND')).toBeNull();
});

it('does not let a late response restore a draft after an intervening transfer',async()=>{
  const {board,task}=await evidenceDraft();
  let resolve!:(reply:unknown)=>void;
  rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done}));
  fireEvent(window,new Event('online'));
  changeVisibility(true);
  try{
    rpc.mockResolvedValueOnce({data:{...board,tasks:[{...task,mine:false,manager:true}]}});
    await act(async()=>changeVisibility(false));
    await act(async()=>resolve({data:board}));
    expect(screen.queryByLabelText('clubTasks.evidence')).toBeNull();
    await act(async()=>{fireEvent(window,new Event('online'))});
    expect(await screen.findByLabelText('clubTasks.evidence')).toHaveValue('');
  }finally{vi.restoreAllMocks()}
});

it.each([['description','Unreviewed text'],['priority','urgent'],['due','2030-02-20T21:22']])('blocks a booking submission if %s changed without a change event',async(name,value)=>{
  await approved();
  const form=screen.getByRole('textbox').closest('form')!;
  const field=form.elements.namedItem(name) as HTMLInputElement;
  field.value=value;
  fireEvent.submit(form);
  expect(rpc.mock.calls.some(([n])=>n==='club_task_create_v2')).toBe(false);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByText('clubTasks.assign')).toBeDisabled();
});
it('shows only the confirmed internal description and drops review when the displayed recipient changes',async()=>{
  await approved();
  expect(screen.getByRole('region',{name:'clubTasks.reviewSummary'})).toHaveTextContent('Review capacity');
  rpc.mockResolvedValueOnce({data:{...data,people:[{...data.people[0],name:'Minh'}]}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.queryByRole('region',{name:'clubTasks.reviewSummary'})).toBeNull();
  expect(screen.getByRole('textbox')).toHaveValue('Review capacity');
});

it('reopens an unsent internal draft after revalidation without carrying it into another club',async()=>{
  const view=await approved();
  const hide=vi.spyOn(document,'hidden','get');
  try{
    hide.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
    expect(screen.queryByDisplayValue('Review capacity')).toBeNull();
    hide.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));
    expect(await screen.findByDisplayValue('Review capacity')).toBeVisible();
    expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    rpc.mockResolvedValueOnce({data:{...data,club:booking}});
    view.rerender(<TaskWorkspace club={booking} booking={booking}/>);
    await screen.findByText('clubTasks.create');
    expect(screen.getByLabelText('clubTasks.description')).toHaveValue('');
  }finally{hide.mockRestore()}
});

it('does not revive a submitted command as a fresh draft when its reply is lost',async()=>{
  await approved();
  rpc.mockRejectedValueOnce(new Error('timeout'));
  await act(async()=>{fireEvent.click(screen.getByText('clubTasks.assign'))});
  const hidden=vi.spyOn(document,'hidden','get');
  try{
    hidden.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
    hidden.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));
    expect(await screen.findByLabelText('clubTasks.description')).toHaveValue('');
    expect(rpc.mock.calls.filter(([name])=>name==='club_task_create_v2')).toHaveLength(1);
  }finally{hidden.mockRestore()}
});

const a={id:club,name:'CLB A'}, b={id:booking,name:'CLB B'};
function WorkTab(){
  const work=useTaskClubs('me');
  return work.list.length ? <ClubTasks {...work} chat={id=><p>room-{id}</p>}/> : null;
}

function roster(initial:typeof a[]){
  let list=initial;
  rpc.mockImplementation(async(name,args)=>name==='club_task_clubs_v1'
    ? {data:list} : {data:{...data,club:args.p_club}});
  render(<WorkTab/>);
  return async(next:typeof a[])=>{
    list=next;
    await act(async()=>{fireEvent(window,new Event('online'));});
  };
}
it.each(['direct','empty','failed'] as const)('requires selection after losing B via %s and never opens A on its own',async mode=>{
  const refresh=roster([a,b]);
  fireEvent.click(await screen.findByText(b.name));
  await screen.findByText('room-'+b.id);
  expect(await screen.findByText('clubTasks.create')).toBeVisible();
  if(mode==='empty')await refresh([]);
  if(mode==='failed'){
    rpc.mockRejectedValueOnce(new Error('failed'));
    await refresh([b]);
  }
  await refresh([a]);
  expect(screen.queryByText('room-'+b.id)).toBeNull();
  expect(screen.queryByText('room-'+a.id)).toBeNull();
  expect(screen.queryByText('clubTasks.create')).toBeNull();
  expect(screen.getByText('clubTasks.chooseClub')).toBeVisible();
  expect(rpc.mock.calls.filter(([n,args])=>n==='club_task_board_v1'&&args.p_club===a.id)).toHaveLength(0);
  await refresh([a,b]);
  expect(screen.queryByText('room-'+b.id)).toBeNull();
  await refresh([a]);
  fireEvent.click(screen.getByRole('button',{name:a.name}));
  expect(await screen.findByText('room-'+a.id)).toBeVisible();
});
it('keeps an initial single club when access expands and requires a choice if that club disappears',async()=>{
  const refresh=roster([b]);
  await screen.findByText('room-'+b.id);
  await refresh([a,b]);
  expect(screen.getByRole('button',{name:b.name})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByText('room-'+b.id)).toBeVisible();
  await refresh([a]);
  expect(screen.queryByText('room-'+a.id)).toBeNull();
});
it('never takes a choice on behalf of someone offered two clubs',async()=>{
  const refresh=roster([a,b]);
  await screen.findByText(a.name);
  await refresh([b]);
  expect(screen.queryByText('room-'+b.id)).toBeNull();
  expect(screen.getByRole('button',{name:b.name})).toBeVisible();
});

const namesakes=[data.people[0],{...data.people[0],id:booking,user:club}];
it('distinguishes namesakes in booking review without changing the assignment payload',async()=>{
  rpc.mockResolvedValueOnce({data:{...data,people:namesakes}});
  await approved();
  expect(screen.getByRole('region',{name:'clubTasks.reviewSummary'})).toHaveTextContent('An · #000001');
  expect(screen.getByLabelText('clubTasks.recipient')).toHaveTextContent('An · #000002');
  fireEvent.click(screen.getByText('clubTasks.assign'));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith('club_task_create_v2',expect.objectContaining({
    p_member:club,p_user:booking,p_description:'Review capacity'
  })));
});
it.each(['rename','department','namesake','account'])('discards the selected recipient and review on %s',async reason=>{
  await approved();
  const people=reason==='namesake'?namesakes:[{...data.people[0],...(
    reason==='rename'?{name:'Minh'}:reason==='account'?{user:club}:{dept:'floor'})}];
  rpc.mockResolvedValueOnce({data:{...data,people}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByText('clubTasks.assign')).toBeDisabled();
  expect(screen.getByRole('textbox')).toHaveValue('Review capacity');
});
it('separates identical names for delegation and transfer even with a shared short suffix',async()=>{
  const other={...namesakes[1],id:club.slice(0,-8)+'12000001'};
  const task={...taskRow(11,'working',false,true),member:booking};
  rpc.mockResolvedValueOnce({data:{...data,owner:true,people:[namesakes[0],other],tasks:[task]}});
  render(<TaskWorkspace club={club}/>);
  const transfer=await screen.findByLabelText('clubTasks.transfer');
  expect(transfer).toHaveTextContent('An · #00000001');
  expect(transfer).toHaveTextContent('An · #12000001');
  fireEvent.change(transfer,{target:{value:club}});
  fireEvent.click(screen.getByText('clubTasks.leaders'));
  fireEvent.change(screen.getByLabelText('clubTasks.department'),{target:{value:'service'}});
  expect(screen.getByRole('button',{name:/grant · An · #12000001/})).toBeVisible();
  rpc.mockResolvedValueOnce({data:{...data,owner:true,people:[{...namesakes[0],name:'Mai'},other],tasks:[task]}});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(transfer).toHaveValue('');
  expect(screen.queryByRole('button',{name:'clubTasks.transfer'})).toBeNull();
});

it('marks only the active DM participant and requires a manual role choice before assigning',async()=>{
 const second='00000000-0000-4000-8000-000000000003';
 const other='00000000-0000-4000-8000-000000000004';
 const first=data.people[0];
 const people=[first,{...first,id:second,dept:'dealer'},{...first,id:other,user:other}];
 rpc.mockImplementation(async name=>name==='club_task_board_v1'?{data:{...data,people}}:{data:booking});
 render(<TaskWorkspace club={club} origin={{room:'dm:'+booking,seq:12}}/>);
 fireEvent.click(await screen.findByText('clubTasks.create'));
 const picker=screen.getByLabelText('clubTasks.recipient') as HTMLSelectElement;
 expect(picker.value).toBe('');
 expect(Array.from(picker.options,o=>o.textContent?.includes('workChat.peer'))).toEqual([false,true,true,false]);
 expect(screen.getByText('clubTasks.assign')).toBeDisabled();
 fireEvent.change(picker,{target:{value:second}});
 expect(screen.getByRole('status')).toHaveTextContent('workChat.peer');
 expect(screen.getByRole('status')).toHaveTextContent('clubTasks.dealer');
 fireEvent.change(screen.getByLabelText('clubTasks.description'),{target:{value:'Check seats'}});
 fireEvent.click(screen.getByText('clubTasks.assign'));
 await screen.findByText('clubTasks.saved');
 expect(rpc.mock.calls.filter(([name])=>name==='club_task_create_v2')).toEqual([
   ['club_task_create_v2',expect.objectContaining({p_member:second,p_user:booking,p_dept:'dealer',p_key:'dm:'+booking,p_seq:12,p_description:'Check seats'})],
 ]);
});

it('uses the verified member per revision for namesake search and handoff history',async()=>{
 const event={action:'create',actor:'abcdefff-1111-4111-8111-111111111111',at:'2026-12-30T00:00:00Z',evidence:null};
 const task={...orphan,name:'An',member:booking,history:[
   {...event,recipientName:'An',recipientMember:club},
   {...event,action:'transfer',recipientName:'An',recipientMember:booking},
   {...event,action:'accept',actor:club}
 ]};
 const second={...task,id:club,member:club,description:'Other task',code:3,history:[]};
 rpc.mockResolvedValue({data:{...data,people:namesakes,tasks:[task,second]}});
 render(<TaskWorkspace club={club}/>);
 const search=await screen.findByLabelText('clubTasks.findTask');
 fireEvent.change(search,{target:{value:'#000002'}});
 expect(screen.getAllByRole('article')).toHaveLength(1);
 expect(screen.getByText(/An · #000002 · clubTasks.working/)).toBeVisible();
 expect(screen.queryByText('Other task')).toBeNull();
 fireEvent.click(screen.getByText('clubTasks.history'));
 const entries=screen.getAllByRole('listitem');
 expect(entries[0]).toHaveTextContent('clubTasks.recipient · An · #000001');
 expect(entries[1]).toHaveTextContent('clubTasks.recipient · An · #000002');
 expect(entries[2]).toHaveTextContent('clubTasks.accept · An · #000002');
 expect(entries[0]).not.toHaveTextContent('abcdefff');
 expect(rpc).toHaveBeenCalledTimes(1);
});
it('does not infer a prior recipient from the current roster when a historical match is absent',async()=>{
 const event={action:'transfer',actor:club,at:'2026-12-30T00:00:00Z',evidence:null};
 const task={...orphan,name:null,history:[
   {...event,recipientName:'An'},
   {...event,recipientName:null,recipientMember:null},
   {...event,recipientName:'Prior',recipientMember:club},
   {...event,recipientName:'An',recipientMember:booking}
 ]};
 rpc.mockResolvedValue({data:{...data,people:[namesakes[0],{...namesakes[1],dept:'dealer'}],tasks:[task]}});
 render(<TaskWorkspace club={club}/>);
 fireEvent.click(await screen.findByText('clubTasks.history'));
 const entries=screen.getAllByRole('listitem');
 expect(entries[0]).toHaveTextContent('clubTasks.recipient · An');
 expect(entries[1]).toHaveTextContent('clubTasks.recipient · —');
 expect(entries[2]).toHaveTextContent('clubTasks.recipient · Prior');
 for(const entry of entries)expect(entry.textContent).not.toContain('#');
 expect(screen.queryByText(/#000001 · clubTasks.working/)).toBeNull();
});
it.each([0,408,429,502,503,504])('restores only internal fields after temporary board failure %i',async status=>{
  await approved();
  rpc.mockResolvedValueOnce({error:{message:'temporary'},status});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByDisplayValue('Review capacity')).toBeNull();
  fireEvent.click(screen.getByText('clubTasks.retry'));
  expect(await screen.findByLabelText('clubTasks.description')).toHaveValue('Review capacity');
  expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(rpc.mock.calls.every(([name])=>name==='club_task_board_v1')).toBe(true);
});
it.each(['denied','scope','authority','invalid'])('forgets the internal draft after temporary failure then %s',async reason=>{
  await approved();
  rpc.mockResolvedValueOnce({error:{},status:503}).mockResolvedValueOnce(
    reason==='denied'?{error:{code:'42501'},status:503}:
    reason==='scope'?{data:{...data,club:booking}}:
    reason==='authority'?{data:{...data,people:[]}}:{data:{}});
  for(let n=0;n<3;n++)await act(async()=>{fireEvent(window,new Event('online'))});
  expect(await screen.findByLabelText('clubTasks.description')).toHaveValue('');
  expect(rpc.mock.calls.every(([name])=>name==='club_task_board_v1')).toBe(true);
});
it.each([false,true])('checks task revision before restoring evidence after temporary failure (changed %s)',async changed=>{
  const {task,board}=await evidenceDraft();
  rpc.mockResolvedValueOnce({error:{},status:504});
  await act(async()=>{fireEvent(window,new Event('online'))});
  expect(screen.queryByDisplayValue('UNSENT-71')).toBeNull();
  if(changed)rpc.mockResolvedValueOnce({data:{...board,tasks:[{...task,revision:2}]}});
  fireEvent.click(screen.getByText('clubTasks.retry'));
  expect(await screen.findByLabelText('clubTasks.evidence')).toHaveValue(changed?'':'UNSENT-71');
  expect(rpc.mock.calls.every(([name])=>name==='club_task_board_v1')).toBe(true);
});
it('keeps a timed-out board hidden until a new read and ignores its late response',async()=>{
  await approved();
  let finish!:(value:unknown)=>void;
  rpc.mockImplementationOnce(()=>new Promise(done=>{finish=done}));
  vi.useFakeTimers();
  try{
    fireEvent(window,new Event('online'));
    await act(async()=>vi.advanceTimersByTimeAsync(12000));
    expect(screen.queryByDisplayValue('Review capacity')).toBeNull();
    await act(async()=>{fireEvent.click(screen.getByText('clubTasks.retry'))});
    expect(screen.getByLabelText('clubTasks.description')).toHaveValue('Review capacity');
    await act(async()=>finish({data:{...data,club:booking}}));
    expect(screen.getByLabelText('clubTasks.description')).toHaveValue('Review capacity');
    expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
    expect(rpc.mock.calls.every(([name])=>name==='club_task_board_v1')).toBe(true);
  }finally{vi.useRealTimers()}
});

it('keeps the deadline preview, reviewed instant and submitted UTC value aligned on restore, edits and reset',async()=>{
 render(<TaskWorkspace club={club} booking={booking}/>);
 fireEvent.click(await screen.findByText('clubTasks.create'));
 fireEvent.change(screen.getByLabelText('clubTasks.description'),{target:{value:'Check seats'}});
 const setDue=(value:string)=>fireEvent.change(screen.getByLabelText('clubTasks.due'),{target:{value}});
 const first='2030-04-03T18:30',next='2030-03-04T18:30';
 setDue(first);
 const preview=()=>document.querySelector('form time[datetime]');
 expect(preview()).toHaveAttribute('datetime',new Date(first).toISOString());
 const hidden=vi.spyOn(document,'hidden','get');
 try{
  hidden.mockReturnValue(true);fireEvent(document,new Event('visibilitychange'));
  hidden.mockReturnValue(false);fireEvent(document,new Event('visibilitychange'));
  await screen.findByDisplayValue(first);
  expect(preview()).toHaveAttribute('datetime',new Date(first).toISOString());
 }finally{hidden.mockRestore()}
 fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:club}});
 fireEvent.click(screen.getByRole('checkbox'));
 const summary=()=>screen.getByRole('region',{name:'clubTasks.reviewSummary'}).querySelector('time');
 expect(summary()?.textContent).toBe(preview()?.textContent);
 setDue('');
 expect(screen.getByRole('checkbox')).not.toBeChecked();
 expect(preview()).toBeNull();
 setDue(next);
 fireEvent.click(screen.getByRole('checkbox'));
 expect(summary()).toHaveAttribute('datetime',new Date(next).toISOString());
 expect(summary()?.textContent).toBe(preview()?.textContent);
 fireEvent.click(screen.getByText('clubTasks.assign'));
 await screen.findByText('clubTasks.saved');
 await waitFor(()=>expect(preview()).toBeNull());
 expect(rpc).toHaveBeenCalledWith('club_task_create_v2',expect.objectContaining({p_due:new Date(next).toISOString()}));
});

it('shows only pending dealer assignments for the current membership and removes accepted work',async()=>{
 const own={...taskRow(21,'assigned',true),dept:'dealer'};
 const tasks=[own,{...own,id:booking,member:booking,description:'Other membership'},
   {...own,...taskRow(22,'assigned',false,true),dept:'dealer'},taskRow(23,'assigned',true),
   {...taskRow(24,'accepted',true),dept:'dealer'}];
 rpc.mockResolvedValue({data:{...data,people:[],tasks}});
 render(<TaskWorkspace club={club} pendingDealer={club}/>);
 await screen.findByText(own.description);
 expect(screen.getAllByRole('article')).toHaveLength(1);
 expect(screen.getByRole('button',{name:/clubTasks.pendingDealer 1/})).toHaveAttribute('aria-pressed','true');
 rpc.mockResolvedValue({data:{...data,people:[],tasks:[{...own,state:'accepted',revision:2}]}});
 await act(async()=>{fireEvent(window,new Event('online'))});
 expect(screen.queryByRole('article')).toBeNull();
 await toggleFilter('myTasks');
 expect(screen.getByText(own.description)).toBeVisible();
});
