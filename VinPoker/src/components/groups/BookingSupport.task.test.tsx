import {MemoryRouter} from 'react-router-dom';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookingSupport} from './BookingSupport';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{clubTasks:true}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const club=id(1),chat=id(2),user=id(3),member=id(4);
let allowed:boolean,second:boolean,duplicate:boolean;
beforeEach(()=>{
  allowed=true;second=false;duplicate=false;
  rpc.mockReset().mockImplementation(async (name,args)=>{
    if(name==='booking_support_clubs_v1')return {data:[{id:club,name:'Lotus',owner:false}]};
    if(args.p_club!==club)throw Error('unexpected club');
    if(name==='booking_support_queue_v1')return {data:{club,owner:false,agents:[],items:[
      ...(duplicate?[{id:id(1200000002),guest:'Guest',tour:'Flight B',state:'new',mine:false,assignee:null,revision:0,canManage:false}]:[]),
      {id:chat,guest:'Guest',tour:'Flight B',state:'new',mine:false,assignee:null,revision:0,canManage:false}
    ]}};
    if(name==='booking_support_thread_v1')return {data:[
      {id:id(5),guest:true,kind:'text',created_at:'2026-12-21T10:00:00Z',body:'PRIVATE GUEST'},
      ...(second?[{id:id(9),guest:true,kind:'text',created_at:'2026-12-21T10:00:15Z',body:'PRIVATE SECOND'}]:[]),
      {id:id(6),guest:false,kind:'text',created_at:'2026-12-21T10:01:00Z',body:'Staff reply'},
      {id:id(7),guest:true,kind:'image',created_at:'2026-12-21T10:02:00Z',body:null},
    ]};
    if(name==='club_task_board_v1')return {data:{club,owner:false,tasks:[],people:allowed?[{id:member,user,dept:'service',name:'Mai',leads:[]}]:[]}};
    if(name==='club_task_create_v2')return {data:id(8)};
    throw Error('unexpected '+name);
  });
});
afterEach(cleanup);

async function open(){
  render(<BookingSupport/>,{wrapper:MemoryRouter});
  fireEvent.click(await screen.findByText('Lotus'));
  fireEvent.click(await screen.findByText('Guest'));
  await screen.findByText('PRIVATE GUEST');
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith('club_task_board_v1',{p_club:club}));
}

it('offers a shortcut on guest text only, preserving review and excluding the message from the command',async()=>{
  await open();
  const shortcut=await screen.findByRole('button',{name:/clubTasks.create/});
  expect(shortcut.closest('[data-find-id]')).toHaveAttribute('data-find-id',id(5));
  fireEvent.click(shortcut);
  const recipient=screen.getByLabelText('clubTasks.recipient');
  expect(recipient).toHaveFocus();
  const text=screen.getByLabelText('clubTasks.description');
  expect(text).toBeVisible();
  expect(text).toHaveValue('');
  fireEvent.change(recipient,{target:{value:member}});
  fireEvent.change(text,{target:{value:'Confirm seats'}});
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(text,{target:{value:'Check capacity'}});
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  const submit=screen.getByRole('button',{name:'clubTasks.assign'});
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(submit);
  await screen.findByText('clubTasks.saved');
  expect(rpc.mock.calls.filter(([name])=>name==='club_task_create_v2')).toEqual([['club_task_create_v2',{
    p_club:club,p_booking:chat,p_user:user,p_member:member,p_dept:'service',p_reviewed:true,p_priority:'normal',
    p_description:'Check capacity',p_due:null,p_request:expect.any(String),p_key:null,p_seq:null
  }]]);
  expect(rpc.mock.calls.some(([name])=>name==='booking_support_act_v1')).toBe(false);
});
it('keeps the shortcut hidden from agents with no eligible recipients',async()=>{
  allowed=false;
  await open();
  expect(screen.queryByRole('button',{name:/clubTasks.create/})).toBeNull();
  expect(screen.queryByLabelText('clubTasks.description')).toBeNull();
});

it('keeps the draft but requires fresh approval for another guest message in the same minute',async()=>{
  second=true;
  await open();
  const shortcuts=await screen.findAllByRole('button',{name:/clubTasks.create/});
  expect(shortcuts).toHaveLength(2);
  fireEvent.click(shortcuts[0]);
  const description=screen.getByLabelText('clubTasks.description');
  fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:member}});
  fireEvent.change(description,{target:{value:'Confirm capacity'}});
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(shortcuts[1]);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(description).toHaveValue('Confirm capacity');
  expect(shortcuts[0]).toHaveAttribute('aria-pressed','false');
  expect(shortcuts[1]).toHaveAttribute('aria-pressed','true');
  expect(description.closest('form')?.querySelector('time')).toHaveAttribute('datetime','2026-12-21T10:00:15Z');
  expect(description.closest('form')).not.toHaveTextContent('PRIVATE');
  const submit=screen.getByRole('button',{name:'clubTasks.assign'});
  expect(submit).toBeDisabled();
  fireEvent.click(submit);
  expect(rpc.mock.calls.some(([n])=>n==='club_task_create_v2')).toBe(false);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(submit);
  await screen.findByText('clubTasks.saved');
  await waitFor(()=>expect(shortcuts[1]).toHaveAttribute('aria-pressed','false'));
  expect(description.closest('form')?.querySelector('time')).toBeNull();
  const commands=rpc.mock.calls.filter(([n])=>n==='club_task_create_v2');
  expect(commands).toHaveLength(1);
  expect(JSON.stringify(commands)).not.toMatch(/PRIVATE|10:00:15|000000000009/);
  expect(rpc.mock.calls.some(([n])=>n==='booking_support_act_v1')).toBe(false);
});

