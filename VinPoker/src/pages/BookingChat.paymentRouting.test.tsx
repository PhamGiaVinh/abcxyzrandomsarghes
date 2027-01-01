import { FEATURES } from "@/lib/featureFlags";
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h=vi.hoisted(()=>({
  metadata:null as unknown, update:vi.fn() as (payload:unknown)=>void,status:vi.fn() as (status:string)=>void,
  insert:vi.fn() as (payload:unknown)=>void,
  tour:'b1150000-0000-4000-8000-000000000001',club:'b1150000-0000-4000-8000-000000000002',
  player:'b1150000-0000-4000-8000-000000000003',chat:'b1150000-0000-4000-8000-000000000004',
  auth:{user:{id:'owner'},session:{access_token:'TEST-booking-session'},loading:false,isAdmin:false},
  nav:vi.fn(),write:vi.fn(),read:vi.fn(),chatTour:'',registrationError:false,
  registrations:[] as Record<string,unknown>[],tourReply:null as null|Promise<unknown>,
  closeReply:null as null|{data:unknown;error:unknown},
  archivedAt:null as string|null,compress:vi.fn(),upload:vi.fn(),
  mutationFilters:vi.fn(),messageReply:null as null|{data:unknown;error:unknown}|Promise<{data:unknown;error:null}>,
  receipt:vi.fn(),history:vi.fn(), personal:false, receptionist:true,chatMissing:false,rpc:vi.fn(),
}));
vi.mock('@/hooks/useBookingSeen',async importOriginal=>({
  ...await importOriginal<typeof import('@/hooks/useBookingSeen')>(),
  useBookingSeen:vi.fn((await importOriginal<typeof import('@/hooks/useBookingSeen')>()).useBookingSeen),
  get personalBookingReads(){return h.personal;}
}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>h.auth}));
vi.mock('react-router-dom',()=>({useNavigate:()=>h.nav,useParams:()=>({tournamentId:h.tour}),
  useSearchParams:()=>[new URLSearchParams(h.receptionist?{asReceptionist:h.chat}:{})],Navigate:()=>null,
  Link:({to,children,...props}:{to:string;children:React.ReactNode})=><a href={to} {...props}>{children}</a>}));
const language=vi.hoisted(()=>({code:'vi'}));
vi.mock('react-i18next',async()=>{
  const locales=import.meta.glob('../i18n/locales/*.json',{eager:true,import:'default'}) as Record<string,{bookingDesk:Record<string,string>}>;
  return {useTranslation:()=>({t:(key:string)=>key.startsWith('bookingDesk.')
    ?locales['../i18n/locales/'+language.code+'.json'].bookingDesk[key.slice('bookingDesk.'.length)]:key})};
});
vi.mock('@/lib/notifySound',()=>({playNotifySound:vi.fn()}));
vi.mock('@/lib/compressImage',()=>({compressImage:(...args:unknown[])=>h.compress(...args)}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
  from:(table:string)=>{
    const filters:Record<string,unknown>={};let mutation=false;
    const answer=()=>{
      if(mutation){h.mutationFilters(table,{...filters});return Promise.resolve(h.closeReply??{data:null,error:null});}
      h.read(table,{...filters});
      if(table==='chat_messages' && filters.id)return Promise.resolve(h.receipt(filters));
      if(table==='chat_messages' && h.personal)return Promise.resolve(h.history(filters));
      if(table==='tournaments')return h.tourReply??Promise.resolve({data:{id:h.tour,club_id:h.club,name:'TEST Booking',club:{id:h.club,name:'TEST Club',owner_id:'owner'}},error:null});
      if(table==='booking_chats' && h.metadata)return Promise.resolve(h.metadata);
      if(table==='booking_chats')return Promise.resolve({data:h.chatMissing?null:{id:h.chat,tournament_id:h.chatTour||h.tour,club_id:h.club,player_id:h.player,status:'open',payment_confirmed:true,archived_at:h.archivedAt},error:null});
      if(table==='tournament_registrations')return Promise.resolve({data:h.registrationError?null:h.registrations,error:h.registrationError?{message:'network unavailable'}:null});
      if(table==='profiles')return Promise.resolve({data:null,error:null});
      return Promise.resolve({data:[],error:null});
    };
    const q={or:(cursor:string)=>{filters.cursor=cursor;return q;},limit:(n:number)=>{filters.limit=n;return q;},select:()=>q,eq:(key:string,value:unknown)=>{filters[key]=value;return q;},order:()=>q,in:()=>q,
      maybeSingle:answer,single:answer,abortSignal:()=>q,
      insert:(value:unknown)=>{mutation=true;h.write(table,'insert',value);return q;},
      update:(value:unknown)=>{mutation=true;h.write(table,'update',value);return q;},
      then:(resolve:(value:unknown)=>unknown,reject?:(error:unknown)=>unknown)=>
        (mutation?Promise.resolve(table==='chat_messages'?(h.messageReply??{data:[],error:null}):{data:[],error:null}):answer()).then(resolve,reject)};
    return q;
  },channel:()=>{const channel={
    on:(_type:string,filter:{event:string;table:string},cb:typeof h.insert)=>{
      if(filter.event==='INSERT' && filter.table==='chat_messages') h.insert=cb;
      if(filter.event==='UPDATE' && filter.table==='booking_chats') h.update=cb;
      return channel;
    },
    subscribe:(fn:typeof h.status)=>{h.status=fn;return channel;},
  };return channel;},removeChannel:vi.fn(),
  storage:{from:(bucket:string)=>({upload:(...args:unknown[])=>h.upload(bucket,...args),getPublicUrl:()=>({data:{publicUrl:'http://127.0.0.1/TEST-only-image.png'}})})},
  rpc:(...args:unknown[])=>{const result=Promise.resolve(h.rpc(...args));return Object.assign(result,{abortSignal:()=>result});},
}}));
import BookingChat from './BookingChat';
const reg=(id:string,reference:string)=>({id,reference_code:reference,player_id:h.player,tournament_id:h.tour,club_id:h.club,status:'pending',committed_at:'2026-10-20T01:00:00Z'});
beforeEach(()=>{Object.assign(FEATURES,{bookingPrivateUploads:true});language.code='vi';HTMLElement.prototype.scrollTo=vi.fn();h.nav.mockClear();h.write.mockClear();h.read.mockClear();h.chatTour='';h.registrationError=false;h.tourReply=null;h.closeReply=null;
  h.archivedAt=null;h.compress.mockReset();h.compress.mockImplementation(async(file:File)=>file);h.upload.mockReset();h.upload.mockResolvedValue({error:null});
  h.mutationFilters.mockClear();h.messageReply=null;
  h.metadata=null;h.personal=false;h.history.mockReset();h.receptionist=true;h.chatMissing=false;h.rpc.mockReset();
  h.auth={user:{id:'owner'},session:{access_token:'TEST-booking-session'},loading:false,isAdmin:false};
  h.registrations=[reg('b1150000-0000-4000-8000-000000000011','TEST-BULLET-1'),reg('b1150000-0000-4000-8000-000000000012','TEST-BULLET-2')];});
