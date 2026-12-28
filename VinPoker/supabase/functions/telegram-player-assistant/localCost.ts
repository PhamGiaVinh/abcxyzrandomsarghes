import { budgetSelector } from "./budgetSelector.ts";
import { createClubTransport } from "./clubTransport.ts";

const origin = "http://127.0.0.1:56484";
const service = Deno.env.get("FIXTURE_TOKEN"),
  owner = Deno.env.get("FIXTURE_PLAYER");
if (!service || !owner) throw Error("local fixture only");
const club = "92000000-0000-4000-8000-000000000001";
const transport = createClubTransport(origin, service);
async function report(path: string, params: Record<string, unknown>) {
  const r = await fetch(origin + "/rpc/assistant_" + path, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + owner,
    },
    body: JSON.stringify({ p_club: club, ...params }),
  });
  if (!r.ok) throw Error(path + " status " + r.status);
  return await r.json();
}
for (const dept of ["club", "concierge"]) {
  const cap = await report("budget", {
    p_dept: dept,
    p_cap: 100,
    p_expected: 0,
  });
  if (cap.monthlyMicros !== 100 || cap.revision !== 1) throw Error("cap");
}
const dispatched: string[] = [];
async function select(key: string, maxMicros: number, missing = false) {
  const choose = budgetSelector(
    club,
    key,
    { model: "fake", maxMicros, promptNano: 1000, completionNano: 2000 },
    transport,
    () => {
      dispatched.push(key);
      return Promise.resolve(Response.json({
        model: "fake",
        usage: missing
          ? undefined
          : { prompt_tokens: 6, completion_tokens: 2, total_tokens: 8 },
        choices: [{
          finish_reason: "stop",
          message: { content: '{"indexes":[0],"needsStaff":false}' },
        }],
      }));
    },
  );
  return await choose({
    text: "bus",
    locale: "en",
    choices: [{ topic: "transport", questions: ["ride"] }],
  });
}
const race = await Promise.allSettled([
  select("10:1", 100),
  select("10:2", 100),
]);
if (
  race.filter((x) => x.status === "fulfilled").length !== 1 ||
  dispatched.length !== 1
) throw Error("race");
const replay = await Promise.allSettled([
  select(dispatched[0], 90),
  select("10:3", 91),
]);
if (
  replay.some((x) => x.status !== "rejected") || Number(dispatched.length) !== 1
) throw Error("replay or cap");
const unknown = await Promise.allSettled([select("10:4", 90, true)]);
if (unknown[0].status !== "rejected" || dispatched[1] !== "10:4") {
  throw Error("unknown cost");
}
const data = await report("cost_report", { p_day: Deno.args[0] });
const [r] = data.monthToDate;
if (
  data.club !== club || data.monthToDate.length !== 1 ||
  r.dept !== "concierge" || r.model !== "fake" ||
  r.actual_micros !== "10" || r.held_micros !== "90" || r.settled !== 1 ||
  r.calls !== 2 ||
  new Set(r.requests).size !== 2
) throw Error("report reconciliation");