it.each([false,true])('resumes unsent booking tasks only after a new board read (revoked=%s)',async revoked=>{
  await open();
  fireEvent.click(await screen.findByRole('button',{name:/clubTasks.create/}));
  fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:member}});
  fireEvent.change(screen.getByLabelText('clubTasks.description'),{target:{value:'Check capacity'}});
  fireEvent.change(screen.getByLabelText('clubTasks.priority'),{target:{value:'high'}});
  fireEvent.click(screen.getByRole('checkbox'));
  const online=vi.spyOn(navigator,'onLine','get');
  try{
    online.mockReturnValue(false);
    fireEvent(window,new Event('offline'));
    expect(screen.queryByDisplayValue('Check capacity')).toBeNull();
    allowed=!revoked;
    online.mockReturnValue(true);
    fireEvent(window,new Event('online'));
    await screen.findByText('PRIVATE GUEST');
    await waitFor(()=>expect(rpc.mock.calls.filter(([n])=>n==='club_task_board_v1').length).toBeGreaterThan(1));
    if(revoked){
      expect(screen.queryByDisplayValue('Check capacity')).toBeNull();
      allowed=true;
      fireEvent(window,new Event('online'));
      expect(await screen.findByLabelText('clubTasks.description')).toHaveValue('');
    }else{
      expect(await screen.findByDisplayValue('Check capacity')).toBeVisible();
      expect(screen.getByLabelText('clubTasks.priority')).toHaveValue('high');
      expect(screen.getByLabelText('clubTasks.recipient')).toHaveValue('');
      expect(screen.getByRole('checkbox')).not.toBeChecked();
      expect(screen.getByText('clubTasks.assign')).toBeDisabled();
    }
    expect(rpc.mock.calls.some(([n])=>n==='club_task_create_v2')).toBe(false);
  }finally{online.mockRestore()}
});

it('keeps same-guest tickets distinct through filtering, review and assignment',async()=>{
 duplicate=true;
 render(<BookingSupport/>,{wrapper:MemoryRouter});
 fireEvent.click(await screen.findByText('Lotus'));
 const code=await screen.findByText('#1200000002');
 expect(code).toBeVisible();
 expect(screen.getByText('#0000000002')).toBeVisible();
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'#1200000002'}});
 expect(screen.getAllByText('Guest')).toHaveLength(1);
 fireEvent.click(screen.getByText('Guest'));
 await screen.findByText('PRIVATE GUEST');
 expect(screen.getByText('#1200000002')).toBeVisible();
 fireEvent.click(await screen.findByRole('button',{name:/clubTasks.create/}));
 fireEvent.change(screen.getByLabelText('clubTasks.recipient'),{target:{value:member}});
 fireEvent.change(screen.getByLabelText('clubTasks.description'),{target:{value:'Check capacity'}});
 fireEvent.click(screen.getByRole('checkbox'));
 expect(screen.getByRole('region',{name:'clubTasks.reviewSummary'})).toHaveTextContent('#1200000002');
 fireEvent.click(screen.getByRole('button',{name:'clubTasks.assign'}));
 await screen.findByText('clubTasks.saved');
 const commands=rpc.mock.calls.filter(([name])=>name==='club_task_create_v2');
 expect(commands).toEqual([['club_task_create_v2',expect.objectContaining({p_booking:id(1200000002),p_description:'Check capacity'})]]);
 expect(JSON.stringify(commands)).not.toMatch(/PRIVATE|#1200000002|Guest|Flight B/);
});

it.each([false,true])('keeps retry identity after reconnect only while still authorized (revoked=%s)',async revoked=>{
  const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(true);
  const commands=()=>rpc.mock.calls.filter(([name])=>name==='club_task_create_v2').map(([,args])=>args);
  async function review(){
    fireEvent.click(await screen.findByRole('button',{name:/clubTasks.create/}));
    const recipient=screen.getByLabelText('clubTasks.recipient');
    const text=screen.getByLabelText('clubTasks.description');
    expect(recipient).toHaveValue('');
    expect(text).toHaveValue('');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    fireEvent.change(recipient,{target:{value:member}});
    fireEvent.change(text,{target:{value:'Check capacity'}});
    fireEvent.click(screen.getByRole('checkbox'));
    return screen.getByRole('button',{name:'clubTasks.assign'});
  }
  try{
    await open();
    const first=await review();
    rpc.mockRejectedValueOnce(new TypeError('reply lost'));
    fireEvent.click(first);
    await screen.findByText('clubTasks.changed');
    online.mockReturnValue(false);
    fireEvent(window,new Event('offline'));
    expect(screen.queryByLabelText('clubTasks.description')).toBeNull();
    allowed=!revoked;
    online.mockReturnValue(true);
    fireEvent(window,new Event('online'));
    await screen.findByText('PRIVATE GUEST');
    if(revoked){
      await waitFor(()=>expect(rpc.mock.calls.filter(([n])=>n==='club_task_board_v1').length).toBeGreaterThan(2));
      expect(screen.queryByLabelText('clubTasks.description')).toBeNull();
      allowed=true;
      fireEvent(window,new Event('online'));
    }
    const retry=await review();
    expect(commands()).toHaveLength(1);
    fireEvent.click(retry);
    await screen.findByText('clubTasks.saved');
    expect(commands()).toHaveLength(2);
    expect(commands()[0].p_request).toBeTruthy();
    expect(commands()[0].p_request===commands()[1].p_request).toBe(!revoked);
  }finally{online.mockRestore()}
});
