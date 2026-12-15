import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleOptions, jsonResp } from "../_shared/cors.ts";
import type { ActionRow, PlayerSeed } from "../_shared/trackerEngine/types.ts";
import { previewRepair } from "../_shared/trackerEngine/repairPreview.ts";

import {planActionRepair} from "../_shared/trackerEngine/planActionRepair.ts";
// The RLS read is mandatory. Only a re-derived server plan goes to the restricted writer.
export async function handlePreview(req: Request) {
  const preflight = handleOptions(req);
  if (preflight) return preflight;
  const fail = (status: number) => jsonResp(req, { ok: false }, status);
  if (req.method !== "POST") return fail(405);
  const Authorization = req.headers.get("Authorization");
  if (!Authorization) return fail(401);
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization } },
    });
    const { data: { user }, error: authError } = await db.auth.getUser();
    if (authError || !user) return fail(401);
    const { hand, table, tournament, edit, confirm } = await req.json();
    if (
      ![hand, table, tournament].every((x) => typeof x === "string" && /^[a-f0-9-]{36}$/i.test(x)) ||
      !edit || typeof edit !== "object" || Array.isArray(edit)
    ) return fail(400);
    const { data: h, error } = await db.from("tournament_hands")
      .select(
        "source_revision,tracker_small_blind,tracker_big_blind,table_session_id,button_seat,tracker_sb_position,tracker_bb_position,tracker_big_blind_ante_only,community_cards,hand_players(player_id,seat_number,starting_stack,hole_cards),hand_actions(player_id,action_type,action_amount,action_order,street)",
      )
      .eq("id", hand).eq("tournament_id", tournament).eq("tournament_table_id", table)
      .eq("locked_by_user_id", user.id).eq("is_voided", false).eq("status", "in_progress").single();
    if (error || !h || !h.hand_actions.length || !h.tracker_bb_position || h.source_revision == null) {
      return fail(409);
    }
    const players: (PlayerSeed & { hole_cards: string[] })[] = h.hand_players;
    const actions: ActionRow[] = h.hand_actions;
    const input = {
      seeds: players.map(({ player_id, seat_number, starting_stack }) => ({
        player_id,
        seat_number,
        starting_stack,
      })),
      board: h.community_cards ?? [],
      shown: players.flatMap((p) => p.hole_cards ?? []).filter(Boolean),
      button: h.button_seat,
      sb: h.tracker_sb_position,
      bb: h.tracker_bb_position,
      smallBlind:h.tracker_small_blind,bigBlind:h.tracker_big_blind,
      bigBlindAnte: h.tracker_big_blind_ante_only,
      actions: actions.sort((a, b) => a.action_order - b.action_order),
    };
    const result = previewRepair(input,edit);
    if(confirm){
      const plan=planActionRepair(input,edit);
      if(!plan||(plan.setup && plan.setup.button!==h.button_seat)||h.source_revision!==confirm.revision||h.table_session_id!==confirm.session||
        !Number.isSafeInteger(confirm.epoch)||typeof confirm.request!=="string"||
        JSON.stringify(plan)!==JSON.stringify(confirm.plan))return fail(409);
      const writer=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        {auth:{persistSession:false,autoRefreshToken:false}});
      const {data,error}=await writer.rpc("changes" in plan && plan.changes ? "variance_open_batch" : "variance_open_edit",{p_actor:user.id,p_request:confirm.request,
        p_hand:hand,p_table:table,p_session:confirm.session,p_epoch:confirm.epoch,p_revision:h.source_revision,p_plan:plan});
      if(error||data?.request!==confirm.request)return fail(409);
      return jsonResp(req,{ok:true,receipt:data});
    }
    return jsonResp(req, {
      ok: true,
      revision: h.source_revision,
      plan:planActionRepair(input,edit),
      accepted: result.accepted,
      conflict: result.conflict,
      ...("pots" in result ? { total: result.pots.totalPot, next: result.next ?? null } : {}),
      count: h.hand_actions.length,
    });
  } catch {
    return fail(400);
  }
}
if (import.meta.main) Deno.serve(handlePreview);
