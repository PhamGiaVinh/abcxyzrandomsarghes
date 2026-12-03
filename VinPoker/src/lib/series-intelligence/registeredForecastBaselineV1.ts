import {forecastInputSchemaV1} from './forecastInputV1';
import {naiveBaseline} from './naiveBaseline';
import {canonicalHash,sha256Hex} from './provenanceHash';
import {typeOf} from './seriesEventType';
import type {SeriesEvent} from './nativeData';
import type {ForecastOptions} from './turnoutForecast';

export const REGISTERED_BASELINE_VERSION='series-last3-same-type-mean-v1' as const;
type Horizon='T-21'|'T-7'|'T-1'|'T-0';
function baselineMillis(value:string|null|undefined){
 if(!value||value.startsWith('0000-')||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))return NaN;
 const at=Date.parse(value),calendar=Date.parse(value.slice(0,10)+'T00:00:00Z');
 if(!Number.isFinite(at)||!Number.isFinite(calendar)||new Date(calendar).toISOString().slice(0,10)!==value.slice(0,10))return NaN;
 return at;
}
/** Preparation only: the server must atomically register this with the new snapshot.
 * Old snapshots have no registered comparator; never attach one retrospectively. */
export async function prepareRegisteredForecastBaselineV1(input:{payload:unknown;asOfTs:string;issuedAt:string;horizon:Horizon}){
 // Zod enforces required fields at runtime; this project disables strictNullChecks,
 // which otherwise makes its inferred object properties appear optional.
 const payload=forecastInputSchemaV1.parse(input.payload) as {event:SeriesEvent;history:SeriesEvent[];options:ForecastOptions},target=payload.event;
 const asOf=baselineMillis(input.asOfTs),issued=baselineMillis(input.issuedAt),starts=baselineMillis(target.event_date);
 if(!Number.isFinite(asOf)||!Number.isFinite(issued)||!Number.isFinite(starts)||asOf>issued||issued>starts
  ||!['T-21','T-7','T-1','T-0'].includes(input.horizon))throw Error('baseline_invalid_timing');
 if([target.total_entries,target.unique_entries,target.reentries,target.prize_pool_actual,target.outcome_available_at].some(x=>x!=null))throw Error('baseline_target_outcome_present');
 const excluded={unavailable:0,afterCutoff:0,noOutcome:0},ids=new Set<string>(),eligible:typeof payload.history=[];
 let sum=0;
 for(const row of payload.history){
  if(row.clubId!==target.clubId)throw Error('baseline_club_mismatch');
  const normalizedId=row.event_id.normalize('NFC');
  if(ids.has(normalizedId)||normalizedId===target.event_id.normalize('NFC'))throw Error('baseline_duplicate_event');ids.add(normalizedId);
  if(row.total_entries===null){excluded.noOutcome++;continue;}
  if(!Number.isSafeInteger(row.total_entries)||row.total_entries<0)throw Error('baseline_invalid_count');
  if(!row.outcome_available_at){excluded.unavailable++;continue;}
  const available=baselineMillis(row.outcome_available_at),eventAt=baselineMillis(row.event_date);
  if(!Number.isFinite(available)||!Number.isFinite(eventAt)||available<eventAt)throw Error('baseline_invalid_availability');
  if(available>asOf||eventAt>=starts||eventAt>asOf){excluded.afterCutoff++;continue;}
  sum+=row.total_entries;if(!Number.isSafeInteger(sum))throw Error('baseline_invalid_count');eligible.push(row);
 }
 // Hash ties avoid JS UTF-16 versus PostgreSQL collation differences for CSV IDs.
 const idHashes=new Map(await Promise.all(eligible.map(async row=>[row.event_id,await sha256Hex(row.event_id.normalize('NFC'))] as const)));
 eligible.sort((a,b)=>Date.parse(b.event_date!)-Date.parse(a.event_date!)||(idHashes.get(a.event_id)!<idHashes.get(b.event_id)!?-1:idHashes.get(a.event_id)!>idHashes.get(b.event_id)!?1:0));
 const baseline=naiveBaseline(eligible,target.event_name,target.event_date,3);
 const identity={version:REGISTERED_BASELINE_VERSION,clubId:target.clubId,eventId:target.event_id,
  eventType:typeOf(target.event_name),horizon:input.horizon,unit:'entries' as const,
  asOfTs:new Date(asOf).toISOString(),issuedAt:new Date(issued).toISOString()};
 // The snapshot retains full model inputs. This hash covers only baseline facts,
 // using safe integers/machine fields that the existing server hash can reproduce.
 const inputHash=await canonicalHash({...identity,history:eligible.map(row=>({
  eventIdHash:idHashes.get(row.event_id)!,eventType:typeOf(row.event_name),entries:row.total_entries,
  eventAt:new Date(row.event_date!).toISOString(),outcomeAvailableAt:new Date(row.outcome_available_at!).toISOString(),source:row.source,
 }))});
 return Object.freeze({...identity,inputHash,estimate:baseline.value,count:baseline.count,sameType:baseline.sameType,
  historyPoolIds:Object.freeze(eligible.map(row=>row.event_id)),excluded:Object.freeze(excluded)});
}
