type TimedRow = {id: string; created_at: string};

// Keep PostgreSQL microseconds when HTTP and Realtime use different UTC offsets.
export function messageOrder(a: TimedRow, b: TimedRow) {
  const micros = (time: string) => Date.parse(time) * 1000 +
    Number((time.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6));
  return micros(a.created_at) - micros(b.created_at) || (a.id < b.id ? -1 : a.id === b.id ? 0 : 1);
}

export function olderFilter(row: TimedRow) {
  const {created_at: time, id} = row;
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(time) ||
      !Number.isFinite(Date.parse(time))) throw new Error("invalid_message_cursor");
  return `created_at.lt.${time},and(created_at.eq.${time},id.lt.${id})`;
}

export function compareTime(time:string,other:string){
  return messageOrder({id:"",created_at:time},{id:"",created_at:other});
}
