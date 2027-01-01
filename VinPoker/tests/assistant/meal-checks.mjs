import assert from "node:assert/strict";

// Synthetic guest writer, actual local PostgREST readers, simulated Telegram.
export async function mealChecks({sql,check,ref,sign}) {
  const read = q => sql(q).trim();
  if (read("SELECT current_database(),current_user,inet_server_addr(),inet_server_port()")!==
    "vp_ai_00|vp_fixture|127.0.0.1|56483" || !/^VINREG[A-Z0-9]{8}$/.test(ref)) throw Error("isolated only");
  const club = "92000000-0000-4000-8000-000000000001";
  const tea = "91000000-0000-4000-8000-000000000003";
  const uuid = /^[a-f0-9-]{36}$/;
  const actor = name => read("SELECT owner_id FROM public.clubs WHERE name='AI TEST "+name+"'");
  const owner=actor("A"), other=actor("B");
  if (![owner,other].every(x=>uuid.test(x)) || owner===other) throw Error("expected two clubs");
  const pass = (n,label) => console.log("PASS T"+n+" meal "+([279,280,281,282,283,287,289,290].includes(n)?"rpc":"webhook")+" "+label);
  const flow = (phase,input,n) => JSON.parse(check("--meal-flow",phase,input,String(n),tea));
  const menu = n => flow("menu",ref,n);
  const quote = n => flow("quote",ref,n);
  const tap = (action,n,peer=false) => flow(peer?"peer":"tap",JSON.stringify(action),n);
  const hidden = "Chưa xác minh được. Hỏi nhân viên trước khi đặt lại.";
  const noMenu = "Chưa xem được thực đơn. Kiểm tra mã đăng ký và ghế với nhân viên.";
  const none = n => assert.deepEqual(menu(n),{text:noMenu,buttons:[]});
  const count = () => read("SELECT count(*) FROM public.fnb_orders");
  const quoteCount = () => read("SELECT count(*) FROM public.assistant_fnb_quotes");
  const idOf = action => {
    const id=action.callback_query.data.split(":")[1];
    if (!uuid.test(id)) throw Error("quote id");
    return id;
  };
  const unplaced = (reply,n) => {
    if (!reply.text.startsWith("Báo giá chưa đặt") || !reply.text.includes("/menu") || !reply.text.includes("ghế") ||
      /VND|Bàn|Ghế|\/food /.test(reply.text) || reply.buttons.length || count()!==String(n)) throw Error("unexpected order");
  };
  const history = "public.seat_assignment_history WHERE metadata->>'receipt_code'='TEST-SEAT'";
  if (read("UPDATE public.seat_assignment_history SET metadata=metadata-'destination_session_id' WHERE metadata->>'receipt_code'='TEST-SEAT' RETURNING 1")!=="1")
    throw Error("missing history");
  none(2710);
  sql("UPDATE public.seat_assignment_history h SET metadata=h.metadata||jsonb_build_object('destination_session_id',s.table_session_id) FROM public.tournament_seats s WHERE h.entry_id=s.entry_id AND h.metadata->>'receipt_code'='TEST-SEAT'");
  if (read("SELECT count(*) FROM "+history)!=="1") throw Error("history recovery");
  pass(271,"no menu without Floor proof");
  const water = read(`UPDATE public.fnb_menu_items SET tracks_inventory=true WHERE id='${tea}';
    INSERT INTO public.fnb_ingredients VALUES(gen_random_uuid(),'${club}',0,true) RETURNING id`);
  if (!uuid.test(water)) throw Error("ingredient");
  sql(`INSERT INTO public.fnb_recipe_items VALUES('${club}','${tea}','${water}',0.25)`);
  const stock = qty => sql("UPDATE public.fnb_ingredients SET on_hand="+qty+" WHERE id='"+water+"'");
  const empty = menu(2720);
  if (!empty.text.startsWith("Hiện chưa có món") || empty.buttons.length || /Bàn|Ghế|Tea/.test(empty.text)) throw Error("sold out menu");
  stock(0.5);
  const coffee = read(`INSERT INTO public.fnb_menu_items VALUES(gen_random_uuid(),'${club}','Coffee',15000,true,true) RETURNING id`);
  const available = menu(2721);
  if (!uuid.test(coffee) || available.text!=="Bàn 7 · Ghế 4\n1. Tea · 20,000 VND" ||
    available.buttons.length!==3 || !available.buttons.includes("food_plus:"+tea+":0")) throw Error("menu scope");
  pass(272,"empty menu and scoped recipe availability");
  const offer=quote(2730);
  assert.deepEqual(tap(offer,2736,true),{text:hidden,buttons:[]});
  if (count()!=="0") throw Error("wrong chat");
  pass(273,"another chat withheld quote and order");
  stock(0.25);
  unplaced(tap(offer,2740),0);
  stock(0.5);
  sql(`UPDATE public.fnb_menu_items SET price_vnd=21000 WHERE id='${tea}'`);
  unplaced(tap(offer,2741),0);
  sql(`UPDATE public.fnb_menu_items SET price_vnd=20000 WHERE id='${tea}';
    INSERT INTO public.fnb_recipe_items VALUES('${club}','${coffee}','${water}',0.25)`);
  const prior=quoteCount();
  const mixed=flow("mixed",ref,2742);
  if (mixed.text!==hidden || mixed.buttons.some(b=>b.startsWith("food_ok:")) || quoteCount()!==prior || count()!=="0")
    throw Error("shared ingredient shortage");
  sql("UPDATE public.fnb_menu_items SET is_active=false WHERE id='"+coffee+"'");
  pass(274,"price change and shared ingredient shortage refused");
  if (read("UPDATE public.assistant_fnb_quotes SET expires_at=now()-interval '1 second' WHERE id='"+idOf(offer)+"' RETURNING id")!==idOf(offer))
    throw Error("expiry setup");
  const expired=tap(offer,2750);
  if (!expired.text.startsWith("Báo giá hết hạn") || !expired.text.includes("/menu") || expired.buttons.length || count()!=="0")
    throw Error("expired food");
  pass(275,"expired quote offers fresh menu");
  const {quote:id,replay} = JSON.parse(check(ref,"--capture-food"));
  if (!uuid.test(id) || id!==idOf(replay) || id===idOf(offer)) throw Error("receipt");
  const order = read(`SELECT o.id FROM public.assistant_fnb_quotes q JOIN public.fnb_orders o ON o.id=q.order_id
    WHERE q.id='${id}' AND o.club_id='${club}' AND o.payment_method='cash' AND o.status='pending'
    AND o.subtotal_vnd=40000 AND o.guest_seat=4 AND o.client_request_id='assistant:'||q.id::text`);
  if (!uuid.test(order)) throw Error("order evidence");
  const pending = "Đang chờ thanh toán\n"+order+"\n40,000 VND\nBàn 7 · Ghế 4";
  const status = n => flow("status",id,n);
  if (status(2760).text!==pending) throw Error("receipt mismatch");
  pass(276,"cash receipt matches order and total");
  const evidence = () => read(`SELECT jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(o)) FROM public.fnb_orders o),
    (SELECT jsonb_agg(to_jsonb(i) ORDER BY menu_item_id) FROM public.fnb_order_items i),
    (SELECT to_jsonb(q) FROM public.assistant_fnb_quotes q WHERE id='${id}'))`);
  const saved=evidence();
  const firstWarning=JSON.parse(check("--meal-flow","loss",JSON.stringify(replay),"2769",order));
  const recoveryEvents=()=>read(`SELECT r.id,r.update_id,r.message_id FROM public.assistant_lookup_receipts r
    JOIN public.assistant_fnb_quotes q ON q.binding=r.binding AND q.id='${id}' AND q.order_id='${order}'
    WHERE r.bot=111 AND r.kind='food' AND r.update_id BETWEEN 2769 AND 2775 ORDER BY r.update_id`);
  if (evidence()!==saved || recoveryEvents()) throw Error("automatic meal recovery changed records");
  const warning=JSON.parse(check("--meal-flow","retry-loss",JSON.stringify(firstWarning),"2771",order));
  assert.equal(warning.callback_query.data,firstWarning.callback_query.data);
  if (evidence()!==saved || recoveryEvents()) throw Error("lost meal read credited or changed records");
  console.log("PASS repeated meal outage, one read-only retry, unchanged order and no lookup credit");
  const recover = (n,expected,snapshot) => {
    const result=tap(warning,n);
    if(result.text!==expected || evidence()!==snapshot || result.buttons.join()!=="vp_meal:"+id)
      throw Error("meal recovery after restart "+n);
  };
  recover(2772,pending,saved);
  if (tap(replay,2770).text!==pending+"\n/food "+id || count()!=="1" || evidence()!==saved ||
    read("SELECT on_hand=0.5 FROM public.fnb_ingredients WHERE id='"+water+"'")!=="t") throw Error("duplicate or early debit");
  pass(277,"two lost responses and replay retain one pending order");
  if (status(2780).text!==pending || evidence()!==saved) throw Error("pending lookup");
  pass(278,"private pending receipt at current seat");
  async function rpc(name,args,user=owner) {
    const res=await fetch("http://127.0.0.1:56484/rpc/assistant_"+name,{
      method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+sign("authenticated",user)},
      body:JSON.stringify({p_club:club,...args}),redirect:"error"
    });
    const data=await res.json();
    if (user===other) {
      if (res.status!==403 || data?.code!=="42501") throw Error("unexpected staff access");
      return;
    }
    if (!res.ok) throw Error(name+" "+res.status);
    return data;
  }
  const location = user=>rpc("fnb_service_location",{p_order:order},user);
  const kitchen = user=>rpc("kitchen_review",{p_orders:[order]},user);
  const staff = (state,destination) => ({order,status:state,destination,
    ...(destination==="current"?{tableNumber:7,seatNumber:4}:{})});
  assert.deepEqual(await location(),staff("pending","current"));
  pass(279,"staff sees location without total");
  await location(other);
  pass(280,"other club cannot read destination");
  assert.deepEqual(await kitchen(),{});
  pass(281,"pending order absent from kitchen");
  const original=JSON.parse(saved)[0][0];
  const review = "Liên hệ nhân viên để xác minh vị trí.";
  for (const [i,[field,value,label]] of [
    ["guest_seat","5","changed seat"],["table_ref","gen_random_uuid()","changed table"],
    ["qr_token_id","gen_random_uuid()","changed QR"],["revoked_at","now()","revoked QR"],
    ["is_active","false","inactive QR"],["guest_seat","NULL","missing seat"],
    ["table_ref","NULL","missing table"],["qr_token_id","NULL","missing QR"]
  ].entries()) {
    const qr = i===3 || i===4;
    const update = "UPDATE public."+(qr?"fnb_table_qr_tokens":"fnb_orders")+" SET "+field+"=";
    const where = " WHERE id='"+(qr?original.qr_token_id:order)+"' RETURNING 1";
    const restore = qr ? (i===3?"NULL":"true") : "'"+original[field]+"'";
    if (read(update+value+where)!=="1") throw Error("location setup");
    assert.deepEqual(await location(),staff("pending","review"));
    if (status(2930+i).text!==pending.replace("Bàn 7 · Ghế 4",review)) throw Error("guest destination "+i);
    if (read(update+restore+where)!=="1" || evidence()!==saved) throw Error("restore "+i);
    assert.deepEqual(await location(),staff("pending","current"));
    pass(293+i,label+" hides both destinations");
  }
  sql("UPDATE public.fnb_orders SET status='paid' WHERE id='"+order+"'");
  assert.deepEqual(await kitchen(),{[order]:"current"});
  pass(282,"paid order ready for kitchen at verified seat");
  await kitchen(other);
  pass(283,"other club cannot read kitchen");
  sql("UPDATE public.fnb_settings SET guest_order_enabled=false");
  none(2840);
  pass(284,"ordering off hides menu");
  sql("UPDATE public.fnb_settings SET guest_order_enabled=true");
  const stale=quote(2850);
  const paid=evidence();
  const move = () => sql(String.raw`\i tests/assistant/ticket-move.pg17.sql`);
  if (process.env.VINPOKER_TEST_MEAL_CSS) {
    const { checkMealMove } = await import("./meal-move-browser.mjs");
    await checkMealMove({club,order,location,move});
  } else move();
  unplaced(tap(stale,2856),1);
  if (paid!==evidence() || read("SELECT order_id IS NULL FROM public.assistant_fnb_quotes WHERE id='"+idOf(stale)+"'")!=="t")
    throw Error("stale seat confirmation");
  pass(285,"old quote refused after move");
  none(2860);
  pass(286,"old ticket menu withheld");
  sql(String.raw`\i tests/assistant/ticket-proof.pg17.sql`);
  assert.deepEqual(await location(),staff("paid","review"));
  pass(287,"staff must verify new destination");
  if (status(2880).text!=="Đã thanh toán\n"+order+"\n40,000 VND\n"+review) throw Error("moved customer");
  recover(2773,"Đã thanh toán\n"+order+"\n40,000 VND\n"+review,paid);
  const movedEvents=recoveryEvents();
  recover(2773,"Đã thanh toán\n"+order+"\n40,000 VND\n"+review,paid);
  if(recoveryEvents()!==movedEvents) throw Error("meal tap replay changed receipts");
  pass(288,"customer sees paid status without stale coordinates");
  assert.deepEqual(await kitchen(),{[order]:"review"});
  pass(289,"kitchen must verify destination");
  sql("UPDATE public.fnb_orders SET status='shipped' WHERE id='"+order+"'");
  assert.deepEqual(await kitchen(),{});
  pass(290,"shipped order removed from kitchen");
  if (status(2910).text!=="Đã giao\n"+order+"\n40,000 VND") throw Error("shipped customer");
  pass(291,"delivered receipt without destination");
  const shipped=evidence();
  recover(2774,"Đã giao\n"+order+"\n40,000 VND",shipped);
  const accepted=recoveryEvents();
  assert.deepEqual(accepted.split(/\r?\n/).map(line=>line.split("|").slice(1).join("|")),["2772|7772","2773|7773","2774|7774"]);
  const unlinked = read(`SELECT set_config('request.jwt.claim.sub',actor::text,false),club_id,id
    FROM public.assistant_links WHERE bot=111 AND chat=81 AND revoked_at IS NULL \\gset
    SET ROLE authenticated;
    SELECT public.assistant_unlink(:'club_id',:'id');`);
  if (unlinked!=="t" || status(2920).text!==hidden || tap(replay,2921).text!==hidden || evidence()!==shipped)
    throw Error("unlinked receipt");
  const revoked=tap(warning,2775);
  if(revoked.text!==hidden || revoked.buttons.length || recoveryEvents()!==accepted || evidence()!==shipped)
    throw Error("stale meal recovery");
  const ownerSnapshot=read(`WITH snapshot AS (
    INSERT INTO public.assistant_owner_support_days(club_id,business_day,report)
    VALUES('${club}',current_date-1,jsonb_build_object('start',now()-interval '1 day','endExclusive',now()))
    RETURNING report->'privateLookups' AS lookups)
    SELECT lookups FROM snapshot`);
  const report=JSON.parse(ownerSnapshot);
  assert.equal(report.accounts.length,1);
  for (const row of accepted.split(/\r?\n/)) assert(report.food.includes(row.split("|")[0]));
  console.log("PASS Owner snapshot includes all three recovery lookups for one original account after unlink");
  console.log("PASS lost confirmation and status on replay, pending, seat change, delivery, unlink and three stable meal lookups");
  pass(292,"unlink hides lookup and confirmation replay");
  console.log("PASS one synthetic food order across customer staff and kitchen");
}
