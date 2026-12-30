import { budgetSelector } from "./budgetSelector.ts";
import { createClubTransport } from "./clubTransport.ts";

const origin = "http://127.0.0.1:56484";
const service = Deno.env.get("FIXTURE_TOKEN"),
  owner = Deno.env.get("FIXTURE_PLAYER");
if (!service || !owner) throw Error("local fixture only");
const club = "92000000-0000-4000-8000-000000000001";
const transport = createClubTransport(origin, service, { channel: "customer", club, bot: 10 });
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
async function select(key: string, maxMicros: number, missing = false, stop = "") {
  let active = stop !== "before";
  const choose = budgetSelector(
    club,
    key,
    { model: "fake", maxMicros, promptNano: 1000, completionNano: 2000 },
    async (path, init) => {
      const receipt = await transport(path, init);
      if (stop && path.endsWith("/assistant_" + stop + "_model")) active = false;
      return receipt;
    },
    () => {
      dispatched.push(key);
      if (stop === "inference") active = false;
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
    () => active,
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
for (const [index, stop] of ["before", "reserve", "inference", "settle"].entries()) {
  const key = "10:" + (5 + index);
  const rejected = await select(key, 30, false, stop).then(() => false, () => true);
  if (!rejected || dispatched.includes(key) !== (index >= 2)) throw Error("shutdown " + stop);
  const snapshot = await report("cost_report", { p_day: Deno.args[0] });
  const [row] = snapshot.monthToDate;
  if (row.calls !== index + 1 || row.settled !== row.calls ||
    row.actual_micros !== String(10 * Math.max(1, index)) || row.held_micros !== "0") {
    throw Error("shutdown cost " + stop);
  }
}
const unknown = await Promise.allSettled([select("10:4", 70, true)]);
if (unknown[0].status !== "rejected" || dispatched[3] !== "10:4") {
  throw Error("unknown cost");
}
const data = await report("cost_report", { p_day: Deno.args[0] });
const [r] = data.monthToDate;
if (
  data.club !== club || data.monthToDate.length !== 1 ||
  r.dept !== "concierge" || r.model !== "fake" ||
  r.actual_micros !== "30" || r.held_micros !== "70" || r.settled !== 4 ||
  r.calls !== 5 ||
  new Set(r.requests).size !== 5 || Object.keys(r.usage).length !== 5
) throw Error("report reconciliation");

const evidence = r.requests.map((id: string) => {
  const item = r.usage[id];
  if (item.tariff !== "usd-nano-v1/1000/2000" || item.promptNano !== 1000 ||
    item.completionNano !== 2000) throw Error("incorrect tariff");
  return [item.promptTokens, item.completionTokens, item.actualMicros].join("/");
});
if (evidence.sort().join(",") !== "//,0/0/0,6/2/10,6/2/10,6/2/10") {
  throw Error("unknown, stopped and settled usage must remain distinct");
}
