import assert from "node:assert/strict";

export const managementFile = "continue-1230/management-eafa2e89a.json";

// The original case markers are checked independently in acceptance-evidence.mjs.
// Preserve them and add the later run only if every labeled assertion matches.
export function traceRetestedCases(files) {
  const refs=new Map();
  function compare(previous,current,revision,checks,output=refs) {
    const path="continue-1230/"+current;
    const lines=name=>{
      assert(files.has(name),name);
      return files.get(name).split(/\r?\n/);
    };
    const old=lines("continue-1230/"+previous), latest=lines(path);
    const labeled=line=>/^PASS T\d{3} /.test(line);
    assert.deepEqual(latest.filter(labeled).sort(),old.filter(labeled).sort(),path);
    const shared=checks.map(check=>{
      const marker="PASS "+check;
      const i=latest.indexOf(marker);
      assert(i>=0 && latest.lastIndexOf(marker)===i,marker);
      return "L"+(i+1);
    });
    for (const [i,line] of latest.entries()) {
      if (!labeled(line)) continue;
      const id=line.split(" ")[1];
      const ref=output.get(id)??{path,revision,direct:[],shared};
      assert.equal(ref.path,path,id);
      ref.direct.push("L"+(i+1));
      output.set(id,ref);
    }
  }
  compare("tap03-service-20270102003610.log","observe07-service-20270102030000.log",
    "8ae88195a9254acbc7c7e73d83dbc60972e86810",[
      ...[390,820,1440].flatMap(width=>["guests","club-open","club-review","reopen-7"]
        .map(group=>"morning link after sign-in "+group+" "+width)),
      "unchanged service report and delivery after twelve signed-in PostgREST reads including the 168-hour cohort",
      "Owner V1, 69 known open requests, 16 outstanding tickets, 9 revision links and delivery replay",
    ]);
  const cohorts=new Map();
  compare("observe07-service-20270102030000.log","cohort07f-service-20270102043519.log",
    "df77bf09677de5b525f5732233c6d90939ddb52c",[
      "24 invitations, 12 confirmed, 6 unresolved, 12 rated, one late star among 13 daily ratings, CSAT 3.31",
      ...[390,820,1440].flatMap(width=>["guests","club-open","club-review","reopen-7","invitations","ratings"]
        .map(group=>"morning link after sign-in "+group+" "+width)),
      "unchanged service report and delivery after eighteen signed-in PostgREST reads including invitation and rating cohorts",
      "Owner V1, 69 known open requests, 16 outstanding tickets, 10 revision links and delivery replay",
    ],cohorts);
  assert.equal(cohorts.size,72);
  for(const [id,cohort] of cohorts) refs.get(id).cohort=cohort;
  const refresh=new Map(), confirmations=new Map();
  for(const [mode,previous,current] of [
    ["register","kpi04-register-20270102020745.log","again04read-register-20270102031500.log"],
    ["reentry","kpi04-reentry-20270102020901.log","again04read-reentry-20270102031603.log"],
  ]) {
    compare(previous,current,"22995b3bbb0d1395b69069fbf6c3fb54b233c2ec",[
      mode+" repeated outage, one quote read, no Cashier change or lookup credit",
      mode+" two lost Cashier responses recovered with two reads and no extra confirmation",
      ...["pending","paid","cancelled","revoked","relinked"].flatMap(state=>[
        mode+" read-only recovery after both replies lost, "+state+" after restart, unchanged Cashier and rake",
        mode+" deleted quote after restart, "+state+" with unchanged entries, rake and Cashier",
      ]),
      mode+" recovery replay kept first message and lookup receipt",
      mode+" Owner snapshot, 3 accepted button lookups from quote plus 3 from recovery, 1 original account after replay and relink",
    ]);
    const restored=mode==="register"?"qseat04g-register-20270102045150.log":"qseat04g-reentry-20270102045236.log";
    compare(current,restored,
      "0e6b61d1c3f6600a7244edbea32d57721ee05310",[
        ...["paid","cancelled","revoked","relinked"].map(stage=>
          mode+" original pending receipt, "+stage+" status tap, unchanged Cashier and rake"),
        mode+" Owner snapshot, 3 accepted button lookups from quote plus 3 from recovery and 2 from refreshed status, 1 original account after replay and relink",
      ],refresh);
    compare(restored,mode==="register"?"edt04h-register-20270102045717.log":"edt04h-reentry-20270102045800.log",
      "5caeccbb90bded976acf062ea71e61228424e257",[
        ...["original","edited","replacement"].flatMap(source=>
          ["paid","cancelled","revoked","relinked"].map(stage=>
            mode+" "+source+" pending receipt, "+stage+" status tap, unchanged Cashier and rake")),
        mode+" Owner snapshot, 3 accepted button lookups from quote plus 3 from recovery and 2 each from refreshed, edited and replacement receipts, 1 original account after replay and relink",
      ],confirmations);
  }
  assert.equal(confirmations.size,14);
  for(const [id,item] of confirmations) refs.get(id).confirmation=item;
  assert.equal(refresh.size,14);
  for(const [id,receipt] of refresh) refs.get(id).refresh=receipt;
  compare("mealpath-http-20270101125122.log","retry05-food-flow-20270102031058.log",
    "8ec237d9a53deaac534dc7ac3c953fb901602e3b",[
      "repeated meal outage, one read-only retry, unchanged order and no lookup credit",
      "Owner snapshot includes all three recovery lookups for one original account after unlink",
      "lost confirmation and status on replay, pending, seat change, delivery, unlink and three stable meal lookups",
      "one synthetic food order across customer staff and kitchen",
    ]);
  assert.equal(refs.size,116);
  return refs;
}

