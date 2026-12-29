import { z } from "zod";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const uuid = z.string().uuid();
const when = z.string().datetime({ offset:true });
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
  && event.reentries>=flight.reentries && event.uniquePlayers>=flight.uniquePlayers));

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
    data.flights.reduce((sum,f)=>sum+f.buys,0)!==event.buys ||
    data.flights.reduce((sum,f)=>sum+f.reentries,0)!==event.reentries)
    throw Error("entry_detail_scope");
  const group = selected ? flights.get(selected) : event;
  if (!group || data.count !== group[kind==="all"?"buys":kind==="again"?"reentries":"firstEntries"] ||
    data.rows.length>data.count || (!before && data.rows.length!==Math.min(25,data.count)) ||
    (!before && data.more!==(data.count>25)) || (data.more && data.rows.length!==25) ||
    new Set(data.rows.map(r=>r.id)).size!==data.rows.length)
    throw Error("entry_detail_count");
  for(const [i,row] of data.rows.entries()){
    const prev = i ? data.rows[i-1] : before;
    const parent = flights.get(row.flight);
    if (!parent || (row.again ? !parent.reentries : !parent.firstEntries) || (selected && selected!==row.flight) ||
      (kind!=="all" && row.again!==(kind==="again")) ||
      (prev && (prev.id===row.id || Date.parse(row.created)>Date.parse(prev.created) ||
        (row.created===prev.created && row.id>=prev.id))))
      throw Error("entry_detail_row");
  }
  return data;
}
