// Only the disposable ticket fixture has this synthetic seat and one move.
export function ticketDrift(sql, ticket) {
  const fixture = sql(`SELECT current_database(),current_user,inet_server_addr(),inet_server_port()`).trim();
  if (fixture !== "vp_ai_00|vp_fixture|127.0.0.1|56483") throw Error("local seat fixture only");
  const source = `FROM public.tournament_seats s JOIN public.seat_draw_receipts r ON s.id=r.seat_id
    JOIN public.seat_assignment_history h ON h.entry_id=s.entry_id WHERE r.receipt_code='TEST-SEAT'`;
  const snapshot = () => sql(`SELECT row_to_json(x) FROM (SELECT s.*,h.metadata,r.cancelled_at,
    (SELECT closed_at FROM public.table_sessions WHERE id=s.table_session_id) closed_at,
    (SELECT seat_number FROM public.tournament_entries WHERE id=s.entry_id) entry_number,
    (SELECT table_number FROM public.tournament_tables WHERE id=s.tournament_table_id) logical_number
    ${source}) x`).trim();
  const before = snapshot(), seat = JSON.parse(before);
  if (!seat.is_active || seat.closed_at || seat.cancelled_at || seat.entry_number!==4 ||
      seat.logical_number!==7 || seat.metadata.receipt_code!=="TEST-SEAT") throw Error("unexpected seat");
  const changes = [
    ["table_sessions","id",seat.table_session_id,"closed_at","now()","NULL"],
    ["tournament_seats","id",seat.id,"is_active","false","true"],
    ["seat_draw_receipts","seat_id",seat.id,"cancelled_at","now()","NULL"],
    ["tournament_entries","id",seat.entry_id,"seat_number","5","4"],
    ["tournament_tables","id",seat.tournament_table_id,"table_number","8","7"],
    ...["metadata-'destination_session_id'",`metadata||'{"receipt_code":"STALE"}'::jsonb`,
      `metadata||'{"chip_count_at_move":"30000"}'::jsonb`,`metadata||'{"chip_count_at_move":2147483648}'::jsonb`,
      "metadata-'to_tournament_table_id'"].map(value=>["seat_assignment_history","entry_id",seat.entry_id,
        "metadata",value,"'"+JSON.stringify(seat.metadata).replaceAll("'","''")+"'::jsonb"]),
  ];
  for (const [index,[table,key,id,column,change,restore]] of changes.entries()) {
    const n = 186+index;
    const set = value => sql(`UPDATE public.${table} SET ${column}=${value} WHERE ${key}='${id}'`);
    set(change);
    try {
      if (snapshot()===before) throw Error("missing change T"+n);
      ticket("review",2000+2*n);
    } finally {
      set(restore);
    }
    if (snapshot()!==before) throw Error("failed to restore T"+n);
    ticket("original",2001+2*n);
    console.log("PASS T"+n+" ticket webhook review restored original");
  }
}
