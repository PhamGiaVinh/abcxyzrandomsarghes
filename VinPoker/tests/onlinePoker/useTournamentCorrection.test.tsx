import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useTournamentCorrection} from '@/lib/onlinePoker/useTournamentCorrection';
import {captureCorrectionIntent,correctionIntentKey} from '@/lib/onlinePoker/tournamentCorrection';
const h=vi.hoisted(()=>({resolve:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentCorrection',async original=>({...await original<typeof import('@/lib/onlinePoker/tournamentCorrection')>(),resolveCorrection:(...args:unknown[])=>h.resolve(...args)}));
const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',backend='https://test.example',subject={ticketId:id,targetTournamentId:id,entryId:id,recipientPlayerId:id,recipientName:'Recipient',targetName:'Target',entryPriceVnd:'100000',buyInVnd:'100000',feeVnd:'0'},selection={subject,correctionRequestId:null,canApprove:false,blockedByParticipation:false};
const intent=captureCorrectionIntent('request',selection,id,backend,id,id,'Original explicit reason'),key=correctionIntentKey(id,backend,id),identity={actorId:id,clubId:id,activeTournamentId:id,canApprove:false,denied:false},client={} as Parameters<typeof useTournamentCorrection>[0];
beforeEach(()=>{h.resolve.mockReset();localStorage.clear();Object.defineProperty(document,'hidden',{configurable:true,value:false});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,options:unknown,work?:()=>unknown)=>Promise.resolve().then(()=>typeof options==='function'?options():work())}});});
afterEach(cleanup);
describe('Original held/reversal correction recovery',()=>{
 it('persists before a single dispatch despite double click, retaining the original request on a lost reply',async()=>{
  h.resolve.mockImplementation(async(_client,original)=>{expect(JSON.parse(localStorage.getItem(key)!)).toEqual(original);throw Error('lost');});const{result}=renderHook(()=>useTournamentCorrection(client,backend,identity,vi.fn(),vi.fn()));act(()=>{void result.current.begin('request',selection,'Original explicit reason');void result.current.begin('request',selection,'Different later reason');});await waitFor(()=>expect(h.resolve).toHaveBeenCalledTimes(1));expect(JSON.parse(localStorage.getItem(key)!).payload.reason).toBe('Original explicit reason');
 });
 it('recovers an original committed proof after reload without another apply, with changing callback identities',async()=>{
  localStorage.setItem(key,JSON.stringify(intent));h.resolve.mockResolvedValue({kind:'confirmed',originalReceipt:{status:'held'}});const{result,rerender}=renderHook(()=>useTournamentCorrection(client,backend,identity,vi.fn(),vi.fn()));rerender();await act(async()=>result.current.resume());expect(h.resolve.mock.calls[0].slice(1,3)).toEqual([intent,'read']);expect(h.resolve).toHaveBeenCalledTimes(1);expect(localStorage.getItem(key)).toBeNull();expect(result.current.outcome?.intent).toEqual(intent);
 });
 it('retries exactly the stored reason and key after the server proves the original missing',async()=>{
  localStorage.setItem(key,JSON.stringify(intent));h.resolve.mockResolvedValueOnce({kind:'missing'}).mockResolvedValueOnce({kind:'confirmed',originalReceipt:{status:'held'}});const{result}=renderHook(()=>useTournamentCorrection(client,backend,identity,vi.fn(),vi.fn()));await act(async()=>result.current.resume());expect(h.resolve.mock.calls.map(args=>args.slice(1,3))).toEqual([[intent,'read'],[intent,'apply']]);expect(localStorage.getItem(key)).toBeNull();
 });
 it('retains the original intent on current-role denial',async()=>{
  localStorage.setItem(key,JSON.stringify(intent));h.resolve.mockRejectedValue(Object.assign(Error('denied'),{reason:'not_allowed'}));const{result}=renderHook(()=>useTournamentCorrection(client,backend,identity,vi.fn(),vi.fn()));await act(async()=>result.current.resume());expect(localStorage.getItem(key)).toBe(JSON.stringify(intent));expect(h.resolve).toHaveBeenCalledTimes(1);
 });
 it('does not resend a missing owner approval without current owner capability',async()=>{
  const approval=captureCorrectionIntent('approve',{...selection,canApprove:true,correctionRequestId:other},id,backend,id,id,'Original explicit owner reason');localStorage.setItem(key,JSON.stringify(approval));h.resolve.mockResolvedValue({kind:'missing'});const{result}=renderHook(()=>useTournamentCorrection(client,backend,identity,vi.fn(),vi.fn()));await act(async()=>result.current.resume());expect(h.resolve).toHaveBeenCalledTimes(1);expect(localStorage.getItem(key)).toBe(JSON.stringify(approval));
 });
 it('does not resend a missing request into another selected counter tournament',async()=>{
  localStorage.setItem(key,JSON.stringify(intent));h.resolve.mockResolvedValue({kind:'missing'});const{result}=renderHook(()=>useTournamentCorrection(client,backend,{...identity,activeTournamentId:other},vi.fn(),vi.fn()));await act(async()=>result.current.resume());expect(h.resolve).toHaveBeenCalledTimes(1);expect(localStorage.getItem(key)).toBe(JSON.stringify(intent));
 });
 it('ignores a late proof after hiding the tab, preserving its pending journal',async()=>{
  localStorage.setItem(key,JSON.stringify(intent));let finish:(proof:unknown)=>void;h.resolve.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const retired=vi.fn(),{result}=renderHook(()=>useTournamentCorrection(client,backend,identity,vi.fn(),retired));act(()=>{void result.current.resume();});await waitFor(()=>expect(h.resolve).toHaveBeenCalledTimes(1));act(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await act(async()=>finish({kind:'confirmed',originalReceipt:{status:'held'}}));expect(localStorage.getItem(key)).toBe(JSON.stringify(intent));expect(result.current.outcome).toBeNull();expect(retired).toHaveBeenCalled();
 });
});