afterEach(()=>{cleanup();Object.assign(FEATURES,{bookingPrivateUploads:false});});
describe('booking retry identity',()=>{
  beforeEach(()=>{
    sessionStorage.clear();
    Object.assign(FEATURES,{bookingSendRecovery:true});
    h.messageReply={data:null,error:{message:'connection lost'}};
    h.receipt.mockReset().mockReturnValue({data:null,error:null});
  });
  afterEach(()=>{sessionStorage.clear();Object.assign(FEATURES,{bookingSendRecovery:false});});
  const inserts=()=>h.write.mock.calls.filter(([table,op])=>table==='chat_messages'&&op==='insert').map(row=>row[2]);
  it('preserves multiline booking requests and sends only on plain Enter', async () => {
    render(<BookingChat/>);
    const field = await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(field, {target: {value: '予約'}});
    expect(fireEvent.keyDown(field, {key: 'Enter', shiftKey: true})).toBe(true);
    expect(inserts()).toHaveLength(0);
    const content = '予約\n19:30';
    fireEvent.change(field, {target: {value: content}});
    expect(field).toHaveValue(content);
    expect(fireEvent.keyDown(field, {key: 'Enter'})).toBe(false);
    await waitFor(() => expect(inserts()).toHaveLength(1));
    expect(inserts()[0]).toMatchObject({content});
  });

  it('keeps the draft while choosing IME candidates or holding Enter', async () => {
    render(<BookingChat/>);
    const field=await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(field,{target:{value:'予約'}});
    for (const key of [{isComposing:true}, {keyCode:229}, {repeat:true}]) {
      fireEvent.keyDown(field,{key:'Enter',...key});
      expect(field).toBeEnabled();
      expect(field).toHaveValue('予約');
    }
    expect(inserts()).toHaveLength(0);
  });

  it('restores only unsent text in the verified room during the same session',async()=>{
    const input=()=>screen.findByPlaceholderText('bookingChat.typeMsg');
    const first=render(<BookingChat/>);
    fireEvent.change(await input(),{target:{value:'PRIVATE DRAFT'}});
    first.unmount();
    expect(JSON.stringify(sessionStorage)).not.toContain('PRIVATE DRAFT');
    expect(JSON.stringify(localStorage)).not.toContain('PRIVATE DRAFT');
    const second=render(<BookingChat/>);
    expect(await input()).toHaveValue('PRIVATE DRAFT');
    second.unmount();
    h.auth.session={...h.auth.session};
    render(<BookingChat/>);
    expect(await input()).toHaveValue('');
    expect(inserts()).toHaveLength(0);
  });
  it('does not carry the reception draft to a different conversation or restore erased text',async()=>{
    const input=()=>screen.findByPlaceholderText('bookingChat.typeMsg');
    const first=render(<BookingChat/>);
    fireEvent.change(await input(),{target:{value:'PRIVATE DRAFT'}});
    first.unmount();
    const old=h.chat;
    try {
      h.chat='b1150000-0000-4000-8000-000000000099';
      const other=render(<BookingChat/>);
      expect(await input()).toHaveValue('');
      other.unmount();
    } finally { h.chat=old; }
    const back=render(<BookingChat/>);
    expect(await input()).toHaveValue('PRIVATE DRAFT');
    fireEvent.change(await input(),{target:{value:''}});
    back.unmount();
    render(<BookingChat/>);
    expect(await input()).toHaveValue('');
    expect(inserts()).toHaveLength(0);
  });
  async function submit(){
    const input=await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(input,{target:{value:'Private request'}});
    fireEvent.keyDown(input,{key:'Enter'});
    fireEvent.keyDown(input,{key:'Enter'});
    await screen.findByText('bookingRetry.check');
    expect(inserts()).toHaveLength(1);
    expect(JSON.stringify(sessionStorage)).not.toContain('Private request');
    return input;
  }
  it.each(['send','receipt'] as const)('releases a stalled booking %s without losing its identity or resending',async stage=>{
    const stalled=new Promise<{data:unknown;error:null}>(()=>{});
    h.messageReply=stage==='send'?stalled:null;
    if(stage==='receipt')h.receipt.mockReturnValueOnce(stalled);
    render(<BookingChat/>);
    const field=await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(field,{target:{value:'Private request'}});
    vi.useFakeTimers();
    try {
      fireEvent.keyDown(field,{key:'Enter'});
      await act(async()=>{
        await vi.waitFor(()=>expect(inserts()).toHaveLength(1));
        await vi.advanceTimersByTimeAsync(20001);
      });
      expect(screen.getByText('bookingRetry.failed')).toBeTruthy();
      expect(screen.queryByText('bookingRetry.wait')).toBeNull();
      expect(field).toHaveValue('Private request');
      expect(JSON.stringify(sessionStorage)).not.toContain('Private request');
      h.receipt.mockReturnValue({data:{...inserts()[0],created_at:new Date().toISOString()}});
      fireEvent.click(screen.getByText('bookingRetry.check'));
    } finally {
      vi.useRealTimers();
    }
    await waitFor(()=>expect(field).toHaveValue(''));
    expect(inserts()).toHaveLength(1);
    expect(sessionStorage.length).toBe(0);
  });
  it('unlocks a stalled private upload without publishing its late result',async()=>{
    Object.assign(FEATURES,{bookingPrivateUploads:true});
    const mounted=render(<BookingChat/>);
    await screen.findByPlaceholderText('bookingChat.typeMsg');
    let finish!:(result:{error:null})=>void;
    h.upload.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const input=mounted.container.querySelector('input[type=file]')!;
    const control=screen.getByLabelText('bookingChat.photoTip');
    vi.useFakeTimers();
    try {
      fireEvent.change(input,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});

      await act(async()=>{await vi.waitFor(()=>expect(h.upload).toHaveBeenCalledOnce());});
      expect(control).toBeDisabled();
      await act(async()=>{await vi.advanceTimersByTimeAsync(90001);});
      expect(control).toBeEnabled();
      await act(async()=>finish({error:null}));
      expect(h.write.mock.calls.filter(([,op])=>op==='insert')).toHaveLength(0);
      expect(h.upload).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('checks the exact receipt after remount, rejecting a different actor',async()=>{
    const view=render(<BookingChat/>);await submit();view.unmount();
    const retry=render(<BookingChat/>);
    expect(await screen.findByPlaceholderText('bookingChat.typeMsg')).toHaveValue('Private request');
    const receipt={...inserts()[0],created_at:new Date().toISOString()};
    h.receipt.mockReturnValueOnce({data:{...receipt,sender_id:h.player}}).mockReturnValue({data:receipt});
    fireEvent.click(await screen.findByText('bookingRetry.check'));
    await screen.findByText('bookingRetry.failed');
    expect(screen.queryByText('Private request', { selector: '[data-find-text]' })).toBeNull();
    fireEvent.click(screen.getByText('bookingRetry.check'));
    await screen.findByText('Private request', { selector: '[data-find-text]' });
    expect(h.receipt).toHaveBeenCalledWith({chat_id:h.chat,sender_id:'owner',id:receipt.id});
    expect(inserts()).toHaveLength(1);expect(sessionStorage.length).toBe(0);
    retry.unmount();
    render(<BookingChat/>);
    expect(await screen.findByPlaceholderText('bookingChat.typeMsg')).toHaveValue('');
    expect(inserts()).toHaveLength(1);
  });
  it('refuses changed text and retries the original id after missing receipt',async()=>{
    render(<BookingChat/>);const input=await submit();
    fireEvent.click(screen.getByText('bookingRetry.check'));
    await screen.findByText('bookingRetry.missing');
    fireEvent.change(input,{target:{value:'different'}});
    fireEvent.keyDown(input,{key:'Enter'});
    await screen.findByText('bookingRetry.mismatch');
    expect(inserts()).toHaveLength(1);
    h.messageReply=null;
    h.receipt.mockReturnValue({data:{...inserts()[0],created_at:new Date().toISOString()}});
    fireEvent.change(input,{target:{value:'Private request'}});
    fireEvent.keyDown(input,{key:'Enter'});
    await waitFor(()=>expect(input).toHaveValue(''));
    expect(inserts()).toEqual([inserts()[0],inserts()[0]]);
    expect(sessionStorage.length).toBe(0);
  });
  it("keeps text available without an upload control before private Storage activation",async()=>{
    Object.assign(FEATURES,{bookingPrivateUploads:false});
    const view=render(<BookingChat/>);
    expect(await screen.findByPlaceholderText('bookingChat.typeMsg')).toBeEnabled();
    expect(view.container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByLabelText('bookingChat.photoTip')).toBeNull();
    expect(h.upload).not.toHaveBeenCalled();
  });
  it("still checks an uncertain private receipt after upload rollback without offering to republish",async()=>{
    Object.assign(FEATURES,{bookingPrivateUploads:true});
    const view=render(<BookingChat/>);await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
    const check=await screen.findByText('bookingRetry.check');
    Object.assign(FEATURES,{bookingPrivateUploads:false});
    fireEvent.click(check);
    expect(await screen.findByText('bookingRetry.discard')).toBeEnabled();
    expect(screen.queryByText('bookingRetry.image')).toBeNull();
    expect(h.upload).toHaveBeenCalledOnce();
    expect(inserts()).toHaveLength(1);
  });
  it('can check a pending receipt but cannot republish its image after archiving',async()=>{
    const view=render(<BookingChat/>);
    await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
    const check=await screen.findByText('bookingRetry.check');
    await act(async()=>{h.update({new:{id:h.chat,club_id:h.club,player_id:h.player,tournament_id:h.tour,archived_at:'2026-10-21T12:00:00Z'}});});
    fireEvent.click(check);
    expect(await screen.findByText('bookingRetry.discard')).toBeEnabled();
    expect(screen.queryByText('bookingRetry.image')).toBeNull();
    expect(h.upload).toHaveBeenCalledOnce();
    expect(inserts()).toHaveLength(1);
  });
  it('retries an uploaded private image without uploading twice',async()=>{
    const view=render(<BookingChat/>);await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
    fireEvent.click(await screen.findByText('bookingRetry.check'));
    const retry=await screen.findByText('bookingRetry.image');
    h.messageReply=null;h.receipt.mockReturnValue({data:{...inserts()[0],created_at:new Date().toISOString()}});
    fireEvent.click(retry);
    await waitFor(()=>expect(sessionStorage.length).toBe(0));
    expect(h.upload).toHaveBeenCalledOnce();
    expect(inserts()).toEqual([inserts()[0],inserts()[0]]);
  });
});
describe('BookingChat canonical registration routing',()=>{
 it('restores a reply draft in the same conversation and keeps cancellation after leaving',async()=>{
  const id='21000000-0000-4000-8000-000000000035';
  const previous=FEATURES.chatReplies;
  Object.assign(FEATURES,{chatReplies:true});
  try {
    h.personal=true; h.history.mockReturnValue({data:[{id,chat_id:h.chat,sender_id:h.player,kind:'text',content:'Private question',created_at:new Date().toISOString()}]});

    Object.assign(FEATURES,{bookingSendRecovery:true});
    const first=render(<BookingChat/>);
    await screen.findByText('Private question');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.reply'}));
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'Unsent answer'}});
    first.unmount();
    const second=render(<BookingChat/>);
    expect(await screen.findByRole('textbox')).toHaveValue('Unsent answer');
    expect(screen.getByRole('button',{name:'chatReply.reply'})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.cancel'}));
    second.unmount();
    render(<BookingChat/>);
    expect(await screen.findByRole('textbox')).toHaveValue('Unsent answer');
    expect(screen.queryByText('chatReply.replying')).toBeNull();
    expect(JSON.stringify([localStorage,sessionStorage])).not.toContain('Unsent answer');
  }finally{Object.assign(FEATURES,{chatReplies:previous,bookingSendRecovery:false});}
 });
 it('sends a same-thread reply by id only and clears its preview on success',async()=>{
  const id='21000000-0000-4000-8000-000000000035';
  const previous=FEATURES.chatReplies;
  Object.assign(FEATURES,{chatReplies:true});
  try {
    h.personal=true; h.history.mockReturnValue({data:[{id,chat_id:h.chat,sender_id:h.player,kind:'text',content:'Private question',created_at:new Date().toISOString()}]});

    render(<BookingChat/>);
    await screen.findByText('Private question');
    fireEvent.click(screen.getByRole('button',{name:'chatReply.reply'}));
    const input=screen.getByRole('textbox');
    expect(input).toHaveFocus();
    fireEvent.change(input,{target:{value:'My answer'}});
    fireEvent.keyDown(input,{key:'Enter'});
    await waitFor(()=>expect(input).toHaveValue(''));
    expect(screen.queryByText('chatReply.replying')).toBeNull();
    const rows=h.write.mock.calls.filter(([table,op])=>table==='chat_messages'&&op==='insert');
    expect(rows).toHaveLength(1);
    expect(rows[0][2]).toMatchObject({content:'My answer',reply_to_id:id});
    expect(JSON.stringify(rows)).not.toContain('Private question');
  }finally{Object.assign(FEATURES,{chatReplies:previous});}
 });
  it('finds a prior booking message after a wrong-chat page is rejected and retried',async()=>{
    h.personal=true;
    const rows=Array.from({length:61},(_,i)=>({chat_id:h.chat,id:'b1150000-0000-4000-8000-'+String(100-i).padStart(12,'0'),
      created_at:'2026-10-18T00:00:00Z',kind:'text',sender_id:h.player,content:'Booking '+i}));
    h.history.mockReturnValueOnce({data:rows}).mockReturnValueOnce({data:[{...rows[60],chat_id:'another',content:'Wrong booking'}]})
      .mockReturnValueOnce({data:[{...rows[60],content:'Đăng ký giải tối'}]});
    Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
    render(<BookingChat/>);
    await screen.findByText('Booking 0');
    fireEvent.click(screen.getByRole('button',{name:'threadFind.open'}));
    const input=screen.getByRole('searchbox');
    fireEvent.change(input,{target:{value:'dang ky'}});
    fireEvent.keyDown(input,{key:'Enter'});
    fireEvent.click(await screen.findByText('threadFind.retry'));
    await waitFor(()=>expect(document.querySelector('[data-found]')).toHaveTextContent('Đăng ký giải tối'));
    expect(screen.queryByText('Wrong booking')).toBeNull();
    expect(h.history).toHaveBeenCalledTimes(3);
    expect(h.history.mock.calls[2][0]).toEqual(expect.objectContaining({chat_id:h.chat,limit:61,cursor:expect.stringContaining(rows[59].id)}));
    expect(h.write).not.toHaveBeenCalled();
  });
  it('lists each participation with an exact Cashier target, without confirming money or increasing player count',async()=>{
    render(<BookingChat/>);
    const links=await screen.findAllByRole('link',{name:/Mở Cashier/});
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href',expect.stringContaining('bookingRegistration=b1150000-0000-4000-8000-000000000011'));
    expect(links[1]).toHaveAttribute('href',expect.stringContaining('bookingRegistration=b1150000-0000-4000-8000-000000000012'));
    expect(links[0]).toHaveAttribute('href',expect.stringContaining('/ops/cashier/tour?'));
    expect(screen.queryByRole('button',{name:'bookingChat.syncPaid'})).toBeNull();
    expect(screen.queryByText('bookingChat.paid')).toBeNull();
    expect(h.read).toHaveBeenCalledWith('tournament_registrations',expect.objectContaining({tournament_id:h.tour,player_id:h.player,club_id:h.club}));
    expect(h.write.mock.calls.filter(([table,,payload])=>table!=='booking_chats'||Object.keys(payload).some(k=>k!=='club_last_read_at'))).toEqual([]);
  });
  it('does not accept a chat from a different route tournament or issue a read marker',async()=>{
    h.chatTour='another-tour';render(<BookingChat/>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không xác minh được cuộc trò chuyện');
    expect(h.write).not.toHaveBeenCalled();expect(screen.queryByRole('link',{name:/Mở Cashier/})).toBeNull();
  });
  it('reports failed canonical read instead of no registration or paid legacy marker',async()=>{
    h.registrationError=true;render(<BookingChat/>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được đăng ký');
    expect(screen.queryByRole('link',{name:/Mở Cashier/})).toBeNull();
    expect(screen.queryByText('bookingChat.paid')).toBeNull();
  });
  it('rejects a returned registration with the wrong player instead of building a payment target',async()=>{
    h.registrations=[{...h.registrations[0],player_id:'another-player'}];render(<BookingChat/>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được đăng ký');
    expect(screen.queryByRole('link',{name:/Mở Cashier/})).toBeNull();
  });
  it('drops an old setup after the same actor receives a replacement session',async()=>{
    let resolve!:(value:unknown)=>void;h.tourReply=new Promise(r=>{resolve=r;});
    const view=render(<BookingChat/>);await waitFor(()=>expect(h.read).toHaveBeenCalled());
    h.auth={...h.auth,session:{access_token:'TEST-replacement'}};h.tourReply=Promise.resolve({data:null,error:{message:'read failed'}});
    view.rerender(<BookingChat/>);await screen.findByRole('alert');
    await act(async()=>{resolve({data:{id:h.tour,club_id:h.club,name:'OLD-PRIVATE-TOUR',club:{id:h.club,owner_id:'owner'}},error:null});});
    expect(screen.queryByText('OLD-PRIVATE-TOUR')).toBeNull();expect(h.write).not.toHaveBeenCalled();
  });
  it('does not retry or claim a zero-row close succeeded, and never rejects a registration',async()=>{
    render(<BookingChat/>);const close=await screen.findByRole('button',{name:'Đóng chat (không hủy đăng ký)'});
    act(()=>{fireEvent.click(close);fireEvent.click(close);});
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được việc đóng chat');
    expect(close).toBeDisabled();
    const closes=h.write.mock.calls.filter(([,operation,payload])=>operation==='update'&&payload.status==='closed');
    expect(closes).toHaveLength(1);
    expect(h.write.mock.calls.some(([table])=>['stack_registrations','tournament_registrations','tournaments','chat_messages'].includes(table))).toBe(false);
    fireEvent.click(screen.getByRole('button',{name:'Kiểm tra trạng thái chat'}));
    await waitFor(()=>expect(screen.getByRole('button',{name:'Đóng chat (không hủy đăng ký)'})).toBeEnabled());
    expect(h.write.mock.calls.filter(([,operation,payload])=>operation==='update'&&payload.status==='closed')).toHaveLength(1);
  });
  it('closes only the conversation after an exact matching acknowledgement',async()=>{
    h.closeReply={data:{id:h.chat,status:'closed'},error:null};render(<BookingChat/>);
    fireEvent.click(await screen.findByRole('button',{name:'Đóng chat (không hủy đăng ký)'}));
    await screen.findByText('bookingChat.closed');
    expect(screen.queryByRole('button',{name:'Đóng chat (không hủy đăng ký)'})).toBeNull();
    expect(h.write.mock.calls.some(([table])=>['stack_registrations','tournament_registrations','tournaments','chat_messages'].includes(table))).toBe(false);
  });
  it('does not upload an old-scope image after compression resolves in a replacement session',async()=>{
    let resolve!:(file:File)=>void;h.compress.mockImplementation(()=>new Promise(r=>{resolve=r;}));
    const view=render(<BookingChat/>);await screen.findAllByRole('link',{name:/Mở Cashier/});
    const file=new File(['TEST'],'test.png',{type:'image/png'});
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[file]}});
    await waitFor(()=>expect(h.compress).toHaveBeenCalledOnce());
    h.auth={...h.auth,session:{access_token:'TEST-replacement-image'}};view.rerender(<BookingChat/>);
    await act(async()=>resolve(file));
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.write.mock.calls.filter(([table])=>table==='chat_messages')).toHaveLength(0);
  });
  it('stores only a private reference in the current booking',async()=>{
    const view=render(<BookingChat/>);await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
    await waitFor(()=>expect(h.upload).toHaveBeenCalledOnce());
    const [bucket,path]=h.upload.mock.calls[0];
    expect(bucket).toBe('chat-private-v1');
    expect(path.startsWith('owner/booking/'+h.chat+'/')).toBe(true);
    expect(h.write).toHaveBeenCalledWith('chat_messages','insert',{sender_id:'owner',chat_id:h.chat,kind:'image',content:'private-chat:v1:'+path});
  });
  it('does not publish an image message from a previous session after Storage replies late',async()=>{
    let resolve!:(value:unknown)=>void;h.upload.mockImplementation(()=>new Promise(r=>{resolve=r;}));
    const view=render(<BookingChat/>);await screen.findAllByRole('link',{name:/Mở Cashier/});
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
    await waitFor(()=>expect(h.upload).toHaveBeenCalledOnce());
    h.auth={...h.auth,session:{access_token:'TEST-replacement-upload'}};view.rerender(<BookingChat/>);
    await act(async()=>resolve({error:null}));
    expect(h.write.mock.calls.filter(([table])=>table==='chat_messages')).toHaveLength(0);
  });
  it('does not submit the same text twice when Enter fires twice before React rerenders',async()=>{
    render(<BookingChat/>);const input=await screen.findByPlaceholderText('bookingChat.typeMsg');
    fireEvent.change(input,{target:{value:'TEST exactly one message'}});
    act(()=>{fireEvent.keyDown(input,{key:'Enter'});fireEvent.keyDown(input,{key:'Enter'});});
    await waitFor(()=>expect(h.write.mock.calls.filter(([table])=>table==='chat_messages')).toHaveLength(1));
  });
  it('keeps archived state and reports an unverified zero-row unarchive instead of success',async()=>{
    h.archivedAt='2026-10-18T00:00:00Z';render(<BookingChat/>);
    fireEvent.click(await screen.findByRole('button',{name:'bookingChat.unarchive'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được việc khôi phục chat');
    expect(screen.getByRole('button',{name:'bookingChat.unarchive'})).toBeDisabled();
    expect(screen.getByRole('textbox')).toBeDisabled();
  });
  it('unarchives once only after matching acknowledgement, with exact original archived timestamp and scope',async()=>{
    h.archivedAt='2026-10-18T00:00:00Z';h.closeReply={data:{id:h.chat,archived_at:null},error:null};render(<BookingChat/>);
    const button=await screen.findByRole('button',{name:'bookingChat.unarchive'});
    act(()=>{fireEvent.click(button);fireEvent.click(button);});
    await waitFor(()=>expect(screen.queryByRole('button',{name:'bookingChat.unarchive'})).toBeNull());
    expect(h.write.mock.calls.filter(([,operation,payload])=>operation==='update'&&Object.prototype.hasOwnProperty.call(payload,'archived_at'))).toHaveLength(1);
    expect(h.mutationFilters).toHaveBeenCalledWith('booking_chats',{id:h.chat,tournament_id:h.tour,club_id:h.club,archived_at:h.archivedAt});
    expect(screen.getByRole('textbox')).toBeEnabled();
  });
  it('keeps a failed message draft and releases busy state without auto resending',async()=>{
    h.messageReply={data:null,error:{message:'503 private diagnostics'}};render(<BookingChat/>);
    const input=await screen.findByPlaceholderText('bookingChat.typeMsg');fireEvent.change(input,{target:{value:'TEST retain my draft'}});
    fireEvent.click(screen.getByRole('button',{name:'Gửi tin nhắn'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được tin nhắn');
    expect(input).toHaveValue('TEST retain my draft');expect(input).toBeEnabled();
    expect(screen.queryByText(/503 private diagnostics/)).toBeNull();
    expect(h.write.mock.calls.filter(([table])=>table==='chat_messages')).toHaveLength(1);
  });
  it('recovers from a compression rejection without uploading or publishing a message',async()=>{
    h.compress.mockRejectedValue(new Error('TEST compression failure'));const view=render(<BookingChat/>);
    await screen.findAllByRole('link',{name:/Mở Cashier/});
    fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa xác minh được ảnh');
    expect(screen.getByTitle('bookingChat.photoTip')).toBeEnabled();
    expect(h.upload).not.toHaveBeenCalled();expect(h.write.mock.calls.some(([table])=>table==='chat_messages')).toBe(false);
  });
  it('creates player chat through server-owned atomic welcome, never client-authored bot messages',async()=>{
    h.receptionist=false;h.chatMissing=true;h.auth={...h.auth,user:{id:h.player}};
    h.rpc.mockResolvedValue({data:{ok:true,created:true,chat:{id:h.chat,tournament_id:h.tour,club_id:h.club,player_id:h.player,status:'open'}},error:null});
    render(<BookingChat/>);await screen.findByRole('link',{name:'Mở tour và đăng ký chuẩn'});
    expect(h.rpc).toHaveBeenCalledWith('ensure_booking_chat_v1',{p_tournament_id:h.tour});
    expect(h.write.mock.calls.some(([table,operation])=>operation==='insert'&&['booking_chats','chat_messages'].includes(table))).toBe(false);
  });
});

describe('booking reconnect identity',()=>{
 const row={id:'b1150000-0000-4000-8000-000000000087',chat_id:h.chat,kind:'text',sender_id:h.player,created_at:'2026-10-18T00:00:00Z',content:'Booking question'};
 const current={id:h.chat,club_id:h.club,player_id:h.player,tournament_id:h.tour,status:'open',archived_at:null};
 beforeEach(()=>{h.personal=true;h.history.mockReturnValue({data:[row]});});
 afterEach(()=>vi.useRealTimers());

 it.each(['id','player_id','club_id','tournament_id','status','missing'])('checks %s before loading any recovery page',async field=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  h.history.mockClear();
  h.metadata={data:field==='missing'?null:{...current,[field]:'different'}};
  await act(async()=>{fireEvent(window,new Event('online'));});
  expect(h.history).not.toHaveBeenCalled();
  expect(screen.queryByText(row.content)).toBeNull();
  expect(screen.getByText('bookingSupport.unavailable')).toBeVisible();
  expect(h.write).not.toHaveBeenCalled();
 });


 it('keeps archived history readable without enabling text or image sends after reconnect',async()=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Pending draft'}});
  h.metadata={data:{...current,archived_at:'2026-10-21T12:00:00Z'}};
  await act(async()=>{fireEvent(window,new Event('online'));});
  expect(screen.getByText(row.content)).toBeVisible();
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(screen.queryByText('bookingChat.active')).toBeNull();
  expect(screen.getByText('bookingChat.archivedNote')).toBeVisible();
  expect(screen.getByRole('button',{name:'bookingChat.photoTip'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'Gửi tin nhắn'})).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('textbox'),{key:'Enter'});
  expect(h.write).not.toHaveBeenCalled();
  await act(async()=>{h.update({new:current});});
  expect(screen.getByRole('textbox')).toBeEnabled();
 });

 it('stops before uploading if the conversation is archived during compression',async()=>{
  let finish!:(file:File)=>void;
  h.compress.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
  const view=render(<BookingChat/>);
  await screen.findByText(row.content);
  const file=new File(['TEST'],'test.png',{type:'image/png'});
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[file]}});
  await waitFor(()=>expect(h.compress).toHaveBeenCalledOnce());
  await act(async()=>{h.update({new:{...current,archived_at:'2026-10-21T12:00:00Z'}});});
  await act(async()=>finish(file));
  expect(h.upload).not.toHaveBeenCalled();
  expect(h.write).not.toHaveBeenCalled();
 });

 it.each([true,false])('rechecks restored booking before showing history, permitted %s', async permitted=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Draft for this booking'}});
  h.read.mockClear();
  fireEvent(window,new PageTransitionEvent('pageshow',{persisted:false}));
  expect(h.read).not.toHaveBeenCalled();
  fireEvent(window,new PageTransitionEvent('pagehide',{persisted:true}));
  expect(screen.getByText(row.content)).not.toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  let resolve!:(value:unknown)=>void;
  h.metadata=new Promise(done=>{resolve=done});
  await act(async()=>{fireEvent(window,new PageTransitionEvent('pageshow',{persisted:true}));});
  expect(screen.getByText(row.content)).not.toBeVisible();
  expect(h.read).toHaveBeenCalledWith('booking_chats',{id:h.chat,club_id:h.club,tournament_id:h.tour,player_id:h.player});
  await act(async()=>resolve({data:permitted?current:null}));
  if(permitted){
    expect(screen.getByText(row.content)).toBeVisible();
    expect(screen.getByRole('textbox')).toHaveValue('Draft for this booking');
  }else{
    expect(screen.queryByText(row.content)).toBeNull();
    expect(screen.getByText('bookingSupport.unavailable')).toBeVisible();
  }
  expect(h.write).not.toHaveBeenCalled();
 });

 it('applies a missed close for the exact conversation and preserves readable history',async()=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  h.metadata={data:{...current,status:'closed'}};
  await act(async()=>{fireEvent(window,new Event('online'));});
  expect(h.read).toHaveBeenCalledWith('booking_chats',{id:h.chat,club_id:h.club,tournament_id:h.tour,player_id:h.player});
  expect(screen.getByText('bookingChat.closed')).toBeVisible();
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(screen.getByText(row.content)).toBeVisible();
  expect(h.write).not.toHaveBeenCalled();
 });

 it('does not reopen after a newer realtime close while the recovery snapshot is pending',async()=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  let resolve!:(value:unknown)=>void;
  h.metadata=new Promise(done=>{resolve=done});
  await act(async()=>{fireEvent(window,new Event('online'));});
  await act(async()=>{h.update({new:{...current,status:'closed'}});});
  await act(async()=>resolve({data:current}));
  expect(screen.getByRole('textbox')).toBeDisabled();
  expect(h.write).not.toHaveBeenCalled();
 });

 it('reads a missed message while realtime is down and stops the fallback on rejoin',async()=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  const next={...row,id:'b1150000-0000-4000-8000-000000000088',content:'Reply on another device'};
  vi.useFakeTimers();
  h.history.mockClear().mockReturnValue({data:[next,row]});
  act(()=>h.status('CHANNEL_ERROR'));
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByText(next.content)).toBeVisible();
  await act(async()=>h.status('SUBSCRIBED'));
  await act(async()=>vi.advanceTimersByTimeAsync(90000));
  expect(h.history).toHaveBeenCalledTimes(2);
  expect(screen.getAllByText(next.content)).toHaveLength(1);
  expect(h.write).not.toHaveBeenCalled();
 });

 it('drops a delayed upload after losing access during reconnect',async()=>{
  let finish!:(value:unknown)=>void;
  h.upload.mockImplementation(()=>new Promise(done=>{finish=done}));
  const view=render(<BookingChat/>);
  await screen.findByText(row.content);
  fireEvent.change(view.container.querySelector('input[type=file]')!,{target:{files:[new File(['TEST'],'test.png',{type:'image/png'})]}});
  await waitFor(()=>expect(h.upload).toHaveBeenCalledOnce());
  h.metadata={data:null};
  await act(async()=>{fireEvent(window,new Event('online'));});
  expect(screen.getByText('bookingSupport.unavailable')).toBeVisible();
  await act(async()=>finish({error:null}));
  expect(h.write).not.toHaveBeenCalled();
 });

 it('expires a stuck identity check and ignores the old reply after a new read',async()=>{
  render(<BookingChat/>);
  await screen.findByText(row.content);
  let resolve!:(value:unknown)=>void;
  h.metadata=new Promise(done=>{resolve=done});
  vi.useFakeTimers();
  await act(async()=>{fireEvent(window,new Event('online'));});
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'do not publish'}});
  fireEvent.keyDown(screen.getByRole('textbox'),{key:'Enter'});
  await act(async()=>vi.advanceTimersByTimeAsync(15000));
  expect(screen.queryByText(row.content)).toBeNull();
  expect(screen.getByText('bookingSupport.unavailable')).toBeVisible();
  h.metadata=null;
  await act(async()=>{fireEvent.click(screen.getByRole('button'));});
  expect(screen.getByText(row.content)).toBeVisible();
  await act(async()=>resolve({data:{...current,status:'closed'}}));
  expect(screen.getByRole('textbox')).toBeEnabled();
  expect(h.write).not.toHaveBeenCalled();
 });

 it('leaves the legacy reader unchanged',async()=>{
  h.personal=false;
  render(<BookingChat/>);
  await screen.findByRole('textbox');
  h.read.mockClear();h.write.mockClear();
  vi.useFakeTimers();
  act(()=>h.status('TIMED_OUT'));
  await act(async()=>vi.advanceTimersByTimeAsync(60000));
  expect(h.read).not.toHaveBeenCalled();
  expect(h.write).not.toHaveBeenCalled();
 });
});

