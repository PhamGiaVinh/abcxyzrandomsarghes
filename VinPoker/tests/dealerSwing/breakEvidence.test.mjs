import test from "node:test";
import assert from "node:assert/strict";
import { evaluateBreakNeed } from "../../supabase/functions/_shared/evaluateBreakNeed.ts";

function evaluate(...responses) {
  const db = {
    from() {
      const result = responses.shift();
      const builder = new Proxy({}, { get(_, key) {
        if (key === "then") return (resolve, reject) =>
          result instanceof Error ? reject(result) : resolve(result);
        return () => builder;
      } });
      return builder;
    }
  };
  return evaluateBreakNeed(db, "attendance", { clubId: "club", availableDealerCount: 1 });
}

const active = { data: { dealer_id: "dealer", priority_break_flag: false } };
const missing = { data: null, error: null };
const denied = { data: null, error: { code: "PGRST116" } };
const unavailable = { message: "break_evidence_unavailable" };

test("unreadable attendance never produces a zero-minute no-break decision", async () => {
  for (const response of [missing, denied, new Error("transport"), { data: { dealer_id: null } }]) {
    await assert.rejects(evaluate(response), unavailable);
  }
});

test("a failed metrics request is distinct from an empty result", async () => {
  await assert.rejects(evaluate(active, denied, { data: { worked_minutes_since_last_break: 0 } }), unavailable);
  assert.deepEqual(await evaluate(active, missing, { data: { worked_minutes_since_last_break: 120 } }),
    { shouldBreak: true, reason: "mandatory", workedMinutes: 120 });
});

test("missing fallback evidence and invalid durations are not zero", async () => {
  await assert.rejects(evaluate(active, missing, missing), unavailable);
  for (const minutes_since_rest of [null, -1, NaN]) {
    await assert.rejects(evaluate(active, { data: { minutes_since_rest } }), unavailable);
  }
});

test("a verified zero is valid and priority still applies at threshold", async () => {
  assert.deepEqual(await evaluate(active, { data: { minutes_since_rest: 0 } }),
    { shouldBreak: false, reason: "none", workedMinutes: 0 });
  assert.equal((await evaluate({ data: { ...active.data, priority_break_flag: true } },
    { data: { minutes_since_rest: 60 } })).reason, "priority_flag");
});

test("failed reads during priority fallback and club balancing stop the decision", async () => {
  await assert.rejects(evaluate(active, missing, { data: { worked_minutes_since_last_break: null } }, denied), unavailable);
  await assert.rejects(evaluate(active, { data: { minutes_since_rest: 65 } }, denied), unavailable);
});
