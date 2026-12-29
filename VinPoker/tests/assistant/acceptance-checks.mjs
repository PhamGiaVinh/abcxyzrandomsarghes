import assert from "node:assert/strict";

// Recompute expectations from the synthetic fixture, never from the observed
// scenario labels, rates or totals. No inference about a live club or UAT.
function uniqueIds() {
  const seen = new Set();
  function unique(value, key) {
    assert.match(value, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i, key);
    const normalized = value.toLowerCase();
    assert(!seen.has(normalized), key + " reused identifier");
    seen.add(normalized);
  }
  return unique;
}

export function checkRecovery(rows) {
  const unique = uniqueIds();
  const bundles = [[0,1],[1,0],[2,0],[1,1],[2,1]];
  const modes = ["disconnect","lost-response","double-click","opposite"];
  for (let i=0; i<40; i++) {
    const key = "T"+(351+i);
    const row = rows[key];
    assert(row, key);
    const [nights,rides] = bundles[Math.floor(i/8)];
    const confirmed = i%8<4;
    assert.deepEqual([row.nights,row.rides,row.op,row.mode],
      [nights,rides,confirmed ? "confirm" : "cancel",modes[i%4]],key);
    assert.equal(row.status,confirmed ? "CONFIRMED" : "CANCELLED",key);
    assert.equal(row.confirmedTotal,confirmed ? nights*500+rides*80 : null,key);
    assert.deepEqual(row.stock,Array(nights+rides).fill(confirmed ? 1 : 0),key);
    unique(row.id,key);
    assert(Array.isArray(row.orders),key);
    // One room order spans all nights, but each night reserves a slot.
    assert.equal(row.orders.length,confirmed ? Number(nights>0)+rides : 0,key);
    for (const order of row.orders) unique(order,key);
  }
  assert.equal(Object.keys(rows).length,40);
}

export function checkTransactions(rows) {
  const checked = new Set();
  function expect(n, value) {
    const key = "T"+n;
    assert(!checked.has(key), key);
    assert(rows[key]?.probe?.trim(), key);
    assert.deepEqual(rows[key].observed,value,key);
    checked.add(key);
  }
  const due = 1000000, received = 400000;
  expect(181,{payment:"unverified",remaining:null,collection:"unverified"});
  expect(182,{payment:"partial",received:String(received),remaining:String(due-received)});
  expect(183,{payment:"refunded",remaining:null});
  expect(184,{payment:"paid_waiting_seat",remaining:"0",registration:"pending",seat:"waiting"});
  expect(185,{payment:"confirmed",tableNumber:7,seatNumber:4});
  for (let n=186;n<=195;n++) expect(n,{payment:"confirmed",web:"review",telegram:"review"});

  // Disallowed reads, stale quotes, identity changes and invalid references.
  for (const n of [196,197,199,201,202,205,206,208,209,210,223,225,226,227,228,229,230]) expect(n,false);
  expect(198,{total:"1100000"});
  expect(200,0);
  expect(203,{total:"1150000"});
  expect(204,{pending:1,rakeUsed:1});
  expect(207,{total:"1100000",accepted:false});
  expect(211,true);
  expect(212,true);
  expect(213,{status:"CONFIRMED"});
  expect(214,{total:"1100000",waiver:false,sourceEntry:2});
  expect(215,{rakeUsed:1,reserved:1,reentries:1});
  expect(216,"cancelled");
  expect(217,{bot:false,peer:false,prior:false,payment:"paid_waiting_seat"});
  expect(218,"review");
  expect(219,{ok:true,seat_number:4,table_number:7});
  expect(220,"actor_not_allowed");
  expect(221,"actor_not_allowed");
  expect(222,"ticket_not_current");
  expect(224,{seat:"review",coordinates:false});

  const price = 20000, total = 2*price;
  for (const n of [271,274,275,284,286,292]) expect(n,false);
  expect(272,{seat:4,price,table:7});
  expect(273,{total,accepted:false});
  expect(276,{total,method:"cash",matched:true});
  expect(277,1);
  expect(278,{total,status:"pending",seatNumber:4,destination:"current",tableNumber:7});
  expect(279,{seat:4,table:7,location:"current",totalVisible:false});
  expect(280,"42501");
  expect(281,{});
  expect(282,"current");
  expect(283,"42501");
  expect(285,{orders:1,accepted:false});
  for (const n of [287,288]) expect(n,{location:"review",coordinates:false});
  expect(289,"review");
  expect(290,{});
  expect(291,{status:"shipped",location:false});
  for (let n=293;n<=300;n++) expect(n,{staff:"review",player:"review"});
  assert.equal(checked.size,80);
  assert.equal(Object.keys(rows).length,checked.size);
}

