import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { overlappingTransactions } from "./journey-race.mjs";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

export async function staffFood({ root, sql, dir, asUser, foodLedger }) {
  const origin = "http://127.0.0.1:56484";
  const [club, proprietor, staff, guest, binding, ticket, reply, menu, table] = sql(`
    SELECT c.id,c.owner_id,r.actor,l.actor,l.id,t.id,r.request_id,m.id,g.game_table_id
    FROM public.clubs c JOIN public.assistant_links l ON l.club_id=c.id AND l.chat=81
    JOIN public.assistant_support_cases t ON t.club_id=c.id AND t.chat_id=l.chat
    JOIN public.assistant_staff_outbox r ON r.case_id=t.id AND r.state='accepted'
    JOIN public.fnb_menu_items m ON m.club_id=c.id AND m.name='TEST tea'
    JOIN public.tournament_seats s ON s.player_id=l.actor AND s.is_active
    JOIN public.tournament_tables g ON g.id=s.tournament_table_id;`).split("|");
  for (const id of [club, proprietor, staff, guest, binding, ticket, reply, menu, table]) assert.match(id, /^[0-9a-f-]{36}$/);
  const call = async (user, name, body) => fetch(origin + "/rpc/" + name, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + asUser(user) },
    body: JSON.stringify(body),
  });
  async function rpc(user, name, body) {
    const response = await call(user, name, body);
    const row = await response.json();
    assert.ok(response.ok, name + " HTTP " + response.status + " " + row?.code + " " + row?.message);
    assert.ok(!row?.error, name + " " + row?.error);
    return row;
  }
  assert.equal(new Set([proprietor, staff, guest]).size,3);
  const require = createRequire(import.meta.url);
  const config = require("tailwindcss/loadConfig")(join(root,"tailwind.config.ts"));
  config.content = ["src/components/CustomerSupport.tsx","src/components/fnb/OrderEntryPanel.tsx",
    "src/ops/digest/OwnerSupportDayFoodSales.tsx","src/ops/digest/OwnerSupportDayPeriod.tsx","src/components/ui/{button,card,input,select,label}.tsx"];
  const css = await require("postcss")([require("tailwindcss")(config)])
    .process(readFileSync("src/index.css","utf8"),{from:"src/index.css"});
  const bundle = await build({
    stdin:{resolveDir:root,loader:"tsx",contents:`
      import {createRoot} from "react-dom/client";
      import {TicketConsent} from "./src/components/CustomerSupport";
      import Period from "./src/ops/digest/OwnerSupportDayPeriod";
      import FoodSales from "./src/ops/digest/OwnerSupportDayFoodSales";
      import {fnbCreateWrite} from "./src/lib/fnbCreateIntent";
      import {supabase} from "@/integrations/supabase/client";
      const root = createRoot(document.getElementById("root"));
      import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
      import {OrderEntryPanel} from "./src/components/fnb/OrderEntryPanel";
      window.showCounter = () => root.render(<QueryClientProvider client={new QueryClient()}>
        <OrderEntryPanel clubId="${club}" submitting={false} resetKey={0} onSubmit={o=>{
          window.writeIntent = fnbCreateWrite({actorId:"${staff}",clubId:"${club}",backend:location.origin,
            requestId:o.client_request_id,operation:"order",payload:{source:"counter",
            table:o.table_label,customer:o.customer_name,note:o.note,table_ref:o.table_ref,player_ref:o.player_ref,
            lines:o.items.map(({menu_item_id,qty})=>({menu_item_id,qty}))}});
        }}/>
      </QueryClientProvider>);
      window.showTicket = () => root.render(<TicketConsent club="${club}" binding="${binding}"/>);
      window.showPeriod = day => root.render(<Period club="${club}" day={day}/>);
      window.showReport = async args => {
        const {data,error} = await supabase.rpc("assistant_support_version",args);
        if (error) throw Error(error.code);
        root.render(<FoodSales value={data.foodSales} assisted={data.assistedFoodSales}/>);
      };
    `},
    bundle:true,write:false,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"',"import.meta.env":"{}"},
    plugins:[{name:"local-client",setup(b){
      b.onResolve({filter:/\/useAuth$/},()=>({path:"user",namespace:"test-user"}));
      b.onLoad({filter:/.*/,namespace:"test-user"},()=>({contents:`export const useAuth=()=>({user:{id:"${staff}"},loading:false});`}));
      b.onResolve({filter:/^@\/integrations\/supabase\/client$/},()=>({path:"client",namespace:"fixture"}));
      b.onLoad({filter:/.*/,namespace:"fixture"},()=>({resolveDir:root,contents:`
        import {createClient} from "@supabase/supabase-js";
        export const supabase=createClient(location.origin,"local-test",{
          auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      `}));
    }}],
  });
  const browser=await chromium.launch({headless:true});
  try {
    async function screen(user, width, allowed) {
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(8000);
      await page.route("**/*",async route=>{
        const req=route.request(), url=new URL(req.url());
        if(url.origin!==origin) return route.abort();
        if(req.isNavigationRequest()) return route.fulfill({contentType:"text/html",body:'<div id="root"></div>'});
        if(req.method()==="GET" && user===staff && /^\/rest\/v1\/fnb_(categories|menu_items|ingredients)$/.test(url.pathname)){
          const read=await fetch(origin+url.pathname.slice(8)+url.search,{
            redirect:"error",headers:{Authorization:"Bearer "+asUser(user)}});
          return route.fulfill({status:read.status,contentType:"application/json",body:await read.text()});
        }
        const name=url.pathname.split("/").at(-1);
        if(!allowed.includes(name)) return route.abort();
        const response=await call(user,name,req.postDataJSON());
        return route.fulfill({status:response.status,contentType:"application/json",body:await response.text()});
      });
      await page.goto(origin);
      await page.addStyleTag({content:css.css});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      return page;
    }
    if (foodLedger && process.env.VINPOKER_TEST_PERIOD_YEAR==="1") {
      const { checkPeriodYear }=await import("./period-year.mjs");
      await checkPeriodYear({club,proprietor,staff,guest,screen,call,rpc,dir});
      return;
    }
    const targets=await rpc(staff,"fnb_list_link_targets",{p_club_id:club});
    if (!targets.players.length) console.log("Active seat evidence",sql(`
      SELECT json_build_object('physical',g.status,'table',t.status,'tour',v.status,'session',z.session_type,
        'open',z.closed_at IS NULL,'seat',s.status,'entry',e.status,'entryNo',s.entry_number=e.entry_no,
        'seatMatches',s.id=e.seat_id,'seatTable',s.table_id=t.id,'physicalRef',t.table_id=g.id,
        'tableMatches',e.table_id=g.id,'seatSession',s.table_session_id=z.id,'slot',s.seat_number,
        'tourMatches',v.id=z.tournament_id,'openSessions',(SELECT count(*) FROM public.table_sessions x
          WHERE x.game_table_id=g.id AND x.closed_at IS NULL))
      FROM public.tournament_seats s JOIN public.tournament_entries e ON e.id=s.entry_id
      JOIN public.tournament_tables t ON t.id=s.tournament_table_id JOIN public.game_tables g ON g.id=t.game_table_id
      JOIN public.table_sessions z ON z.id=t.table_session_id JOIN public.tournaments v ON v.id=t.tournament_id
      WHERE s.is_active`));
    assert.ok(targets.players.some(p=>p.player_id===guest && p.table_id===table && p.seat_number===3),
      "expected live seat 3, unavailable players " + targets.unavailable_player_count);
    const counter=await screen(staff,1440,["fnb_list_link_targets"]);
    await counter.evaluate(()=>window.showCounter());
    await counter.getByRole("button",{name:/TEST tea/}).first().click({clickCount:2});
    await counter.getByText("— Không chọn —").click();
    await counter.getByRole("option",{name:/#3$/}).click();
    await counter.screenshot({path:join(dir,"cashier.png"),fullPage:true});
    await counter.getByRole("button",{name:/Tạo đơn & thu tiền/}).click();
    const {name,args}=await counter.evaluate(()=>window.writeIntent);
    assert.equal(args.p_player_ref,guest);
    assert.equal(args.p_table_ref,table);
    assert.deepEqual(args.p_lines,[{menu_item_id:menu,qty:2}]);
    const owner=await screen(proprietor,820,["assistant_support_version","assistant_owner_period"]);
    const created=await rpc(staff,name,args);
    const order=created.order_id;
    assert.equal(created.subtotal_vnd,30000);
    assert.equal((await rpc(staff,name,args)).order_id,order);
    assert.equal((await rpc(staff,"fnb_mark_paid",{p_order_id:order})).status,"ok");
    assert.equal((await rpc(staff,"fnb_mark_shipped",{p_order_id:order})).all_shipped,true);
    console.log("PASS separate cashier, browser menu, active seat picker, staff handoff receipt, counter intent, replay, payment and delivery");
    const scope={p_club:club,p_binding:binding,p_ticket:ticket};
    assert.equal((await call(staff,"assistant_my_staff_food",scope)).status,403);
    const [candidate]=await rpc(guest,"assistant_my_staff_food",scope);
    assert.deepEqual(Object.keys(candidate).sort(),["created","linked","order"]);
    assert.equal(candidate.order,order);
    assert.equal(candidate.linked,false);
    const player=await screen(guest,390,["assistant_my_sharing","assistant_my_staff_food"]);
    await player.evaluate(()=>window.showTicket());
    for(const label of ["Kiểm tra phiếu hỗ trợ","Đơn F&B được nhân viên hỗ trợ","Tra đơn của tôi",
      "Chọn đơn #"+order.slice(0,8),"Đúng, ghi nhận"]) await player.getByText(label,{exact:true}).click();
    await player.getByText(/Đã ghi nhận nguồn hỗ trợ cho đơn/).waitFor();
    await player.screenshot({path:join(dir,"player-credit.png"),fullPage:true});
    assert.equal((await rpc(guest,"assistant_my_staff_food",{...scope,p_order:order}))[0].linked,true);
    assert.equal(sql("SELECT count(*) FROM public.assistant_staff_food"),"1");
    console.log("PASS browser player confirmation, staff denied, one attribution after replay");
    // Simulated window only. Native order, payment and ledger timestamps stay unchanged.
    const capture = (revision, windowStart) => {
      const day=sql(`INSERT INTO public.assistant_owner_support_days(club_id,business_day,revision,report)
        SELECT '${club}',${windowStart ? "(lo AT TIME ZONE 'Asia/Ho_Chi_Minh')::date" : "current_date"},${revision},
          jsonb_build_object('start',lo,'endExclusive',lo+interval '${windowStart ? "24 hours" : "2 hours"}',
            'timezone','Asia/Ho_Chi_Minh','revision',${revision},
            'day',${windowStart ? "(lo AT TIME ZONE 'Asia/Ho_Chi_Minh')::date" : "current_date"})
        FROM (SELECT ${windowStart ?? "now()-interval '1 hour'"} AS lo) bounds
        RETURNING business_day`);
      return {p_club:club,p_day:day,p_revision:revision};
    };
    const report="assistant_support_version";
    if (foodLedger) {
      await checkBalances({sql,club,proprietor,staff,guest,table,menu,order,ticket,reply,owner,call,rpc,capture,report,dir});
      return;
    }
    const version=capture(1);
    assert.equal((await call(guest,report,version)).status,403);
    assert.equal((await call(staff,report,version)).status,403);
    const first=await rpc(proprietor,report,version);
    assert.equal(first.foodSales.sales,0);
    const group=first.assistedFoodSales;
    assert.equal(group.sales,30000);
    assert.equal(group.reversals,0);
    const event=action=>sql(`SELECT id FROM public.fnb_order_events WHERE order_id='${order}' AND action='${action}'`);
    assert.deepEqual(group.sources,[{order,ticket,reply,payment:event("paid"),sale:true,cancel:null,amount:30000}]);
    await owner.evaluate(v=>window.showReport(v),version);
    await owner.getByText("Đã thu · 30.000 ₫").waitFor();
    await owner.getByText("Đơn đã đối soát · 1").click();
    await owner.getByText("Phiếu hỗ trợ · "+ticket).waitFor();
    await owner.screenshot({path:join(dir,"owner-sale.png"),fullPage:true});
    assert.equal((await rpc(staff,"fnb_cancel_order",{p_order_id:order,p_reason:"TEST"})).status,"ok");
    const second=capture(2);
    const corrected=await rpc(proprietor,report,second);
    assert.equal(corrected.assistedFoodSales.reversals,30000);
    assert.equal(corrected.assistedFoodSales.sources[0].cancel,event("cancelled"));
    assert.deepEqual(await rpc(proprietor,report,version),first);
    await owner.evaluate(v=>window.showReport(v),second);
    await owner.getByText("Giảm trừ do hủy · 30.000 ₫").waitFor();
    await owner.screenshot({path:join(dir,"owner-cancellation.png"),fullPage:true});
    console.log("PASS Owner web, guest and cashier denied, native payment and cancellation IDs, separate sources, frozen prior version");
  } finally { await browser.close(); }
}

export async function movedSeatRace(context) {
  const { sql } = context;
  const [owner, player, entry, source, from, destination, to, sourceRevision, destinationRevision,
    sourceEpoch, destinationEpoch, physical, club] = sql(`
    SELECT c.owner_id,s.player_id,s.entry_id,t.id,x.id,d.id,y.id,x.revision,y.revision,
      x.control_epoch,y.control_epoch,d.game_table_id,c.id
    FROM public.tournament_seats s
    JOIN public.tournament_tables t ON t.id=s.tournament_table_id
    JOIN public.table_sessions x ON x.id=t.table_session_id
    JOIN public.tournament_tables d ON d.tournament_id=t.tournament_id AND d.id<>t.id
    JOIN public.table_sessions y ON y.id=d.table_session_id
    JOIN public.clubs c ON c.id=y.club_id
    WHERE s.is_active AND s.seat_number=3`).split("|");
  const id=randomUUID();
  const as = actor => `SET ROLE authenticated; SET request.jwt.claim.sub='${actor}';
    SET request.jwt.claims='{"role":"authenticated","sub":"${actor}"}';`;
  const move=(actor, seat)=>as(actor)+`SELECT public.move_player_seat_v4(
    '${entry}','${source}','${from}','${destination}','${to}',${seat},
    ${sourceRevision},${destinationRevision},${sourceEpoch},${destinationEpoch},'TEST replay','${id}');`;
  assert.equal(JSON.parse(sql(move(player,4))).error,"actor_not_allowed");
  const [a,b]=await overlappingTransactions(context)(move(owner,4),move(owner,4));
  assert.equal(a.read().ok,true);
  assert.deepEqual(b.read(),a.read());
  assert.equal(JSON.parse(sql(move(owner,5))).error,"IDEMPOTENCY_CONFLICT");
  assert.equal(sql(`SELECT count(*),sum(e.current_stack),sum(s.chip_count)
    FROM public.tournament_entries e JOIN public.tournament_seats s ON s.entry_id=e.id
    JOIN public.seat_draw_receipts r ON r.entry_id=e.id
    WHERE s.is_active AND r.cancelled_at IS NULL AND e.id='${entry}' AND e.player_id='${player}'
    AND e.seat_id=s.id AND r.seat_id=s.id AND e.table_id=r.table_id AND e.table_id='${physical}'
    AND s.table_session_id='${to}' AND s.seat_number=4 AND e.seat_number=4 AND r.seat_number=4`),"1|20000|20000");
  assert.equal(sql(`SELECT count(*) FROM public.tournament_seats WHERE entry_id='${entry}' AND is_active`),"1");
  assert.equal(sql(`SELECT count(*) FROM public.seat_draw_receipts WHERE entry_id='${entry}' AND cancelled_at IS NULL`),"1");
  const targets=JSON.parse(sql(as(owner)+`SELECT public.fnb_list_link_targets('${club}')`));
  assert.equal(targets.players.length,1);
  assert.equal(targets.players[0].table_id,physical);
  assert.equal(targets.players[0].seat_number,4);
  console.log("PASS concurrent move replay, actor denial, changed seat conflict, one active seat and ticket, stack conserved, F&B follows updated table");
}

// Isolated archived schema only. Use the linked player's live seat and native guest
// order function. Split the simulated reporting windows without rewriting receipts.
async function checkBalances({sql,club,proprietor,staff,guest,table,menu,order,ticket,reply,owner,call,rpc,capture,report,dir}) {
  const botOrder=sql(String.raw`
    INSERT INTO public.fnb_settings(club_id,guest_order_enabled) VALUES('${club}',true)
      ON CONFLICT(club_id) DO UPDATE SET guest_order_enabled=true;
    INSERT INTO public.fnb_table_qr_tokens(club_id,table_ref,token,created_by)
      VALUES('${club}','${table}',gen_random_uuid()::text,'${proprietor}');
    SELECT upper(r.reference_code) AS ref FROM public.tournament_registrations r
      JOIN public.tournament_entries e ON r.id=e.registration_id
      WHERE r.club_id='${club}' AND r.player_id='${guest}' AND e.status='seated' AND e.table_id='${table}' \gset
    SET request.jwt.claims='{"role":"service_role"}';
    SET ROLE service_role;
    SELECT public.assistant_fnb_quote('${club}',111,81,:'ref',9091,
      floor(extract(epoch FROM statement_timestamp()))::bigint,
      jsonb_build_array(jsonb_build_object('menu_item_id','${menu}','qty',1)))->>'id' AS quote \gset
    SELECT public.assistant_fnb_confirm('${club}',111,81,:'quote')->>'order';`);
  assert.match(botOrder,/^[0-9a-f-]{36}$/);
  assert.notEqual(botOrder,order);
  assert.equal((await rpc(staff,"fnb_mark_paid",{p_order_id:botOrder})).status,"ok");
  const event=(id,action)=>{
    const key=sql(`SELECT id FROM public.fnb_order_events WHERE order_id='${id}' AND club_id='${club}' AND action='${action}'`);
    assert.match(key,/^[0-9a-f-]{36}$/);
    return key;
  };
  const bot={order:botOrder,payment:event(botOrder,"paid"),amount:15000,sale:true,cancel:null};
  const assisted={order,ticket,reply,payment:event(order,"paid"),amount:30000,sale:true,cancel:null};
  const check=(r,sales,reversals,priorPeriodReversals,sources)=>{
    assert.deepEqual(r,{sales,reversals,afterCancellations:sales-reversals,priorPeriodReversals,review:[],sources});
  };
  const read=async scope=>{
    for (const actor of [guest,staff]) assert.equal((await call(actor,report,scope)).status,403);
    return rpc(proprietor,report,scope);
  };
  const cancel=async id=>{
    const args={p_order_id:id,p_reason:"TEST"};
    assert.equal((await rpc(staff,"fnb_cancel_order",args)).status,"ok");
    assert.equal((await rpc(staff,"fnb_cancel_order",args)).idempotent,true);
    return event(id,"cancelled");
  };
  const staffCancel=await cancel(order);
  const botCancel=await cancel(botOrder);
  // Anchor adjacent simulated 24h windows at the native cancellation without JS time rounding.
  const cutoff=`(SELECT cancelled_at FROM public.fnb_orders WHERE id='${botOrder}')`;
  const earlier=capture(1,cutoff+" - interval '24 hours'");
  const first=await read(earlier);
  check(first.foodSales,15000,0,0,[bot]);
  check(first.assistedFoodSales,30000,30000,0,[{...assisted,cancel:staffCancel}]);
  const later=capture(1,cutoff);
  const third=await read(later);
  assert.notEqual(earlier.p_day,later.p_day);
  assert.equal(first.endExclusive,third.start);
  assert.equal(first.endExclusive,sql(`SELECT to_jsonb(cancelled_at)#>>'{}' FROM public.fnb_orders WHERE id='${botOrder}'`));
  check(third.foodSales,0,15000,15000,[{...bot,sale:false,cancel:botCancel}]);
  check(third.assistedFoodSales,0,0,0,[]);
  assert.deepEqual(await read(earlier),first);
  for (const [scope,botNet] of [[earlier,15000],[later,-15000]]) {
    const totals=sql(`SELECT public.assistant_owner_food_revenue(report)
      FROM public.assistant_owner_support_days WHERE club_id='${club}' AND business_day='${scope.p_day}'
        AND revision=${scope.p_revision}`);
    const empty = {sales:0,reversals:0,priorPeriodReversals:0};
    assert.deepEqual(JSON.parse(totals),{bot:botNet,assisted:0,breakdown:scope===earlier ? {
      bot:{...empty,sales:15000},assisted:{...empty,sales:30000,reversals:30000},
    } : {
      bot:{...empty,reversals:15000,priorPeriodReversals:15000},assisted:empty,
    }});
  }
  console.log("PASS signed owner F&B delivery totals match frozen native receipts across the cutoff");
  console.log("PASS separate native sales, same-window cancellation, prior sale reversal at cutoff, retry, denied actors and immutable versions");

  const period = {p_club:club,p_day:later.p_day,p_period:"from:"+earlier.p_day};
  const endpoint="assistant_owner_period";
  for(const actor of [guest,staff]) assert.equal((await call(actor,endpoint,period)).status,403);
  const both=await rpc(proprietor,endpoint,period);
  assert.deepEqual(both.sources,[{day:earlier.p_day,revision:1},{day:later.p_day,revision:1}]);
  assert.ok(both.metrics);
  const zero={sales:0,reversals:0,priorPeriodReversals:0,afterCancellations:0};
  assert.deepEqual(both.foodRevenue,{
    bot:{...zero,sales:15000,reversals:15000},assisted:{...zero,sales:30000,reversals:30000},
  });
  const single=await rpc(proprietor,endpoint,{...period,p_period:"from:"+later.p_day});
  assert.deepEqual(single.foodRevenue,{
    bot:{...zero,reversals:15000,priorPeriodReversals:15000,afterCancellations:-15000},assisted:zero,
  });
  const nextDay=sql("SELECT date '"+later.p_day+"'+1");
  assert.equal((await rpc(proprietor,endpoint,{...period,p_day:nextDay})).foodRevenue,undefined);
  assert.deepEqual(await rpc(proprietor,endpoint,period),both);
  console.log("PASS F&B same-period and prior-period cancellations, missing day, replay and owner scope");

  const botBlock=owner.getByText("Doanh thu F&B từ đơn bot tạo",{exact:true}).locator("..");
  const staffBlock=owner.getByText("Doanh thu F&B từ đơn nhân viên tạo có AI hỗ trợ",{exact:true}).locator("..");
  async function show(scope,block,balance,ids) {
    await owner.evaluate(v=>window.showReport(v),scope);
    await block.getByText("Sau giảm trừ · "+balance+" ₫",{exact:true}).waitFor();
    if (ids.length) {
      const disclosure=block.locator("details");
      if (!await disclosure.evaluate(el=>el.open)) await disclosure.locator("summary").click();
      const text=await disclosure.innerText();
      for (const key of ids) assert.ok(text.includes(key),"missing receipt "+key);
    }
    assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  for (const width of [390,820,1440]) {
    await owner.setViewportSize({width,height:900});
    await show(earlier,botBlock,"15.000",[botOrder,bot.payment]);
    assert.ok(!(await botBlock.innerText()).includes(botCancel));
    await show(earlier,staffBlock,"0",[order,ticket,reply,assisted.payment,staffCancel]);
    await staffBlock.getByText("Trong đó, đơn thu kỳ trước · 0 ₫").waitFor();
    await owner.screenshot({path:join(dir,"same-period-"+width+".png"),fullPage:true});
    await show(later,botBlock,"-15.000",[botOrder,bot.payment,botCancel]);
    await botBlock.getByText("Trong đó, đơn thu kỳ trước · 15.000 ₫").waitFor();
    await staffBlock.getByText("Sau giảm trừ · 0 ₫").waitFor();
    assert.equal(await staffBlock.locator("li").count(),0);
    assert.ok(!(await owner.locator("body").innerText()).includes(staffCancel));
    await owner.screenshot({path:join(dir,"prior-period-"+width+".png"),fullPage:true});
    console.log("PASS browser receipt sources and balances",width);
    await owner.evaluate(day=>window.showPeriod(day),later.p_day);
    await owner.getByText("Tổng hợp CSKH theo kỳ",{exact:true}).click();
    const from=owner.getByLabel("Từ ngày",{exact:true});
    const load=owner.getByText("Xem kỳ đã chọn",{exact:true});
    const panel=owner.getByRole("region",{name:"Doanh thu F&B theo kỳ"});
    await from.fill(earlier.p_day);
    await load.click();
    await panel.getByText("Đã thu · 15.000 ₫",{exact:true}).waitFor();
    await panel.getByText("Giảm trừ do hủy · 30.000 ₫",{exact:true}).waitFor();
    assert.equal(await panel.getByText("Sau giảm trừ · 0 ₫",{exact:true}).count(),2);
    assert.equal(await panel.getByText("Đã thu trước kỳ · 0 ₫",{exact:true}).count(),2);
    assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth),false);
    await panel.screenshot({path:join(dir,"food-range-"+width+".png")});
    await from.fill(later.p_day);
    await load.click();
    await panel.getByText("Sau giảm trừ · -15.000 ₫",{exact:true}).waitFor();
    await panel.getByText("Đã thu trước kỳ · 15.000 ₫",{exact:true}).waitFor();
    await panel.screenshot({path:join(dir,"food-single-"+width+".png")});
    console.log("PASS browser F&B two-day and one-day totals",width);
  }
}
