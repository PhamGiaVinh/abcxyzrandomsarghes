import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export async function wageRead(sql, dir, rpc) {
  sql("\\i tests/assistant/wage-day.pg17.sql");
  const club="92000000-0000-4000-8000-000000000001";
  const {day,tour,registration}=JSON.parse(sql(`SELECT json_build_object('day',d.business_day,
    'tour',r.tournament_id,'registration',r.id) FROM public.assistant_owner_support_days d
    JOIN public.tournament_registrations r ON r.club_id=d.club_id AND r.reference_code='TESTMARGIN'
    WHERE d.club_id='${club}' AND d.revision=1 AND d.report#>'{registrations,botTours}' ? r.id::text`));
  const scope={p_club:club,p_day:day}, version={...scope,p_revision:1}, detail={...version,p_tour:tour};
  const snapshots=[];
  for(const unpaid of [0,1]){
    if(unpaid)sql(`BEGIN; SET LOCAL ROLE authenticated;
      SET LOCAL request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
      SELECT public.record_club_expense('${club}','salary_topup',60000,
        (public.assistant_owner_support('${club}','${day}')->>'start')::timestamptz+interval '5 hours',
        p_payment_status=>'unpaid',p_tournament_id=>'${tour}');
      COMMIT;`);
    const reads=[];
    async function read(name,args){
      const data=await rpc(name,args);
      reads.push({name,args,data});
      return data;
    }
    const report=await read("assistant_owner_support",scope);
    assert.equal(report.registrations.botTours[registration],tour);
    const journal=await read("assistant_tour_expense_groups",detail);
    const pay=await read("assistant_day_base_pay",version);
    const review=await read("assistant_wage_review",detail);
    assert.equal(journal.rows.length,unpaid);
    assert.equal(journal.paid,unpaid?0:null);
    assert.equal(journal.unpaid,unpaid?60000:null);
    assert.equal(pay.rows.length,1);
    assert.equal(pay.rows[0].unassigned,60001);
    assert.equal(pay.rows[0].items[0].tour,tour);
    assert.equal(pay.rows[0].items[0].amount,60000);
    assert.deepEqual(review.decisions,[]);
    assert.deepEqual(review.costs,{base:"60000",partTime:null,inside:null,outside:null,
      unpaid,pending:0,holds:[],subtotal:unpaid?"60000":null});
    assert.equal(sql("SELECT count(*) FROM public.assistant_wage_reviews").trim(),"0");
    snapshots.push(reads);
  }
  const cross=await rpc("assistant_tour_base_days",detail);
  assert.equal(cross.amount,"90000");
  const dealer=await rpc("assistant_tour_dealer_days",detail);
  assert.equal(dealer.subtotal,"90000");
  assert.equal(dealer.base.amount,cross.amount);
  assert.deepEqual(dealer.receipts,[]);
  assert.equal(dealer.conflict,false);
  console.log("PASS Owner PostgREST two-day dealer subtotal without PT matches base");
  assert.equal(cross.assignments,1);
  assert.equal(cross.verified,1);
  assert.equal(cross.pendingDays,0);
  assert.equal(cross.days.length,2);
  assert.equal(cross.days[0].endExclusive,cross.days[1].start);
  const item=snapshots[0][2].data.rows[0].items[0];
  assert.deepEqual(cross.days.map(d=>d.items.map(i=>[i.assignment,i.session,i.us,i.amount])),[
    [[item.assignment,item.session,1800000000,30000]],[[item.assignment,item.session,3600000000,60000]],
  ]);
  writeFileSync(join(dir,"tour-base-days.json.gz"),gzipSync(JSON.stringify(cross)),{flag:"wx"});
  console.log("PASS two day base 30000 + 60000, same assignment, 90001 idle excluded, missing day withheld, revision and Owner checks");
  writeFileSync(join(dir,"wage-reads.json.gz"),gzipSync(JSON.stringify(snapshots)),{flag:"wx"});
  console.log("PASS eight Owner PostgREST reads, empty journal withheld, 60000 assigned, 60001 idle and 60000 unpaid excluded, no votes");
}