export function checkTenant(rows) {
  const tables = ["replies","support_cases","agents","case_events","case_inbound",
    "case_content","staff_outbox","staff_content","owner_support_days","feedback_events"];
  const roles = ["","anon","authenticated","service_role"];
  const denied = ["owner B reads A report","owner B reads A inbox","owner B revokes A agent",
    "owner B takes A ticket","owner B reads A thread","owner B takes A ticket under B",
    "agent grants self access","agent reads owner report","owner A reads B inbox","owner A reads B report"];
  assert.equal(rows.length,50);
  rows.forEach((row,i)=>{
    const n = 301+i;
    const role = roles[i%4];
    const probe = i>=40 ? denied[i-40] :
      "assistant_"+tables[Math.floor(i/4)]+(role ? " / "+role : "");
    const observed = i>=40 ? "42501" : role ? "no direct table or column grants" : "RLS enabled";
    assert.deepEqual(row,{n,probe,observed},"T"+n);
  });
}

function checkObserved(rows, expected) {
  for (const [key,value] of Object.entries(expected)) {
    assert(rows[key]?.probe?.trim(),key);
    assert.deepEqual(rows[key].observed,value,key);
  }
  assert.equal(Object.keys(rows).length,Object.keys(expected).length);
}
export function checkCrm(rows) {
  checkObserved(rows,{
    T431:{enabled:false,revision:0},T432:true,T433:false,T434:"40001",
    T435:{old:false,current:true},T436:false,T437:false,T438:false,T439:false,T440:false,
    T441:{same:true,linked:true},T442:false,T443:{links:1,original:true},T444:false,
    T445:{sameDay:true,priorEmpty:true},
    T451:false,T452:false,T453:false,T454:{erased:false,visible:[]},T455:false,T456:false,
    T457:true,T458:{erased:true,remaining:[]},T459:{other:true,oldReply:false,oldInbound:false},
    T460:{audits:1,inbound:true,accepted:true},
  });
}
export function checkSla(rows) {
  checkObserved(rows,{
    T446:"2026-12-04T23:30:00",T447:"2026-12-07T23:30:00",T448:"2026-12-07T23:29:59",
    T449:false,T450:{same:true,state:"assigned",department:"cashier"},
  });
}

export function checkJourney(rows) {
  const unique = uniqueIds();
  const {T233:quote,T236:ride,T238:partial,T254:arrival,T260:changed,T267:cancel,T270:race} = rows;
  for (const [key,id] of [
    ["T233",quote?.id],["T236",ride?.order],["T238",partial?.items?.ride?.id],
    ["T238",partial?.items?.room?.id],["T254",arrival],["T260",changed],
    ["T267",cancel?.room],["T267",cancel?.ride],["T270",race?.results?.[0]?.id],
    ["T270",race?.results?.[1]?.id],
  ]) unique(id,key);
  const expected = {
    T231:"foreign slot refused",T232:{eligibleSlots:3},T233:{id:quote.id,total:1080,orders:2},
    T234:"AWAITING_CONFIRMATION",T235:"foreign confirmation refused",T236:{order:ride.order,total:80},
    T237:quote.id,T238:{items:{ride:{id:partial.items.ride.id,state:"NEEDS_REVIEW"},
      room:{id:partial.items.room.id,state:"CONFIRMED"}},total:1000},
    T239:[],T240:[1,1,1],T241:"NEEDS_REVIEW",T242:"EXPIRED",T243:"EXPIRED",
    T244:"duplicate night rejected",T245:"missing night rejected",T246:"empty rejected",
    T247:"future rejected",T248:"before link rejected",T249:"departed ride rejected",
    T250:"mismatched night time rejected",T251:"missing middle night rejected",
    T252:"renamed room bypassed continuity rejected",T253:"wrong peer, club and invalid flight refused",
    T254:arrival,T255:{ride:ride.order,arrivalHidden:true},T256:"42501",T257:arrival,
    T258:"old confirmation rejected",T259:"prior ETA still current",T260:changed,T261:true,
    T262:{ride:ride.order,matchesLatest:true},T263:true,T264:[],
    T265:[{withdrawFirst:true,first:true,second:false},{withdrawFirst:false,first:true,second:true}],
    T266:{status:"DECLINED",total:1081},
    T267:{room:cancel.room,ride:cancel.ride,active:80,stock:[3,2,2],decision:"CANCELLED"},
    T268:[{unlinkFirst:true,first:true,second:false},{unlinkFirst:false,first:true,second:true}],
    T269:{cancelFirst:"CANCELLED",confirmFirst:"CONFIRMED",grouped:"BUNDLED"},
  };
  for (const [key,value] of Object.entries(expected)) assert.deepEqual(rows[key],value,key);
  assert.equal(Object.keys(rows).length,40);
  assert.deepEqual(race.stock,[2,2,2],"T270");
  // Either contender can win. Only one may take the final slots.
  assert.deepEqual(race.results.map(({status,total})=>[status,total]).sort(),
    [["CONFIRMED",1081],["NEEDS_REVIEW",0]],"T270");
}