// Supplemental records only. A shared journey is not an independent rerun of each case.
export function traceJourneys(files, matrix, days) {
  // T391–T430 cover five business days with eight cases per day.
  assert.equal(days.length,5,"Incomplete Owner reporting windows");
  const refs = new Map();
  function suite(name, revision, layer) {
    const path = "continue-1230/" + name;
    assert(files.has(path),"Missing journey evidence: " + path);
    const lines = files.get(path).split(/\r?\n/);
    return (ids, ...checks) => {
      const positions = checks.map(check => {
        const hits = lines.flatMap((line,i) =>
          (typeof check==="string" ? line==="PASS "+check : check.test(line)) ? ["L"+(i+1)] : []);
        assert.equal(hits.length,1,String(check));
        return hits[0];
      });
      for(const id of ids) {
        assert.equal(matrix[Number(id.slice(1))-1]["Mã"],id);
        const row = refs.get(id) ?? [];
        assert(!row.some(r=>r.path===path),id);
        row.push({path,revision,layer,line:positions.join(", ")});
        refs.set(id,row);
      }
    };
  }
  const unit = suite("joined01-regress.log","948b8eeef","Deno");
  const web = suite("joined01-pg-20270101170155.log","948b8eeef","PostgREST TEST · Telegram mô phỏng");
  unit([],/^ok \| 158 passed \| 0 failed /);
  web([],"72 conversation outcomes, 54 context receipts, 6 locales, two clubs");
  for(let i=0;i<6;i++) {
    const locale=["vi","en","zh-CN","ko","ja","th"][i];
    for(let n=1;n<=12;n++) {
      const id="T"+String(30*i+n).padStart(3,"0");
      assert.equal(matrix[30*i+n-1]["Điều kiện TEST"].split(" ")[0],locale,id);
      const ok = prefix => new RegExp("^"+prefix+" "+locale+" .*\\.\\.\\. ok \\([^)]+\\)$");
      unit([id],ok(id),...(n===5?[ok("joined public questions")]:[]));
      web([id],id+" "+locale+" webhook and replay",
        ...(n===5?["6 additional joined questions, reversed sources and replay"]:[]));
    }
  }
  const transport = " · PostgreSQL 17, PostgREST TEST, Telegram mô phỏng";
  const trip=suite("recover05-pg-20270101170731.log","58548572d","Hành trình 1"+transport);
  trip(["T237","T238","T240"],
    "recent partial bundle and standalone replacement after restart, three stable lookup receipts",
    "webhook partial trip, ride-only replacement, both receipts recovered after restart");
  const doubleLoss=suite("bunread05-trip-20270102032046.log","8b17ad87a","Mất phản hồi khi xác nhận và khi đọc lại"+transport);
  doubleLoss(["T237","T238","T240"],
    "partial bundle double loss, exact order IDs after restart, one read-only lookup receipt",
    "replacement ride double loss, read-only button after restart and one original lookup receipt",
    "recent partial bundle and standalone replacement after restart, three stable lookup receipts",
    "webhook partial trip, ride-only replacement, both receipts recovered after restart");
  const manualLoss=suite("rideagain05-trip-20270102032543.log","d3c5b5bb5","Xe thay thế · mất cả phản hồi tra cứu thủ công"+transport);
  manualLoss(["T237","T238","T240"],
    "replacement ride lost manual lookup, private retry after restart without duplicate order or lookup",
    "replacement ride double loss, read-only button after restart and one original lookup receipt",
    "recent partial bundle and standalone replacement after restart, three stable lookup receipts",
    "webhook partial trip, ride-only replacement, both receipts recovered after restart");
  const compact=suite("compact05-pg-20270101202942.log","e1b5c8a63",
    "Biên nhận dài · chỉ xe, không có phòng"+transport);
  compact(["T237","T238"],
    "compact Telegram receipt 16 rides, 15 confirmed, 1 sold out, 1200000 VND, both retries after restart unchanged");
  const pages=suite("pages05-pg-20270101210943.log","a2e353007",
    "Tra lại xe qua nhiều trang và dừng khi gỡ liên kết"+transport);
  pages(["T237","T238"],
    "two protected pages for 16 orders, unlink after page one stops order nine, inventory unchanged",
    "compact Telegram receipt 16 rides, 15 confirmed, 1 sold out, 1200000 VND, both retries after restart unchanged");
  const priorFood=suite("meal05-food-flow-20270102022005.log","52d94425d","F&B · lần thử trước"+transport);
  priorFood(["T277"],"T277 meal webhook two lost responses and replay retain one pending order",
    "Owner snapshot includes all three recovery lookups for one original account after unlink",
    "lost confirmation and status on replay, pending, seat change, delivery, unlink and three stable meal lookups");
  const meal=suite("service04-pg-20270101171034.log","77c7e4fa8","Hành trình 2"+transport);
  meal(["T182"],"receipt partial vi en zh-CN ja ko th");
  meal(["T184"],"receipt waiting vi en zh-CN ja ko th");
  meal(["T185","T276","T277","T278","T288","T289"],
    "duplicate lost responses recovered, paid replay before and after move, no changed order, quote or lines",
    "same ticket partial to paid waiting, seat, duplicate food confirmation, move, kitchen review and unlink");
  meal(["T292"],"pre-unlink ticket and food buttons and typed replies refused after unlink");
  meal(["T392"],"service Owner snapshots before and after replay and unlink, one account, 30 ticket and 4 food receipts");
  const refresh=suite("again04-pg-20270101181945.log","5d6a49294","Tra lại vé sau đổi ghế"+transport);
  refresh(["T182"],"receipt partial vi en zh-CN ja ko th");
  refresh(["T184"],"receipt waiting vi en zh-CN ja ko th");
  refresh(["T185"],"seat 4 protected message after restart, seat 6 and split payment, reply, replay and unlink");
  refresh(["T292"],"pre-unlink ticket and food buttons and typed replies refused after unlink");
  refresh(["T392"],"service Owner snapshots before and after replay and unlink, one account, 33 ticket and 4 food receipts");
  const mealRefresh=suite("again05-pg-20270101182723.log","1f66807d3","Tra lại đơn món sau đổi ghế"+transport);
  mealRefresh(["T278","T288","T292"],
    "old meal after restart, paid order with location review, delivery and payment replies, replay and unlink");
  mealRefresh(["T289"],"same ticket partial to paid waiting, seat, duplicate food confirmation, move, kitchen review and unlink");
  mealRefresh(["T392"],"service Owner snapshots before and after replay and unlink, one account, 33 ticket and 7 food receipts");
  const seat=suite("location05-final-pg-20270101202300.log","5584466d9",
    "Vị trí giao món · Chromium với ServiceLocation"+transport);
  seat(["T279","T287"],"T279 meal rpc staff sees location without total",
    "T287 late paid seat 4 response discarded after move to seat 6 and retry, 390 820 1440",
    "T287 meal rpc staff must verify new destination",
    "one synthetic food order across customer staff and kitchen");
  const matched=suite("matched04-pg-20270101195651.log","87ddf9691",
    "T184 · Tra tiền khi chờ ghế, phát lại và đối chiếu một tài khoản"+transport);
  matched(["T184"],"payment waiting 1,000,000 VND direct and reply vi en zh-CN ja ko th, 12 stable receipts");
  matched(["T289"],"same ticket partial to paid waiting, seat, duplicate food confirmation, move, kitchen review and unlink");
  matched(["T292"],"pre-unlink ticket and food buttons and typed replies refused after unlink");
  matched(["T392"],"service Owner snapshots before and after replay and unlink, one account, 45 ticket and 7 food receipts");
  const combined=suite("four05-pg-20270101211544.log","3475d474b",
    "Cùng vé 1.100.000 VND · F&B sau giờ chốt, bếp và Telegram mô phỏng · PostgreSQL 17, PostgREST TEST");
  combined(["T181"],"bundle matches ticket trip-unpaid");
  combined(["T184"],"bundle matches ticket trip-partial","receipt waiting vi en zh-CN ja ko th",
    "bundle matches ticket waiting","webhook registration selection, Cashier installments and retries, protected ticket and move");
  combined(["T185"],"bundle matches ticket service","bundle matches ticket service-moved");
  combined(["T236","T237"],"webhook registration selection, two nights, ride, double confirm and restarted lookup",
    "recent bundle command and replay after restart, two accepted lookup receipts");
  combined(["T276","T277","T278","T282","T288","T289"],
    "same trip registration and binding, one paid meal after two lost replies, seat 4 to 6, kitchen current to review",
    "three original bot orders in both Owner deliveries, one later meal in expanded TEST window, four order IDs and two Cashier receipts",
    "protected trip revisions, lost response, correction and no replay after both restarts");
  const choice=suite("choice06-pg-20270101212344.log","b92b928d9",
    "Đồng ý nhận tin · PostgreSQL 17, PostgREST 14, Telegram mô phỏng");
  choice(["T433","T434","T435"],
    "withdrawal after claim, stale opt-in rejected, consent revision 3 cannot revive revision 1 after restart",
    "suppressed peer excluded, one accepted account and one direct response in Owner day",
    "opt-out, accepted, provider timeout, refusal, lost authorization response and no resend after restart");
  const unlink=suite("unlink06-pg-20270101212820.log","23e48eda3",
    "Thu hồi liên kết · PostgreSQL 17, PostgREST 14, Telegram mô phỏng");
  unlink(["T436"],
    "unlink after claim blocks opted-in recipient before authorization, no delivery after restart",
    "suppressed peer excluded, one accepted account and one direct response in Owner day");
  const management=suite("reach06-pg-20270101171350.log","eafa2e89a",
    "Hành trình 3 · PostgreSQL 17, RPC phát lại, Telegram mô phỏng");
  management(["T392","T398"],
    "shared registration balance, food fulfillment and verified sale on correction",
    "shared owner revision for approved shift, publication, partial booking, staff actions, work and linked charge",
    "06/07 daily gate, late cost settlement, group excluded, accepted receipts, unique account, immutable revision and replay",
    "campaign claim replay through protected owner message and receipt");
  assert(files.has(managementFile),"Missing journey evidence: " + managementFile);
  assert.deepEqual(JSON.parse(files.get(managementFile)),{
    day:"2026-12-31",revision:1,delivery:"intercepted",rpc:"replayed",
    checks:["version","closed","effort","registration","payment","botPayment","booking","review","food",
      "group","direct","private","reaction","followup","cost","link"],
    steps:["claim","authorize","sendMessage","finish"],
  });
  const invitations=suite("invite07c-browser2.log","a75a2592e",
    "Owner · liên kết lời mời, Chromium 662259c00, dữ liệu PG17 đã lưu, Auth và RPC mô phỏng");
  const votes=suite("vote07-windows.log","1804efd99",
    "Owner · dữ liệu phản hồi PG17 đã lưu, RPC và Telegram mô phỏng");
  for (const [i,[zone,,,hours]] of days.entries()) {
    const n=395+8*i;
    const tag=zone+" "+hours+" ";
    votes(["T"+n,"T"+(n+1)],"T"+n+" T"+(n+1)+" "+tag+"2/3 ratings, CSAT 3.5");
    votes(["T"+(n+2)],"T"+(n+2)+" "+tag+"0/1 ratings, one outside, CSAT 1");
    votes(["T"+(n+3)],"T"+(n+3)+" "+tag+"unchanged text and links");
    for(const [step,phase] of ["original","following","reread"].entries()){
      const id="T"+(n+[0,2,3][step]);
      invitations([id],"invitations "+id+" "+tag+phase+" "+[390,820,1440][(i+step)%3]);
    }
  }
  const fallback=suite("guard-reminder-20261230182213.log","1601a39c4","Digest V2 tắt · V1 · TEST");
  fallback(["T398"],"previous-day booking, distinct daily orders, disabled V2 after snapshot and before send, V1 fallback, single claim");
  return refs;
}
