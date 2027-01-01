import {describe,it,expect} from 'vitest';
import {parseWageMinuteAttribution} from './wageMinuteAttribution';
const club='37410000-0000-4000-8000-000000000011',tour='37410000-0000-4000-8000-000000000101';
const from='2026-12-01T00:00:00+07:00',to='2026-12-01T23:59:59.999999+07:00';
const report=()=>({version:1,club_id:club,from,to,policy_version:'verified_minutes_v1',revision:1,source_revision:'a'.repeat(32),
 captured_at:'2026-12-01T04:00:00+07:00',source_current:true,source_count:1,
 totals:{source_cost_vnd:500000,allocated_vnd:300000,unallocated_vnd:200000},
 groups:[{tournament_id:tour,name:'Giải A',amount_vnd:300000,verified_minutes:60},
 {tournament_id:null,name:'Chưa phân bổ',amount_vnd:200000,verified_minutes:null}]});
describe('verified wage minute report',()=>{
 it('accepts saved signed amounts and unknown duration without inventing zero minutes',()=>{
  expect(parseWageMinuteAttribution(report(),club,from,to).groups[1].verified_minutes).toBeNull();
  const negative=report();
  negative.groups.forEach(g=>{g.amount_vnd=-g.amount_vnd;});
  negative.totals={source_cost_vnd:-500000,allocated_vnd:-300000,unallocated_vnd:-200000};
  expect(parseWageMinuteAttribution(negative,club,from,to).totals.source_cost_vnd).toBe(-500000);
 });
 it('retains historical values with explicit stale source status',()=>{
  expect(parseWageMinuteAttribution({...report(),source_current:false},club,from,to).source_current).toBe(false);
 });
 it('accepts explicit empty server evidence',()=>{
  const r={...report(),source_count:0,groups:[],totals:{source_cost_vnd:0,allocated_vnd:0,unallocated_vnd:0}};
  expect(parseWageMinuteAttribution(r,club,from,to).source_count).toBe(0);
 });
 it.each(['club','range','total','split','duplicate','unsafe','revision','private','minutes','sourceStatus'] as const)('rejects %s drift',kind=>{
  const r=report();
  if(kind==='club')r.club_id='37410000-0000-4000-8000-000000000012';
  if(kind==='range')r.to='2026-12-01T23:59:59.999998+07:00';
  if(kind==='total')r.totals.source_cost_vnd++;
  if(kind==='split')r.totals.allocated_vnd++;
  if(kind==='duplicate')r.groups.push(r.groups[0]);
  if(kind==='unsafe')r.groups[0].amount_vnd=Number.MAX_SAFE_INTEGER+1;
  if(kind==='revision')r.revision=0;
  if(kind==='private')Object.assign(r,{sources:[{employee:'private'}]});
  if(kind==='minutes')r.groups[0].verified_minutes=-1;
  if(kind==='sourceStatus')Object.assign(r,{source_current:undefined});
  expect(()=>parseWageMinuteAttribution(r,club,from,to)).toThrow('WAGE_ALLOCATION_UNVERIFIED');
 });
});
