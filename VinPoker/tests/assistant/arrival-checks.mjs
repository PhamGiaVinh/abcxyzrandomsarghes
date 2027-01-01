import assert from "node:assert/strict";

// After withdrawal and the last-seat race, follow the same TEST ride through dispatch.
export async function arrivalChecks({sql,restart,club,slot,ride,player,pickupList}) {
  const read = query => sql(query).trim();
  if (read("SELECT current_database(),current_user,inet_server_addr(),inet_server_port()")!==
    "vp_ai_00|vp_fixture|127.0.0.1|56483" || ![club,slot,ride].every(s=>/^[0-9a-f-]{36}$/.test(s))) throw Error("isolated only");
  const rpc = (name,body) => fetch("http://127.0.0.1:56484/rpc/assistant_"+name,{
    method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+player},
    body:JSON.stringify(body),redirect:"error"
  });
  const manifest = async () => {
    const res = await rpc("ride_manifest",{p_club:club,p_slot:slot});
    if (!res.ok) throw Error("manifest "+res.status);
    const data = await res.json();
    if (data.club!==club || data.slot!==slot || data.reserved!==data.orders.length) throw Error("dispatch count");
    return data;
  };
  const order = data => data.orders.find(o=>o.ride===ride);
  const arrivals = async () => {
    const res = await pickupList();
    if (!res.ok) throw Error("pickup list "+res.status);
    return (await res.json()).filter(r=>r.ride===ride);
  };
  const pass = (n,label) => console.log("PASS T"+n+" arrival "+([255,256,259,261,262].includes(n)?"rpc":"webhook")+" "+label);
  const rows = () => read("SELECT jsonb_agg(to_jsonb(a) ORDER BY request_id) FROM public.assistant_arrivals a WHERE ride='"+ride+"'");
  const tap = (action,n) => restart("--eta-tap",JSON.stringify(action),String(n));
  const at = hours => new Date(Date.now()+hours*3600000).toISOString().slice(0,16)+"Z";
  const early = at(2), late = at(26);
  if (!restart("--eta-peer",ride,"2530",early) || rows()!=="") throw Error("wrong chat");
  pass(253,"other chat withheld");
  const first = restart("--eta-early",ride,"2540",early);
  const draft = JSON.parse(rows());
  if (draft.length!==1 || draft[0].confirmed_at!==null || draft[0].id!==first.callback_query.data.split(":")[1] ||
    Date.parse(draft[0].eta)!==Date.parse(early) || draft[0].slot!==slot) throw Error("wrong draft");
  pass(254,"one unconfirmed arrival draft");
  const baseline = await manifest();
  if ((await arrivals()).length || order(baseline)?.arrival!==null || order(baseline).pending!==false) throw Error("visible draft");
  pass(255,"draft absent from pickup list and manifest");
  const denied = await rpc("ride_manifest",{p_club:"92000000-0000-4000-8000-000000000002",p_slot:slot});
  if (denied.status!==403 || (await denied.json()).code!=="42501") throw Error("foreign manifest");
  pass(256,"other club denied");
  const saved = (action,n) => {
    const reply = tap(action,n);
    if (reply.alert || !reply.text.includes("Đã lưu giờ đến") || !reply.text.endsWith("/arrival "+ride+" clear"))
      throw Error("missing arrival receipt");
    return reply.text;
  };
  if (saved(first,2570)!==saved(first,2571)) throw Error("duplicate arrival");
  const current = await arrivals();
  if (current.length!==1 || Date.parse(current[0].eta)!==Date.parse(early) || current[0].needs_review!==false ||
    current[0].flight!=="VN456" || current[0].slot!==slot) throw Error("first ETA");
  pass(257,"replayed consent one current arrival");
  const second = restart("--eta-late",ride,"2580",late);
  const before = rows();
  const changed = structuredClone(second);
  changed.callback_query.message.text = changed.callback_query.message.text.replace("VN456","VN457");
  for (const [i,action] of [changed,first].entries()) {
    const reply = tap(action,2582+i);
    if (!reply.alert || reply.text || before!==rows()) throw Error("obsolete ETA accepted");
  }
  pass(258,"edited and superseded consent refused");
  assert.deepEqual(await arrivals(),current);
  assert.deepEqual(order(await manifest()).arrival,current[0]);
  pass(259,"previous ETA retained until new consent");
  if (!saved(second,2600).includes(late) || !JSON.parse(rows()).some(a=>a.id===second.callback_query.data.split(":")[1] &&
    a.confirmed_at && Date.parse(a.eta)===Date.parse(late))) throw Error("second ETA");
  pass(260,"revised ETA confirmed for same ride");
  const updated = await arrivals();
  if (updated.length!==1 || Date.parse(updated[0].eta)!==Date.parse(late) || updated[0].needs_review!==true ||
    updated[0].flight!=="VN456" || updated[0].source!=="player") throw Error("revised pickup");
  pass(261,"only latest arrival flagged for review");
  const active = await manifest();
  assert.deepEqual(order(active).arrival,updated[0]);
  if (active.pickup!==baseline.pickup) throw Error("pickup changed");
  pass(262,"manifest agrees without moving pickup");
  const cancel = restart("--eta-cancel",ride,"2630");
  if (order(await manifest()).pending!==false) throw Error("premature cancellation");
  const pending = tap(cancel,2632);
  const held = await manifest();
  if (pending.alert || !pending.text.startsWith("Chờ CLB duyệt hủy") ||
    !order(held)?.pending || held.reserved!==active.reserved) throw Error("pending order");
  pass(263,"pending cancellation retains ride");
  const approve = await rpc("service_cancel_decide",{p_club:club,p_order:ride,p_approve:true,p_clearance_ref:"TEST-ETA"});
  if (!approve.ok || await approve.json()!=="CANCELLED") throw Error("decision "+approve.status);
  const after = await manifest();
  assert.deepEqual(after.orders,active.orders.filter(o=>o.ride!==ride));
  if (after.reserved!==active.reserved-1 || (await arrivals()).length || rows()!=="" ||
    !restart("--eta-cancelled",ride,"2640")) throw Error("cancelled ride");
  pass(264,"approved cancellation releases one ride and removes arrival");
}
