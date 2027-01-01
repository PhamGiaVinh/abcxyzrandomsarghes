import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {MemoryRouter} from 'react-router-dom';
import {TournamentPokerTable} from '@/components/poker/TournamentPokerTable';
import {newRunnerPage} from '@/lib/onlinePoker/runnerControl';
import {intentKey} from '@/lib/onlinePoker/tournamentIntent';
import type {TournamentPlayContext} from '@/lib/onlinePoker/tournamentReads';
const h=vi.hoisted(()=>({status:'ready',data:null as unknown,refresh:vi.fn(),submit:vi.fn()}));
vi.mock('@/lib/onlinePoker/useTournamentRead',()=>({useTournamentRead:(scope:string)=>({status:scope.includes(':legal:')?'ready':h.status,data:scope.includes(':legal:')||h.status!=='ready'?null:h.data,refresh:h.refresh,code:h.status==='error'?'42501':undefined})}));
vi.mock('@/lib/onlinePoker/useRunnerControl',()=>({useRunnerControl:()=>({owned:true,busy:false,pendingClaim:null,issue:'',confirmation:'',claim:vi.fn()})}));
vi.mock('@/lib/onlinePoker/tournamentGame',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentGame')>(),submitTournamentIntent:(...args:unknown[])=>h.submit(...args)}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{channel:()=>{const channel={on:()=>channel,subscribe:()=>channel};return channel;},removeChannel:vi.fn()}}));
vi.mock('@/components/poker/SeatRing',()=>({SeatRing:()=> <div data-testid="controlled-felt"/>}));
vi.mock('@/components/poker/HeroHud',()=>({HeroHud:()=>null}));
const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',backend='https://test.example',key=intentKey(actor,backend,table);
const contextFor=(page:string,phase='paused')=>({version:1,mode:'tournament',actorId:actor,tableId:table,table:{id:table,tableNumber:91,maxSeats:9,status:'open',bb:'200',clubId:table},clock:{status:'paused'},tournament:{tableId:table,tournamentId:table,operator:true,phase,runtimeEpoch:'1',tableEpoch:'1',handId:null,entry:null,lease:{actorId:actor,sessionId:page,current:true,leaseEpoch:'1',expiresAt:new Date(Date.now()+30000).toISOString()}}}) as TournamentPlayContext;
const canonicalSeats=()=>[{seat_no:1,user_id:table,stack:'20000',status:'sitting',entryStatus:'seated',displayName:null},{seat_no:2,user_id:'33333333-3333-4333-8333-333333333333',stack:'20000',status:'sitting',entryStatus:'seated',displayName:null}];
beforeEach(()=>{
 h.status='ready';h.refresh.mockReset();h.submit.mockReset();localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL',backend);
 Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,callback?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():callback())}});
});afterEach(()=>{cleanup();vi.unstubAllEnvs();});
describe('game confirmation while private frame revalidates',()=>{
 it('keeps the TD table readable without new hand/lease controls, even if the previous lease was owned',()=>{
  const page=newRunnerPage('scope'),context=contextFor(page.id,'awaiting_td');h.data={context,hand:null,cards:null,seats:canonicalSeats(),handCurrent:false};render(<MemoryRouter><TournamentPokerTable tableId={table} actorId={actor} scope="scope" initialContext={context} runnerPage={page}/></MemoryRouter>);
  expect(screen.getByText('Chờ TD chốt kết quả. Bàn không mở ván mới.')).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Mở ván'})).not.toBeInTheDocument();expect(screen.queryByRole('region',{name:'Điều khiển bàn'})).not.toBeInTheDocument();expect(h.submit).not.toHaveBeenCalled();
 });
 it('does not offer a new hand with only one canonical seated player',()=>{
  const page=newRunnerPage('scope'),context=contextFor(page.id);h.data={context,hand:null,cards:null,seats:canonicalSeats().slice(0,1),handCurrent:false};render(<MemoryRouter><TournamentPokerTable tableId={table} actorId={actor} scope="scope" initialContext={context} runnerPage={page}/></MemoryRouter>);expect(screen.getByRole('button',{name:'Mở ván'})).toBeDisabled();expect(h.submit).not.toHaveBeenCalled();
 });
 it.each(['loading','error'])('keeps a same-scope request across %s, while respecting denial',async status=>{
  const page=newRunnerPage('scope'),context=contextFor(page.id);
  h.data={context,hand:null,cards:null,seats:canonicalSeats(),handCurrent:false};let done:(value:unknown)=>void;h.submit.mockImplementation(()=>new Promise(resolve=>{done=resolve;}));
  const view=()=> <MemoryRouter><TournamentPokerTable tableId={table} actorId={actor} scope="scope" initialContext={context} runnerPage={page}/></MemoryRouter>,mounted=render(view());
  fireEvent.click(screen.getByRole('button',{name:'Mở ván'}));await waitFor(()=>expect(h.submit).toHaveBeenCalledTimes(1));const raw=localStorage.getItem(key);expect(raw).not.toBeNull();
  h.status=status;mounted.rerender(view());expect(screen.queryByTestId('controlled-felt')).toBeNull();h.status='ready';mounted.rerender(view());
  await act(async()=>{done({kind:'confirmed',handId:table});});
  if(status==='loading'){await waitFor(()=>expect(localStorage.getItem(key)).toBeNull());expect(h.refresh).toHaveBeenCalled();}
  else expect(localStorage.getItem(key)).toBe(raw);
  expect(h.submit).toHaveBeenCalledTimes(1);
 });
});