it('recovers missed booking pages on reconnect, keeping prior messages in database order',async()=>{
 h.personal=true;
 const all=Array.from({length:174},(_,i)=>({chat_id:h.chat,id:'b1150000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
   created_at:'2026-10-18T00:00:00Z',kind:'text',sender_id:h.player,content:'Catch up '+i}));
 let count=53;
 h.history.mockImplementation(({cursor})=>{
   const end=cursor?all.findIndex(m=>cursor.includes(m.id)):count;
   return {data:all.slice(0,end).slice(-61).reverse()};
 });
 render(<BookingChat/>);
 const first=await screen.findByText('Catch up 0');
 const area=first.closest('[data-find-id]')!.parentElement!;
 Object.defineProperties(area,{scrollHeight:{value:2000},clientHeight:{value:300}});
 area.scrollTop=130;fireEvent.scroll(area);
 count=all.length;
 await act(async()=>{fireEvent(window,new Event('online'))});
 expect(area.querySelectorAll('[data-find-id]')).toHaveLength(174);
 expect(Array.from(area.querySelectorAll('[data-find-id]'),el=>el.getAttribute('data-find-id'))).toEqual(all.map(m=>m.id));
 expect(area.scrollTop).toBe(130);
 expect(h.write).not.toHaveBeenCalled();
});

