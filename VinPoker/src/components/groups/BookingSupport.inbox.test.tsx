import {MemoryRouter} from 'react-router-dom';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {BookingSupport} from './BookingSupport';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{bookingPersonalReads:true,chatInboxSummary:true}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string,args?:Record<string,number>)=>
  key==='inboxSummary.totals'?args?.count+' messages in '+args?.conversations+' chats':key})}));

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function queue(){
  return {club:id(1),owner:false,agents:[{id:id(7),user:id(8),name:'Đức Minh',enabled:true}],
    items:['new','waiting','working','closed'].map((state,i)=>({
      id:id(i+10),state,guest:['Lan','Hà','Giang','Quân'][i],tour:i===1?'Giải mở rộng':'Main Event',
      revision:1,assignee:i===1?id(8):null,mine:false,canManage:false,unread:[0,3,0,2][i]
    }))};
}
let data=queue();
beforeEach(()=>{
  data=queue();
  rpc.mockReset().mockImplementation(async(name,{p_club:club}={})=>{
    if(name==='booking_support_clubs_v1')return {data:[{id:id(1),name:'Lotus',owner:false},{id:id(2),name:'River',owner:false}]};
    if(name==='booking_support_queue_v2')return {data:club===id(1)?data:{...queue(),club,items:[{...queue().items[0],guest:'Chi'}]}};
    throw Error('unexpected write or thread read');
  });
});
async function start(){
  const view=render(<BookingSupport actor={id(90)}/>,{wrapper:MemoryRouter});
  fireEvent.click(await screen.findByText('Lotus'));
  await screen.findByText('Lan');
  return view;
}
it('separates personal unread messages and conversations from unresolved requests across refresh',async()=>{
  await start();
  fireEvent.click(screen.getByRole('button',{name:'5 messages in 2 chats'}));
  expect(screen.queryByText('Lan')).toBeNull();
  expect(screen.getByText('Hà')).toBeVisible();
  expect(screen.getByText('Quân')).toBeVisible();
  data.items.forEach(i=>{i.unread=0});
  await act(async()=>{window.dispatchEvent(new Event('online'))});
  expect(await screen.findByRole('button',{name:'0 messages in 0 chats'})).toHaveAttribute('aria-pressed','true');
  expect(screen.queryByText('Hà')).toBeNull();
  fireEvent.click(screen.getByText('bookingSupport.pending · 3'));
  expect(screen.getByText('Hà')).toBeVisible();
  expect(screen.getByText('Lan')).toBeVisible();
  expect(screen.queryByText('Quân')).toBeNull();
  expect(rpc.mock.calls.map(([n])=>n)).toEqual(['booking_support_clubs_v1','booking_support_queue_v2','booking_support_queue_v2']);
});
it('searches visible names and tournaments locally, preserves queue totals and resets on club change',async()=>{
  await start();
  const input=screen.getByRole('searchbox');
  for(const value of ['duc minh','giai mo rong','Hà ']){
    fireEvent.change(input,{target:{value}});
    expect(screen.getByText('Hà')).toBeVisible();
    expect(screen.queryByText('Giang')).toBeNull();
    expect(screen.getByText('bookingSupport.pending · 3')).toBeVisible();
  }
  fireEvent.change(input,{target:{value:'quan'}});
  expect(screen.getByText('bookingSupport.noMatch')).toBeVisible();
  fireEvent.click(screen.getByText('bookingSupport.history'));
  expect(screen.getByText('Quân')).toBeVisible();
  expect(rpc.mock.calls).toHaveLength(2);
  fireEvent.click(screen.getByText('River'));
  expect(await screen.findByRole('searchbox')).toHaveValue('');
  expect(screen.getByText('Chi')).toBeVisible();
  expect(screen.queryByText('Quân')).toBeNull();
});
it('clears search on lost authorization and never substitutes zero for missing read counts',async()=>{
  await start();
  fireEvent.change(screen.getByRole('searchbox'),{target:{value:'Giang'}});
  rpc.mockResolvedValueOnce({data:{...data,items:[{...data.items[0],unread:undefined}]}});
  window.dispatchEvent(new Event('online'));
  await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible());
  expect(screen.queryByText(/messages in/)).toBeNull();
  fireEvent.click(screen.getByText('chatInbox.retry'));
  expect(await screen.findByRole('searchbox')).toHaveValue('');
});

it('suspends embedded queue polling after refusal until access is checked again',async()=>{
  const onAccess=vi.fn();
  vi.useFakeTimers();
  const view=render(<BookingSupport actor={id(90)} onAccess={onAccess}/>,{wrapper:MemoryRouter});
  try{
    await act(async()=>{});
    await act(async()=>{fireEvent.click(screen.getByText('Lotus'))});
    expect(screen.getByText('Lan')).toBeVisible();
    rpc.mockClear();
    rpc.mockResolvedValueOnce({status:403,error:{code:'42501'}});
    await act(()=>vi.advanceTimersByTimeAsync(15000));
    expect(screen.getByRole('alert')).toHaveTextContent('bookingSupport.accessError');
    expect(screen.queryByText('Lan')).toBeNull();
    expect(screen.queryByText('Lotus')).toBeNull();
    await act(()=>vi.advanceTimersByTimeAsync(45000));
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValueOnce({data:[]});
    await act(async()=>{fireEvent.click(screen.getByText('chatInbox.retry'))});
    expect(onAccess).toHaveBeenLastCalledWith(false);
    expect(rpc.mock.calls.map(([name])=>name)).toEqual(['booking_support_queue_v2','booking_support_clubs_v1']);
  }finally{view.unmount();vi.useRealTimers()}
});
