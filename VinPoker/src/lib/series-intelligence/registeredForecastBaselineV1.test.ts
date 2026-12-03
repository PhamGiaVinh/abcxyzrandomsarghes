import {describe,expect,it} from 'vitest';
import {buildForecastInputPayloadV1} from './forecastInputV1';
import type {SeriesEvent} from './nativeData';
import {prepareRegisteredForecastBaselineV1} from './registeredForecastBaselineV1';

const event=(id:string,date:string,count:number|null,available:string|null):SeriesEvent=>({event_id:id,event_name:'Main Event',event_date:date,total_entries:count,outcome_available_at:available,clubId:'club-x',source:'native',buy_in:100,fee:null,serviceFeeAmount:null,gtd:null,prize_pool_actual:null,unique_entries:null,reentries:null,missingFields:[]});
const target=event('future','2026-12-10T12:00:00Z',null,null);
const past=event('past','2026-12-01T12:00:00Z',100,'2026-12-02T00:00:00Z');
const input=(history:SeriesEvent[])=>({payload:buildForecastInputPayloadV1(target,history,{}),asOfTs:'2026-12-09T12:00:00Z',issuedAt:'2026-12-09T12:00:01Z',horizon:'T-1' as const});
describe('baseline captured before a prospective forecast',()=>{
 it('hashes the facts consumed by the baseline, independently of unused prices and model options',async()=>{
  const original=await prepareRegisteredForecastBaselineV1(input([past]));
  const changed=input([{...past,buy_in:123.45,fee:0.125}]);
  changed.payload.options={calendarFeatures:true};
  expect((await prepareRegisteredForecastBaselineV1(changed)).inputHash).toBe(original.inputHash);
 });
 it('rejects duplicate source IDs that differ only in Unicode normalization',async()=>{
  await expect(prepareRegisteredForecastBaselineV1(input([{...past,event_id:'é'},{...past,event_id:'e\u0301'}]))).rejects.toThrow('baseline_duplicate_event');
 });
 it('requires absolute timestamps or date-only UTC and rejects impossible calendar dates',async()=>{
  await expect(prepareRegisteredForecastBaselineV1(input([{...past,outcome_available_at:'2026-12-02T00:00:00'}]))).rejects.toThrow('baseline_invalid_availability');
  await expect(prepareRegisteredForecastBaselineV1(input([{...past,event_date:'2026-02-31T00:00:00Z'}]))).rejects.toThrow('baseline_invalid_availability');
  await expect(prepareRegisteredForecastBaselineV1({...input([past]),issuedAt:'2026-12-09T12:00:01'})).rejects.toThrow('baseline_invalid_timing');
 });
 it('excludes late CSV outcomes and unknown availability instead of using event date alone',async()=>{
  const late={...event('late','2026-12-01T00:00:00Z',900,'2026-12-12T00:00:00Z'),source:'csv' as const};
  const value=await prepareRegisteredForecastBaselineV1(input([past,late,event('unknown','2026-12-01T01:00:00Z',700,null)]));
  expect(value.estimate).toBe(100);expect(value.historyPoolIds).toEqual(['past']);expect(value.excluded).toEqual({unavailable:1,afterCutoff:1,noOutcome:0});
  expect(value.inputHash).toBe((await prepareRegisteredForecastBaselineV1(input([past]))).inputHash);
 });
 it('freezes the existing last-three same-format mean and its exact input identity',async()=>{
  const args=input([past,event('b','2026-12-02T12:00:00Z',120,'2026-12-03T00:00:00Z'),event('c','2026-12-03T12:00:00Z',140,'2026-12-04T00:00:00Z')]);
  const result=await prepareRegisteredForecastBaselineV1(args);expect(result.estimate).toBe(120);expect(result.count).toBe(3);expect(result.sameType).toBe(true);expect(result.inputHash).toMatch(/^[a-f0-9]{64}$/);expect(Object.isFrozen(result.historyPoolIds)).toBe(true);
  args.payload.history[0].total_entries=999;expect(result.estimate).toBe(120);expect((await prepareRegisteredForecastBaselineV1(args)).inputHash).not.toBe(result.inputHash);
 });
 it('records unavailable baseline as null and keeps a genuine zero',async()=>{
  expect((await prepareRegisteredForecastBaselineV1(input([]))).estimate).toBeNull();expect((await prepareRegisteredForecastBaselineV1(input([{...past,total_entries:0}]))).estimate).toBe(0);
 });
 it('rejects another club, duplicate source identities, unsafe counts and invalid timing',async()=>{
  await expect(prepareRegisteredForecastBaselineV1(input([{...past,clubId:'club-y'}]))).rejects.toThrow('baseline_club_mismatch');
  await expect(prepareRegisteredForecastBaselineV1(input([past,past]))).rejects.toThrow('baseline_duplicate_event');
  await expect(prepareRegisteredForecastBaselineV1(input([{...past,total_entries:1.5}]))).rejects.toThrow('baseline_invalid_count');
  await expect(prepareRegisteredForecastBaselineV1({...input([past]),issuedAt:'2026-12-08T00:00:00Z'})).rejects.toThrow('baseline_invalid_timing');
 });
 it('rejects a history outcome that claims availability before its event occurred',async()=>{
  await expect(prepareRegisteredForecastBaselineV1(input([event('impossible','2026-12-08T00:00:00Z',100,'2026-12-07T00:00:00Z')]))).rejects.toThrow('baseline_invalid_availability');
 });
});
