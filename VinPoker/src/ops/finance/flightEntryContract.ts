import { z } from "zod";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const uuid = z.string().uuid();
const when = z.string().datetime({ offset:true });
// Date.parse truncates PostgreSQL timestamps to milliseconds.
export function compareEntryTime(a:string,b:string) {
  const micros = (time:string) => Number((time.match(/\.(\d+)/)?.[1] ?? "").padEnd(6,"0").slice(3,6));
  return Date.parse(a)-Date.parse(b) || micros(a)-micros(b);
}
const counts = z.object({
  buys: count, firstEntries: count, reentries: count, uniquePlayers: count,
});
const validTotals = (v:z.infer<typeof counts>) => v.firstEntries+v.reentries === v.buys &&
  v.uniquePlayers <= v.buys && (v.buys === 0 || v.uniquePlayers > 0);
const totals = counts.refine(validTotals);
// A player can have a first entry in every flight, but counts once for the event.
const flightTotals = totals.refine(v=>v.firstEntries<=v.uniquePlayers);
export const summary = z.object({
  clubId:uuid, tournamentId:uuid, eventId:uuid,
  asOf:when, flight:flightTotals.nullable(), event:totals.nullable(),
}).refine(({flight,event}) => !event || (!!flight && event.firstEntries>=flight.firstEntries
  && event.reentries>=flight.reentries && event.uniquePlayers>=flight.uniquePlayers
  // Each additional distinct person must have at least one buy outside the selected flight.
  && event.uniquePlayers-flight.uniquePlayers<=event.buys-flight.buys));

export type Summary = z.infer<typeof summary>;
export type Kind = "all" | "first" | "again";
export type Cursor = { created: string; id: string };
const detail = z.object({
  summary, selected: uuid.nullable(), kind:z.enum(["all","first","again"]),
  flights:z.array(counts.extend({id:uuid,name:z.string().trim().min(1)}).refine(validTotals).refine(v=>v.firstEntries<=v.uniquePlayers)),
  count, more:z.boolean(), rows:z.array(z.object({
    id:uuid,flight:uuid,created:when,code:z.string().trim().min(1),again:z.boolean(),
    pay:z.string().regex(/^[1-9][0-9]{0,18}$/),
  })).max(25),
});
export type EntryDetail = z.infer<typeof detail>;
export type Totals = z.infer<typeof totals>;
export function sameCounts(a:Totals,b:Totals) {
  return a.buys===b.buys && a.firstEntries===b.firstEntries && a.reentries===b.reentries && a.uniquePlayers===b.uniquePlayers;
}

export function parseEntryDetail(raw: unknown, scope:Pick<Summary,"clubId"|"tournamentId"|"eventId">, selected:string|null, kind:Kind, before?:Cursor) {
  const data = detail.parse(raw);
  const {event,flight,clubId,tournamentId,eventId} = data.summary;
  const flights = new Map(data.flights.map(row=>[row.id,row]));
  const focus = flights.get(tournamentId);
  if (!event || !flight || !focus || !sameCounts(flight,focus) || flights.size !== data.flights.length ||
    clubId!==scope.clubId || tournamentId!==scope.tournamentId || eventId!==scope.eventId ||
    selected!==data.selected || kind!==data.kind ||
    data.flights.some(f=>f.uniquePlayers>event.uniquePlayers) ||
    event.uniquePlayers>data.flights.reduce((sum,f)=>sum+f.uniquePlayers,0) ||
    data.flights.reduce((sum,f)=>sum+f.buys,0)!==event.buys ||
    data.flights.reduce((sum,f)=>sum+f.reentries,0)!==event.reentries)
    throw Error("entry_detail_scope");
  const group = selected ? flights.get(selected) : event;
  if (!group || data.count !== group[kind==="all"?"buys":kind==="again"?"reentries":"firstEntries"] ||
    data.rows.length>data.count || (!before && data.rows.length!==Math.min(25,data.count)) ||
    (!before && data.more!==(data.count>25)) || (data.more && data.rows.length!==25) ||
    new Set(data.rows.map(r=>r.id)).size!==data.rows.length)
    throw Error("entry_detail_count");
  // A partial page cannot exceed a flight's declared total for either entry type.
  const remaining = new Map(data.flights.map(f=>[f.id,{first:f.firstEntries,again:f.reentries}]));
  for(const [i,row] of data.rows.entries()){
    const prev = i ? data.rows[i-1] : before;
    const available = remaining.get(row.flight);
    const kindKey = row.again ? "again" : "first";
    const order = prev ? compareEntryTime(row.created,prev.created) : 0;
    if (!available || !available[kindKey] || (selected && selected!==row.flight) ||
      (kind!=="all" && row.again!==(kind==="again")) ||
      (prev && (prev.id===row.id || order>0 || (order===0 && row.id>=prev.id))))
      throw Error("entry_detail_row");
    available[kindKey]--;
  }
  return data;
}

// Retain only the fields needed to reconcile pages, never payment amounts or codes.
export function entryCheckpoint(data: EntryDetail) {
  const last = data.rows.at(-1)!;
  return {
    id: last.id, created: last.created, asOf: data.summary.asOf,
    rows: data.rows.map(({id, flight, again}) => ({id, flight, again})),
  };
}
export type EntryCheckpoint = ReturnType<typeof entryCheckpoint>;

export function entryBreakdown(data: EntryDetail) {
  // Exclude the snapshot clock, labels and display order, which may change independently.
  return JSON.stringify([data.summary.event, data.flights.map(f =>
    [f.id, f.buys, f.firstEntries, f.reentries, f.uniquePlayers] as const
  ).sort(([a],[b]) => a.localeCompare(b))]);
}

export function continuesEntries(data: EntryDetail, prior: EntryCheckpoint[], breakdown: string) {
  const previous = prior.at(-1);
  if (!previous) return true;
  if (compareEntryTime(data.summary.asOf, previous.asOf) < 0 || entryBreakdown(data) !== breakdown) return false;
  const left = data.count - prior.length * 25;
  if (left <= 0 || data.rows.length !== Math.min(25, left) || data.more !== (left > 25)) return false;
  const ids = new Set<string>();
  const remaining = new Map(data.flights.map(f => [f.id, {first:f.firstEntries, again:f.reentries}]));
  for (const page of [...prior, data]) {
    for (const row of page.rows) {
      const available = remaining.get(row.flight);
      const key = row.again ? "again" : "first";
      if (ids.has(row.id) || !available?.[key]) return false;
      ids.add(row.id);
      available[key]--;
    }
  }
  return true;
}
