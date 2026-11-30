import {describe,it,expect} from 'vitest';
import {parseFnbSourceAttribution} from './fnbSourceAttribution';
const club='37300000-0000-4000-8000-000000000001',tour='37300000-0000-4000-8000-000000000002';
const from='2026-12-01T00:00:00+07:00',to='2026-12-01T23:59:59.999999+07:00';
const fixture=()=>({version:1,club_id:club,from,to,as_of:'2026-12-01T01:00:00+07:00',source_revision:'a'.repeat(32),
 series_source_available:false,has_activity:true,
 totals:{revenue:200000,cogs:60000,comp_cogs:0,contribution:140000,recognition_count:2,recognized_order_count:2},
 groups:[{source_kind:'tournament',tournament_id:tour,name:'Giải1',series_id:null,revenue:180000,cogs:30000,comp_cogs:0,contribution:150000,recognition_count:1,recognized_order_count:1},
 {source_kind:'unallocated',tournament_id:null,name:'Chưa phân bổ',series_id:null,revenue:20000,cogs:30000,comp_cogs:0,contribution:-10000,recognition_count:1,recognized_order_count:1}],
 unallocated_reasons:[{reason:'no_canonical_reference',orders:1}]});
describe('frozen FNB source report boundary',()=>{
 it('accepts grouped contribution and explicit unallocated money without relabeling profit',()=>{
  expect(parseFnbSourceAttribution(fixture(),club,from,to).totals.contribution).toBe(140000);
 });
 it.each(['club','range','microsecond','sum','contribution','duplicate','activity','series','unsafe','missing'])('rejects unverified %s',kind=>{
  const v=fixture();if(kind==='club')v.club_id=tour;if(kind==='range')v.from='2026-11-01T00:00:00+07:00';
  if(kind==='microsecond')v.to='2026-12-01T23:59:59.999998+07:00';
  if(kind==='sum')v.groups[0].revenue++;
  if(kind==='contribution')v.groups[1].contribution=0;
  if(kind==='duplicate')v.groups[1]={...v.groups[0]};
  if(kind==='activity')v.has_activity=false;if(kind==='series')v.series_source_available=true;
  if(kind==='unsafe')v.totals.revenue=Number.MAX_SAFE_INTEGER+1;
  if(kind==='missing')Reflect.deleteProperty(v,'source_revision');
  expect(()=>parseFnbSourceAttribution(v,club,from,to)).toThrow();
 });
 it('keeps a net-zero day with activity distinct from an empty day',()=>{
  const v=fixture();v.groups=[{...v.groups[1],revenue:0,cogs:0,contribution:0,recognition_count:2,recognized_order_count:1}];
  v.totals={revenue:0,cogs:0,comp_cogs:0,contribution:0,recognition_count:2,recognized_order_count:1};
  expect(parseFnbSourceAttribution(v,club,from,to).has_activity).toBe(true);
 });
});
