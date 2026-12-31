import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { build } = createRequire(import.meta.url)("esbuild");

// Feed the archived publication test the planner's actual wire payload.
export async function automaticShift(root, workDate, yesterday) {
  const bundle = await build({
    stdin: { resolveDir: root, contents:
      'export { buildLiveScenario, generateDailyDraft, buildSaveRunPayload } from "./src/lib/shiftPlanner";' },
    platform: "node", format: "esm", bundle: true, write: false,
  });
  const { buildLiveScenario, generateDailyDraft, buildSaveRunPayload } =
    await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  const clubId = randomUUID(), dealerId = randomUUID(), night = randomUUID(), early = randomUUID();
  const local = (day, hour) => day + "T" + hour + ":00:00+07:00";
  const scenario = buildLiveScenario({
    clubId, workDate, tzOffsetMinutes: 420, availabilityRows: [], skillRows: [],
    dealerRows: [{id: dealerId, club_id: clubId, full_name: "TEST dealer", tier: "B", status: "active", skills: []}],
    weekAssignmentRows: [{ dealerId, scheduledStartAt: local(yesterday,"18"), scheduledEndAt: local(workDate,"02") }],
    templateRows: [[early,"Early","01","07"], [night,"Night","21","03"]].map(([id,label,start,end]) => ({
      id, label, club_id: clubId, default_hours: 6, need_count: 1, required_skills: [], needs_lead: false,
      scheduled_start_at: local(yesterday,start), scheduled_end_at: local(start > end ? workDate : yesterday,end),
    })),
  });
  const draft = generateDailyDraft({...scenario, workDate, config: {...scenario.config, applyShiftPreference:true}});
  assert.deepEqual(draft.assignments.map(x=>[x.templateId,x.dealerId]), [[night,dealerId]]);
  assert.ok(draft.rejections.some(x=>x.templateId===early && x.reason==="insufficient_rest"));
  return buildSaveRunPayload(clubId,workDate,draft);
}
