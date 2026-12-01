import {forecastInputSchemaV1,buildForecastInputPayloadV1} from './forecastInputV1';
import {naiveBaseline} from './naiveBaseline';
import {canonicalHash} from './provenanceHash';
import {typeOf} from './seriesEventType';
import type {SeriesEvent} from './nativeData';
import type {ForecastOptions} from './turnoutForecast';

export const REGISTERED_BASELINE_VERSION='series-last3-same-type-mean-v1' as const;
type Horizon='T-21'|'T-7'|'T-1'|'T-0';
/** Preparation only: the server must atomically register this with the new snapshot.
 * Old snapshots have no registered comparator; never attach one retrospectively. */
export async function prepareRegisteredForecastBaselineV1(input:{payload:unknown;asOfTs:string;issuedAt:string;horizon:Horizon}){
 // Zod enforces required fields at runtime; this project disables strictNullChecks,
 // which otherwise makes its inferred object properties appear optional.
 const payload=forecastInputSchemaV1.parse(input.payload) as {event:SeriesEvent;history:SeriesEvent[];options:ForecastOptions},target=payload.event;
 const asOf=Date.parse(input.asOfTs),issued=Date.parse(input.issuedAt),starts=Date.parse(target.event_date??'');
 if(!Number.isFinite(asOf)||!Number.isFinite(issued)||!Number.isFinite(starts)||asOf>issued||issued>starts
  ||!['T-21','T-7','T-1','T-0'].includes(input.horizon))throw Error('baseline_invalid_timing');
 if([target.total_entries,target.unique_entries,target.reentries,target.prize_pool_actual,target.outcome_available_at].some(x=>x!=null))throw Error('baseline_target_outcome_present');
 const excluded={unavailable:0,afterCutoff:0,noOutcome:0},ids=new Set<string>(),eligible:typeof payload.history=[];
 let sum=0;
 for(const row of payload.history){
  if(row.clubId!==target.clubId)throw Error('baseline_club_mismatch');
  if(ids.has(row.event_id)||row.event_id===target.event_id)throw Error('baseline_duplicate_event');ids.add(row.event_id);
  if(row.total_entries===null){excluded.noOutcome++;continue;}
  if(!Number.isSafeInteger(row.total_entries)||row.total_entries<0)throw Error('baseline_invalid_count');
  if(!row.outcome_available_at){excluded.unavailable++;continue;}
  const available=Date.parse(row.outcome_available_at),eventAt=Date.parse(row.event_date??'');
  if(!Number.isFinite(available)||!Number.isFinite(eventAt)||available<eventAt)throw Error('baseline_invalid_availability');
  if(available>asOf||eventAt>=starts||eventAt>asOf){excluded.afterCutoff++;continue;}
  sum+=row.total_entries;if(!Number.isSafeInteger(sum))throw Error('baseline_invalid_count');eligible.push(row);
 }
 // Stable tie ordering; the existing baseline still owns selection/fallback/rounding.
 eligible.sort((a,b)=>Date.parse(b.event_date!)-Date.parse(a.event_date!)||(a.event_id<b.event_id?-1:a.event_id>b.event_id?1:0));
 const baseline=naiveBaseline(eligible,target.event_name,target.event_date,3);
 const identity={version:REGISTERED_BASELINE_VERSION,clubId:target.clubId,eventId:target.event_id,
  eventType:typeOf(target.event_name),horizon:input.horizon,unit:'entries' as const,
  asOfTs:new Date(asOf).toISOString(),issuedAt:new Date(issued).toISOString()};
 // Unavailable outcomes must not affect the reproducible input identity.
 const inputHash=await canonicalHash({...identity,payload:buildForecastInputPayloadV1(target,eligible,payload.options)});
 return Object.freeze({...identity,inputHash,estimate:baseline.value,count:baseline.count,sameType:baseline.sameType,
  historyPoolIds:Object.freeze(eligible.map(row=>row.event_id)),excluded:Object.freeze(excluded)});
}