it.each(['denied','empty','repeat'])('clears a previously readable thread after %s recovery',async mode=>{
 h.personal=true;
 const rows=Array.from({length:122},(_,i)=>({chat_id:h.chat,id:'b1150000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
   created_at:'2026-10-18T00:00:00Z',kind:'text',sender_id:h.player,content:'Original '+i}));
 h.history.mockReturnValueOnce({data:[rows[0]]}).mockReturnValueOnce({data:rows.slice(-61).reverse()})
   .mockReturnValue(mode==='denied'?{error:{code:'42501'}}:{data:mode==='repeat'?rows.slice(-61).reverse():[]});
 render(<BookingChat/>);
 await screen.findByText('Original 0');
 await act(async()=>{fireEvent(window,new Event('online'))});
 expect(screen.queryByText('Original 0')).toBeNull();
 expect(screen.queryByText('Original 121')).toBeNull();
 expect(await screen.findByText('bookingSupport.unavailable')).toBeVisible();
 expect(h.write).not.toHaveBeenCalled();
});

it.each(['en','ja','ko','zh-CN','th','vi'])('shows registration state and legacy warning in %s without changing targets',async code=>{
 language.code=code;
 const messages=await import('../i18n/locales/'+code+'.json');
 const desk=messages.default.bookingDesk;
 h.registrations=['pending','confirmed','cancelled','rejected'].map((status,i)=>({
   ...reg('b1150000-0000-4000-8000-00000000001'+(i+1),'REF-'+i),status
 }));
 render(<BookingChat/>);
 expect(await screen.findByText(desk.legacy)).toBeVisible();
 expect(screen.getByText(desk.safety)).toBeVisible();
 for(const [i,status] of ['pending','confirmed','cancelled','rejected'].entries()){
   expect(screen.getByText('REF-'+i+' · '+desk[status])).toBeVisible();
 }
 const links=screen.getAllByRole('link').filter(a=>a.getAttribute('href')?.includes('bookingRegistration='));
 links.forEach((link,i)=>expect(link).toHaveAccessibleName(desk.cashier+' · REF-'+i));
 expect(screen.getByRole('button',{name:desk.send})).toBeDisabled();
});
it('updates a visible booking failure in place on a language change',async()=>{
 h.chatTour='other';
 const view=render(<BookingChat/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('Không xác minh được cuộc trò chuyện');
 const reads=h.read.mock.calls.length;
 language.code='en';view.rerender(<BookingChat/>);
 expect(screen.getByRole('alert')).toHaveTextContent('Could not verify this conversation');
 expect(h.read).toHaveBeenCalledTimes(reads);
 expect(h.write).not.toHaveBeenCalled();
});

it.each([false, true])('keeps the booking reader in place on inserts, personal reads %s', async personal => {
  h.personal = personal;
  h.history.mockReturnValue({data:[]});
  const view = render(<BookingChat/>);
  await screen.findByPlaceholderText('bookingChat.typeMsg');
  const area = view.container.querySelector<HTMLElement>('[data-thread-history]')!;
  Object.defineProperties(area, {scrollHeight:{value:2000, writable:true}, clientHeight:{value:300}});
  area.scrollTop = 130;
  fireEvent.scroll(area);
  const scroll = vi.spyOn(area, 'scrollTo');
  scroll.mockClear();
  const message = {
    id:'b1150000-0000-4000-8000-000000000071', chat_id:h.chat, sender_id:h.player,
    kind:'text', content:'New booking question', created_at:'2026-10-18T00:00:00Z',
  };
  const emit = (row:typeof message) => act(async () => { h.insert({new:row}); });
  await emit({...message, chat_id:'unrelated'});
  expect(screen.queryByText(message.content)).toBeNull();
  await emit(message);
  await emit(message);
  expect(screen.getAllByText(message.content)).toHaveLength(1);
  expect(scroll).not.toHaveBeenCalled();
  expect(area.scrollTop).toBe(130);
  fireEvent.click(screen.getByRole('button',{name:'bookingSupport.more'}));
  expect(area.scrollTop).toBe(2000);
  expect(screen.queryByText('bookingSupport.more')).toBeNull();
  Object.defineProperty(area, 'scrollHeight', {value:2200});
  await emit({...message, id:'b1150000-0000-4000-8000-000000000072', content:'Another question'});
  expect(area.scrollTop).toBe(2200);
  expect(screen.queryByText('bookingSupport.more')).toBeNull();
});

it('can fold booking details while retaining identity, safety, draft and the same thread', async () => {
  const desk = (await import('../i18n/locales/vi.json')).default.bookingDesk;
  const view = render(<BookingChat/>);
  const draft = await screen.findByPlaceholderText('bookingChat.typeMsg');
  fireEvent.change(draft, {target:{value:'TEST draft'}});
  const toggle = screen.getByRole('button',{expanded:true, name:new RegExp(desk.entries)});
  const area = view.container.querySelector('[data-thread-history]');
  const writes = h.write.mock.calls.length;
  const reads = h.read.mock.calls.length;
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded','false');
  expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeVisible();
  expect(screen.getByText('TEST Booking')).toBeVisible();
  expect(screen.getByText(desk.safety)).toBeVisible();
  expect(screen.getByText(desk.legacy)).toBeVisible();
  expect(draft).toHaveValue('TEST draft');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded','true');
  expect(document.getElementById("booking-entries")).toBeVisible();
  expect(document.getElementById("booking-entries")).toHaveTextContent("TEST-BULLET-1");
  expect(view.container.querySelector('[data-thread-history]')).toBe(area);
  expect(h.write).toHaveBeenCalledTimes(writes);
  expect(h.read).toHaveBeenCalledTimes(reads);
});

it('closes the booking on read denial and rechecks access before restoring a fresh composer',async()=>{
  const seen=vi.mocked((await import('@/hooks/useBookingSeen')).useBookingSeen);
  h.personal=true;
  h.history.mockReturnValue({data:[{id:'21000000-0000-4000-8000-000000000035',chat_id:h.chat,sender_id:h.player,kind:'text',content:'Private question',created_at:new Date().toISOString()}]});
  render(<BookingChat/>);
  await screen.findByText('Private question');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'private draft'}});
  const deny=seen.mock.calls.at(-1)?.[5];
  expect(deny).toBeTypeOf('function');
  act(()=>deny?.());
  expect(screen.queryByText('Private question')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByRole('alert')).toBeVisible();
  expect(h.write.mock.calls.filter(([table,op])=>table==='chat_messages'&&op==='insert')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
});

