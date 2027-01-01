import assert from "node:assert/strict";
import { overlappingTransactions } from "./journey-race.mjs";

export async function raceReactions(db) {
  const {sql} = db;
  const overlap = overlappingTransactions(db);
  const club = "'92000000-0000-4000-8000-000000000001'";
  const binding = "'93000000-0000-4000-8000-000000000002'";
  // Isolated copies of the fixture's accepted delivery, never sent to Telegram.
  for (const message of [901, 903, 905, 907]) {
    const attempt = sql(`WITH copy AS (
      INSERT INTO public.assistant_private_batches(club_id,post_id,review,owner_id,bot,approved_at,reaction)
      SELECT club_id,gen_random_uuid(),review,owner_id,bot,approved_at,reaction
      FROM public.assistant_private_batches WHERE club_id=${club} AND bot=411 ORDER BY created_at LIMIT 1
      RETURNING id
    )
    INSERT INTO public.assistant_private_recipients(batch,binding,revision,attempt,finished_at,message_id,state,authorized_at)
    SELECT id,${binding},${message === 907 ? 3 : 1},gen_random_uuid(),now(),${message},'accepted',now() FROM copy RETURNING attempt;`).trim();
    assert.match(attempt,/^[a-f0-9-]{36}$/);
    const react = `SET ROLE service_role; SELECT to_json(public.assistant_private_react(${club},411,82,${message},'${attempt}',${message}));`;
    const reply = `SET ROLE service_role; SELECT to_json(public.assistant_private_response(${club},411,82,${message},${message+1}));`;
    const source = () => sql(`SELECT coalesce(click_update::text,'text') FROM public.assistant_private_responses WHERE attempt='${attempt}';`).trim();
    if (message === 905 || message === 907) {
      const rev = message === 905 ? 1 : 3;
      const choice = (revision,enabled) => `SET ROLE authenticated;
        SET request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';
        SELECT public.assistant_marketing_choice(${club},${binding},${revision},${enabled});`;
      const [,after] = await overlap(choice(rev,false),message === 905 ? react : reply);
      assert.equal(after.read(),false);
      assert.equal(source(),"");
      // A later opt-in cannot reauthorize an earlier audience.
      sql(choice(rev+1,true));
      assert.equal(JSON.parse(sql(reply)),false);
      assert.equal(JSON.parse(sql(react)),false);
      assert.equal(source(),"");
    } else {
      const firstClick = message === 901;
      const [first,second] = firstClick ? await overlap(react,reply) : await overlap(reply,react);
      assert.equal(first.read(),true);
      assert.equal(second.read(),firstClick); // Existing text RPC acknowledges duplicate replies.
      assert.equal(source(),firstClick ? String(message) : "text");
    }
  }
  console.log("PASS first interaction retained in both orders and withdrawal and re-opt-in exclude prior text and button events");
}
