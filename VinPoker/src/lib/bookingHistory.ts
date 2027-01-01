type Row = {id:string; created_at:string};

// PostgreSQL orders by (created_at, id). Date.parse alone drops the last three
// fractional digits, and realtime can use a different UTC offset from PostgREST.
function micros(time:string) {
  return Number((time.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3,6));
}
export function compareBookingRows(a:Row,b:Row){
  return Date.parse(a.created_at)-Date.parse(b.created_at)
    || micros(a.created_at)-micros(b.created_at)
    || (a.id===b.id?0:a.id<b.id?-1:1);
}

export function checkBookingPage<T extends Row>(rows:T[],before?:Row){
  if(rows.length>60||new Set(rows.map(row=>row.id)).size!==rows.length||
    rows.some((row,i)=>!Number.isFinite(Date.parse(row.created_at))||
      (i>0&&compareBookingRows(rows[i-1],row)>=0)||
      (before&&(row.id===before.id||compareBookingRows(row,before)>=0)))){
    throw new Error('booking_page_cursor');
  }
  return rows;
}

// Do not publish partial history if access changes or a cursor stops advancing.
export async function bookingWindow<T extends Row>(
  previous:Row|undefined,
  read:(before?:T)=>Promise<{rows:T[];more:boolean}>,
  active:()=>boolean
){
  const pages:T[][]=[];
  const ids=new Set<string>();
  let before:T|undefined;
  while(active()){
    const {rows,more}=await read(before);
    if(!active())return;
    if(previous&&!rows.length)throw new Error('booking_missing_history');
    checkBookingPage(rows,before);
    for(const row of rows){
      if(ids.has(row.id))throw new Error('booking_repeat');
      ids.add(row.id);
    }
    pages.push(rows);
    if(!previous||!more||!rows.length||compareBookingRows(rows[0],previous)<=0){
      return {rows:pages.reverse().flat(),more};
    }
    before=rows[0];
  }
}
