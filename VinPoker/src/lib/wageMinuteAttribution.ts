export type WageMinuteGroup={tournament_id:string|null;name:string;amount_vnd:number;verified_minutes:number|null};
export type WageMinuteAttribution={version:1;club_id:string;from:string;to:string;policy_version:'verified_minutes_v1';
 revision:number;source_revision:string;captured_at:string;source_current:boolean;source_count:number;
 totals:{source_cost_vnd:number;allocated_vnd:number;unallocated_vnd:number};groups:WageMinuteGroup[]};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
function instant(v:unknown):bigint|null{
 if(typeof v!=='string')return null;
 const m=/^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(v);
 if(!m)return null;const base=Date.parse(m[1]+m[3]);
 return Number.isFinite(base)?BigInt(base)*1000n+BigInt((m[2]??'').padEnd(6,'0')):null;
}
export function parseWageMinuteAttribution(value:unknown,club:string,from:string,to:string):WageMinuteAttribution{
 const fail=():never=>{throw Error('WAGE_ALLOCATION_UNVERIFIED');};
 if(!record(value)||value.version!==1||value.club_id!==club||!uuid(club)||value.policy_version!=='verified_minutes_v1'
  ||instant(from)===null||instant(value.from)!==instant(from)||instant(to)===null||instant(value.to)!==instant(to)
  ||instant(value.captured_at)===null||!integer(value.revision)||value.revision<1
  ||typeof value.source_revision!=='string'||!/^[0-9a-f]{32}$/.test(value.source_revision)
  ||typeof value.source_current!=='boolean'||!integer(value.source_count)||value.source_count<0||'sources'in value
  ||!record(value.totals)||!Array.isArray(value.groups))return fail();
 const totals=value.totals,seen=new Set<string>();let allocated=0n,unallocated=0n;
 if(!['source_cost_vnd','allocated_vnd','unallocated_vnd'].every(k=>integer(totals[k])))return fail();
 for(const g of value.groups){
  if(!record(g)||(g.tournament_id!==null&&!uuid(g.tournament_id))||typeof g.name!=='string'||!g.name.trim()
   ||!integer(g.amount_vnd)||(g.verified_minutes!==null&&(typeof g.verified_minutes!=='number'
    ||!Number.isFinite(g.verified_minutes)||g.verified_minutes<0)))return fail();
  const key=g.tournament_id===null?'unallocated':String(g.tournament_id).toLowerCase();if(seen.has(key))return fail();seen.add(key);
  if(g.tournament_id===null)unallocated+=BigInt(g.amount_vnd);else allocated+=BigInt(g.amount_vnd);
 }
 if(allocated!==BigInt(totals.allocated_vnd as number)||unallocated!==BigInt(totals.unallocated_vnd as number)
  ||allocated+unallocated!==BigInt(totals.source_cost_vnd as number)
  ||(value.source_count>0&&value.groups.length===0)
  ||(value.source_count===0&&(value.groups.length!==0||allocated!==0n||unallocated!==0n)))return fail();
 return value as WageMinuteAttribution;
}
