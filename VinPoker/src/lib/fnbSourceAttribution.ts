type Amounts={revenue:number;cogs:number;comp_cogs:number;contribution:number;recognition_count:number;recognized_order_count:number};
export type FnbSourceGroup=Amounts&{source_kind:'tournament'|'unallocated';tournament_id:string|null;series_id:null;name:string};
export type FnbSourceAttribution={version:1;club_id:string;from:string;to:string;as_of:string;source_revision:string;
 series_source_available:false;has_activity:boolean;totals:Amounts;groups:FnbSourceGroup[];unallocated_reasons:Array<{reason:string;orders:number}>};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
function instantMicros(v:unknown):bigint|null{
 if(typeof v!=='string')return null;
 const m=/^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(v);
 if(!m)return null;const base=Date.parse(m[1]+m[3]);
 return Number.isFinite(base)?BigInt(base)*1000n+BigInt((m[2]??'').padEnd(6,'0')):null;
}
const keys=['revenue','cogs','comp_cogs','contribution','recognition_count','recognized_order_count'] as const;
function amounts(v:unknown):v is Amounts & Record<string,unknown>{
 return object(v)&&keys.every(k=>integer(v[k]))&&(v.recognition_count as number)>=0
  &&(v.recognized_order_count as number)>=0&&(v.recognized_order_count as number)<=(v.recognition_count as number)
  &&v.contribution===(v.revenue as number)-(v.cogs as number)-(v.comp_cogs as number);
}
export function parseFnbSourceAttribution(value:unknown,club:string,from:string,to:string):FnbSourceAttribution{
 const fail=()=>{throw Error('FNB_SOURCE_REPORT_UNVERIFIED');};
 if(!object(value)||value.version!==1||value.club_id!==club||!uuid(club)
  ||instantMicros(value.from)===null||instantMicros(value.from)!==instantMicros(from)
  ||instantMicros(value.to)===null||instantMicros(value.to)!==instantMicros(to)
  ||instantMicros(value.as_of)===null||typeof value.source_revision!=='string'||!/^[a-f0-9]{32}$/.test(value.source_revision)
  ||value.series_source_available!==false||typeof value.has_activity!=='boolean'||!amounts(value.totals)
  ||!Array.isArray(value.groups)||!Array.isArray(value.unallocated_reasons))return fail();
 const seen=new Set<string>(),sum:Amounts={revenue:0,cogs:0,comp_cogs:0,contribution:0,recognition_count:0,recognized_order_count:0};
 for(const g of value.groups){
  if(!object(g)||!amounts(g)||!['tournament','unallocated'].includes(String(g.source_kind))||g.series_id!==null
   ||typeof g.name!=='string'||!g.name.trim()||(g.source_kind==='tournament'?!uuid(g.tournament_id):g.tournament_id!==null))return fail();
  const key=String(g.source_kind)+':'+String(g.tournament_id);if(seen.has(key))return fail();seen.add(key);
  for(const k of keys){sum[k]+=g[k];if(!Number.isSafeInteger(sum[k]))return fail();}
 }
 if(keys.some(k=>sum[k]!==value.totals[k])||value.has_activity!==(value.totals.recognition_count>0))return fail();
 const reasons=new Set<string>();for(const r of value.unallocated_reasons){
  if(!object(r)||typeof r.reason!=='string'||!r.reason||!integer(r.orders)||r.orders<=0||reasons.has(r.reason))return fail();reasons.add(r.reason);
 }
 return value as FnbSourceAttribution;
}