it('keeps the history cursor when an older booking is replayed',async()=>{
  h.personal=true;
  const row=(n:number)=>({chat_id:h.chat,id:'b1150000-0000-4000-8000-'+String(n).padStart(12,'0'),
    created_at:'2026-10-18T00:00:00Z',kind:'text',sender_id:h.player,content:'Booking row '+n});
  h.history.mockImplementation(({cursor})=>({data:cursor?[row(61)]:Array.from({length:61},(_,i)=>row(121-i))}));
  render(<BookingChat/>);
  await screen.findByText('Booking row 62');
  act(()=>h.insert({new:row(1)}));
  fireEvent.click(screen.getByRole('button',{name:'bookingSupport.older'}));
  await screen.findByText('Booking row 61');
  expect(h.history.mock.calls.find(([f])=>f.cursor)?.[0].cursor).toContain(row(62).id);
  expect(screen.queryByText('Booking row 1')).toBeNull();
});

it.each(['delayed','older','both','queued-scroll'] as const)('anchors the actual visible booking row on %s arrivals',async mode=>{
  h.personal=true;
  const row=(n:number)=>({chat_id:h.chat,id:'b1150000-0000-4000-8000-'+String(n).padStart(12,'0'),
    created_at:'2026-10-18T00:00:00Z',kind:'text',sender_id:h.player,content:'Booking row '+n});
  const recent=Array.from({length:61},(_,i)=>row(122-i*2));
  let finish!:(result:unknown)=>void;
  h.history.mockReturnValueOnce({data:recent}).mockImplementation(()=>new Promise(done=>{finish=done}));
  render(<BookingChat/>);
  const target=(await screen.findByText('Booking row 10')).closest<HTMLElement>('[data-find-id]')!;
  const area=target.parentElement!;
  const contains=(n:number)=>!!area.querySelector('[data-find-id="'+row(n).id+'"]');
  const shift=()=>Number(contains(2))*80+Number(contains(7))*45;
  Object.defineProperties(area,{scrollHeight:{get:()=>3100+shift()+Number(contains(124))*120},clientHeight:{value:260}});
  area.getBoundingClientRect=()=>({top:70,bottom:330} as DOMRect);
  area.querySelectorAll<HTMLElement>('[data-find-id]').forEach((el,index)=>{
    el.getBoundingClientRect=()=>{
      const top=70+index*50+shift()-area.scrollTop;
      return {top,bottom:top+50} as DOMRect;
    };
  });
  area.scrollTop=165;fireEvent.scroll(area);
  const input=screen.getByPlaceholderText('bookingChat.typeMsg');
  fireEvent.change(input,{target:{value:'Still drafting'}});
  const top=target.getBoundingClientRect().top;
  if(mode==='delayed'||mode==='queued-scroll'){
    await act(async()=>{
      h.insert({new:row(7)});
      // A pending scroll event from the previous page can arrive without new movement.
      if(mode==='queued-scroll')fireEvent.scroll(area);
    });
  }else{
    fireEvent.click(screen.getByRole('button',{name:'bookingSupport.older'}));
    await waitFor(()=>expect(finish).toBeTypeOf('function'));
    await act(async()=>{
      const reads=()=>h.read.mock.calls.filter(([table])=>table==='profiles').length;
      const initial=reads();
      finish({data:[row(2)]});
      // Deliver the live row after the history page was queued but before React commits.
      if(mode==='both'){
        for(let i=0;i<20&&reads()===initial;i++)await Promise.resolve();
        expect(reads()).toBeGreaterThan(initial);
        h.insert({new:row(124)});
      }
    });
  }
  expect(target.getBoundingClientRect().top).toBe(top);
  expect(input).toHaveValue('Still drafting');
  expect(contains(mode==='delayed'||mode==='queued-scroll'?7:2)).toBe(true);
  expect(!!screen.queryByRole('button',{name:'bookingSupport.more'})).toBe(mode==='both');
  expect(h.write).not.toHaveBeenCalled();
});
