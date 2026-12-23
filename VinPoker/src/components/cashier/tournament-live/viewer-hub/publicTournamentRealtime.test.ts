import {it,expect,vi,afterEach} from 'vitest';
import {observePublicTournament,publicReadEpoch} from './publicTournamentRealtime';
function fixture(){
 let changed:(message:unknown)=>void,status:(value:string)=>void;
 const channel={on:vi.fn((_type,_event,callback)=>{changed=callback;return channel;}),subscribe:vi.fn(callback=>{status=callback;return channel;})};
 const client={channel:vi.fn(()=>channel),removeChannel:vi.fn()};
 return {client:client as never,channel:client.channel,remove:client.removeChannel,changed:(payload:unknown)=>changed({payload}),status:(value:string)=>status(value)};
}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('clears hand scopes in hidden tabs without advancing unrelated metadata epochs',async()=>{
 vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
 const f=fixture(),listener=vi.fn(),observation=observePublicTournament(f.client,'hand-tour',listener);
 listener.mockClear();
 f.changed({tournamentId:'hand-tour',components:['visibility'],handVisibilityOnly:true});
 expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({components:['hand_visibility','tables']}));
 expect(publicReadEpoch(f.client,'hand-tour','tables')).toBe(1);
 for(const component of ['ranking','payout','clock','visibility'] as const)expect(publicReadEpoch(f.client,'hand-tour',component)).toBe(0);
 f.changed({tournamentId:'hand-tour',components:['visibility'],handVisibilityOnly:false});
 expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({components:['visibility']}));
 expect(publicReadEpoch(f.client,'hand-tour','visibility')).toBe(1);
 observation.unsubscribe();await Promise.resolve();
});
it('shares one channel, preserves it across same-turn scope handoff and releases the last observer',async()=>{
 const f=fixture(),a=vi.fn(),b=vi.fn();
 const first=observePublicTournament(f.client,'tour',a),second=observePublicTournament(f.client,'tour',b);
 expect(f.channel).toHaveBeenCalledTimes(1);
 f.changed({tournamentId:'tour',components:['tables'],revisions:{tables:'9'}});
 expect(a).toHaveBeenLastCalledWith({reason:'changed',components:['tables'],revisions:{tables:'9'},online:false});
 first.unsubscribe();second.unsubscribe();const third=observePublicTournament(f.client,'tour',a);
 await Promise.resolve();expect(f.channel).toHaveBeenCalledTimes(1);expect(f.remove).not.toHaveBeenCalled();
 third.unsubscribe();await Promise.resolve();expect(f.remove).toHaveBeenCalledTimes(1);
});
it('uses a healthy 30s check, offline 3s polling and pauses in the background',async()=>{
 vi.useFakeTimers();vi.spyOn(Math,'random').mockReturnValue(.5);
 const visible=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const f=fixture(),listener=vi.fn(),observation=observePublicTournament(f.client,'tour',listener);
 f.status('SUBSCRIBED');listener.mockClear();vi.advanceTimersByTime(29_999);expect(listener).not.toHaveBeenCalled();
 vi.advanceTimersByTime(1);expect(listener).toHaveBeenCalledTimes(1);
 f.status('CHANNEL_ERROR');listener.mockClear();vi.advanceTimersByTime(3_000);expect(listener).toHaveBeenCalledTimes(1);
 visible.mockReturnValue('hidden');document.dispatchEvent(new Event('visibilitychange'));listener.mockClear();
 vi.advanceTimersByTime(60_000);expect(listener).not.toHaveBeenCalled();
 f.changed({tournamentId:'tour',components:['tables']});expect(listener).not.toHaveBeenCalled();
 f.changed({tournamentId:'other',components:['visibility']});expect(listener).not.toHaveBeenCalled();
 f.changed({tournamentId:'tour',components:['visibility']});expect(listener).toHaveBeenCalledTimes(1);
 observation.unsubscribe();await Promise.resolve();
});
it('prioritizes table access on reconnect and cancels deferred metadata after scope disposal',async()=>{
 vi.useFakeTimers();vi.spyOn(Math,'random').mockReturnValue(.5);
 const f=fixture(),listener=vi.fn(),observation=observePublicTournament(f.client,'reconnect-tour',listener);
 f.status('SUBSCRIBED');f.status('CHANNEL_ERROR');listener.mockClear();f.status('SUBSCRIBED');
 const verifications=()=>listener.mock.calls.map(([event])=>event).filter(event=>event.reason==='verify');
 expect(verifications().map(event=>event.components)).toEqual([['tables']]);
 expect(verifications()[0].invalidatePending).toBe(true);
 expect(publicReadEpoch(f.client,'reconnect-tour','tables')).toBe(1);
 vi.advanceTimersByTime(5249);expect(verifications()).toHaveLength(1);
 vi.advanceTimersByTime(1);expect(verifications().map(event=>event.components)).toEqual([['tables'],['ranking','payout','clock']]);
 f.status('CHANNEL_ERROR');f.status('SUBSCRIBED');observation.unsubscribe();await Promise.resolve();listener.mockClear();
 vi.advanceTimersByTime(30_000);expect(listener).not.toHaveBeenCalled();
});
it('checks the visible table when browser connectivity returns before the channel rejoins',async()=>{
 vi.useFakeTimers();
 const visible=vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
 const f=fixture(),listener=vi.fn(),observation=observePublicTournament(f.client,'network-tour',listener);
 try{
  f.status('SUBSCRIBED');listener.mockClear();
  window.dispatchEvent(new Event('online'));expect(listener).not.toHaveBeenCalled();
  f.status('CHANNEL_ERROR');listener.mockClear();
  visible.mockReturnValue('hidden');window.dispatchEvent(new Event('online'));
  expect(listener).not.toHaveBeenCalled();
  visible.mockReturnValue('visible');window.dispatchEvent(new Event('online'));
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledWith({reason:'verify',components:['tables'],revisions:{},online:false,invalidatePending:true});
  expect(publicReadEpoch(f.client,'network-tour','tables')).toBe(1);
  expect(publicReadEpoch(f.client,'network-tour','clock')).toBe(0);
  expect(f.channel).toHaveBeenCalledTimes(1);
 }finally{observation.unsubscribe();await Promise.resolve();}
 listener.mockClear();window.dispatchEvent(new Event('online'));expect(listener).not.toHaveBeenCalled();
});
