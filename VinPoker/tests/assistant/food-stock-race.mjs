import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceFoodStock(db) {
  const { sql } = db;
  const overlap = overlappingTransactions(db);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const tea = "91000000-0000-4000-8000-000000000003";
  const reference = sql(`SELECT upper(reference_code) FROM public.tournament_registrations
    WHERE status='confirmed' AND club_id=${club};`).trim();
  const id = sql(`UPDATE public.fnb_menu_items SET tracks_inventory=true WHERE id='${tea}';
    INSERT INTO public.fnb_ingredients VALUES(gen_random_uuid(),${club},0.5,true);
    INSERT INTO public.fnb_recipe_items SELECT club_id,'${tea}',id,0.25 FROM public.fnb_ingredients;
    SET ROLE service_role;
    SELECT public.assistant_fnb_quote(${club},111,81,'${reference}',7,
      floor(extract(epoch FROM now()))::bigint,'[{"menu_item_id":"${tea}","qty":2}]')->>'id';`).trim();
  assert.match(id,/^[0-9a-f-]{36}$/);
  const confirm = `public.assistant_fnb_confirm(${club},111,81,'${id}')`;
  const consume = "UPDATE public.fnb_ingredients SET on_hand=0 RETURNING to_json(on_hand);";
  const [, refused] = await overlap(consume,`SET ROLE service_role; SELECT to_json(${confirm} IS NULL);`);
  assert.equal(refused.read(),true);
  assert.equal(sql("SELECT count(*) FROM public.fnb_orders;").trim(),"0");
  sql("UPDATE public.fnb_ingredients SET on_hand=0.5;");
  const submit = `SET ROLE service_role; SELECT ${confirm};`;
  const [accepted, depleted] = await overlap(submit,consume);
  assert.equal(depleted.read(),0);
  assert.deepEqual(JSON.parse(sql(submit)),accepted.read());
  assert.equal(sql("SELECT count(*) FROM public.fnb_orders;").trim(),"1");
  console.log("PASS stock update vs confirmation in both lock orders and idempotent replay");
}
