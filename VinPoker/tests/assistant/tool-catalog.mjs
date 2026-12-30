import assert from "node:assert/strict";
import { botTools } from "../../supabase/functions/telegram-player-assistant/toolRegistry.ts";

// Called only after the pending migrations in run-local's disposable schema.
// Inspect signatures, not function bodies, credentials or any customer data.
export function checkToolCatalog(sql) {
  const routines = JSON.parse(sql(`
    SELECT json_agg(json_build_object('name',proname, 'args',proargnames,
      'service',has_function_privilege('service_role',oid,'EXECUTE'),
      'client',has_function_privilege('authenticated',oid,'EXECUTE')
        OR has_function_privilege('anon',oid,'EXECUTE')))
    FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'assistant_%';
  `));
  const tools = botTools();
  const issues = [];
  for (const tool of tools) {
    if (tool.name === "tournaments") {
      const columns = sql(`SELECT count(*) FROM information_schema.columns
        WHERE table_schema='public' AND table_name='tournaments'
        AND column_name IN ('id','club_id','start_time','status','deleted_at')`);
      assert.equal(columns.trim(), "5");
      continue;
    }
    const keys = ["club", ...tool.keys];
    if (["chat","worker","internal"].includes(tool.scope)) keys.push("bot");
    if (["chat","internal","update"].includes(tool.scope)) keys.push("chat");
    if (tool.scope === "internal") keys.push("customer_bot");
    const matches = routines.filter(r => r.name === "assistant_" + tool.name &&
      keys.every(k => r.args?.includes("p_" + k)));
    if (!matches.some(r => r.service && !r.client)) issues.push(tool.name);
  }
  assert.deepEqual(issues, [], "check assistant RPC names, keys, scopes and grants");
  console.log("PASS",tools.length-1,"bot RPC contracts with service-only grants, calendar projection");
}
