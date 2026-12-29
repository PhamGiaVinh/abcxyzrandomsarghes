import { budgetSelector } from "./budgetSelector.ts";
import type { Selector } from "./publicKnowledge.ts";
const input: Parameters<Selector>[0] = {
  text: "airport shuttle",
  locale: "en",
  choices: [{ questions: ["bus"], topic: "transport" }],
};
const rate = {
  model: "fixture",
  promptNano: 101,
  completionNano: 500,
  maxMicros: 9,
};
Deno.test("reserve once across concurrent retries, isolate clubs and settle exact rounded token cost", async () => {
  const seen = new Set<string>(), settled = new Set<string>();
  let sent = 0;
  function select(club: string) {
    return budgetSelector(club, "12:34", rate, (path, init) => {
      const body = JSON.parse(String(init.body));
      if (body.p_club !== club || String(init.body).includes(input.text)) {
        throw Error("scope");
      }
      if (path.endsWith("reserve_model")) {
        if (body.p_max !== 9 || body.p_dept !== "concierge" ||
          body.p_prompt_nano !== 101 || body.p_completion_nano !== 500) {
          throw Error("bad hold");
        }
        if (seen.has(body.p_id)) return Promise.resolve(Response.json(false));
        seen.add(body.p_id);
      } else {
        if (
          body.p_prompt_tokens !== 5 || body.p_completion_tokens !== 1 ||
          !seen.has(body.p_id) || body.p_actual !== 2 || settled.has(body.p_id)
        ) throw Error("bad settlement");
        settled.add(body.p_id);
      }
      return Promise.resolve(Response.json(true));
    }, (url, init) => {
      if (
        !url.startsWith("http://127.0.0.1:8000/") || init.redirect !== "error"
      ) throw Error("external");
      sent++;
      return Promise.resolve(
        Response.json({
          model: "fixture",
          usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
          choices: [{
            finish_reason: "stop",
            message: { content: '{"indexes":[0],"needsStaff":false}' },
          }],
        }),
      );
    });
  }
  const results = await Promise.allSettled([
    select("A")(input),
    select("a")(input),
    select("B")(input),
  ]);
  if (
    sent !== 2 || settled.size !== 2 ||
    results.filter((r) => r.status === "fulfilled").length !== 2
  ) throw Error("replay");
});
Deno.test("contact details never reserve, denied requests never dispatch and missing usage retains hold", async () => {
  for (const allowed of [false, true]) {
    let calls = 0, sent = 0;
    const select = budgetSelector("a", "1:2", rate, () => {
      calls++;
      return Promise.resolve(Response.json(allowed));
    }, () => {
      sent++;
      return Promise.resolve(Response.json({ model: "fixture" }));
    });
    await select({ ...input, text: "a@example.invalid" });
    const [result] = await Promise.allSettled([select(input)]);
    if (
      result.status !== "rejected" || calls !== 1 || sent !== Number(allowed)
    ) throw Error("unsafe fallback");
  }
});

Deno.test("reservation ID matches the PostgreSQL owner case fixture", async () => {
  let id = "";
  const choose = budgetSelector(
    "92000000-0000-4000-8000-000000000001",
    "987:1",
    rate,
    (_, init) => {
      id = JSON.parse(String(init.body)).p_id;
      return Promise.resolve(Response.json(false));
    },
    () => {
      throw Error("unexpected inference");
    },
  );
  const [result] = await Promise.allSettled([choose(input)]);
  if (
    result.status !== "rejected" ||
    id !== "7e8d59b2-08c2-8577-acc6-fa624a57e380"
  ) {
    throw Error("cost attribution contract changed");
  }
});
for (const stop of ["before", "reserve", "inference", "settle"]) {
  Deno.test(
    "model shutdown at " + stop + " suppresses selection and settles only incurred usage",
    async () => {
      let active = stop !== "before", sent = 0, reservations = 0;
      const costs: number[] = [];
      const select = budgetSelector("A", "12:34", rate, (path, init) => {
        if (path.endsWith("reserve_model")) {
          reservations++;
          if (stop === "reserve") active = false;
        } else {
          costs.push(JSON.parse(String(init.body)).p_actual);
          if (stop === "settle") active = false;
        }
        return Promise.resolve(Response.json(true));
      }, () => {
        sent++;
        if (stop === "inference") active = false;
        return Promise.resolve(Response.json({
          model: "fixture",
          usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
          choices: [{
            finish_reason: "stop",
            message: { content: '{"indexes":[0],"needsStaff":false}' },
          }],
        }));
      }, () => active);
      const result = await select(input).catch(() => null);
      if (result !== null) throw Error("disabled selection returned");
      if (stop === "before") {
        if (reservations || sent || costs.length) throw Error("disabled reservation");
        return;
      }
      const expected = stop === "reserve" ? 0 : 1;
      if (
        sent !== expected || costs.length !== 1 || costs[0] !== expected * 2
      ) {
        throw Error("invalid inference count or settlement");
      }
    },
  );
}

Deno.test("expired deadline during reservation releases unused budget", async () => {
  let sent = false;
  const costs: number[] = [];
  const select = budgetSelector("A", "12:35", rate, async (path, init) => {
    if (path.endsWith("reserve_model")) {
      await new Promise((resolve) => setTimeout(resolve, 5100));
    } else costs.push(JSON.parse(String(init.body)).p_actual);
    return Response.json(true);
  }, () => {
    sent = true;
    throw Error("expired request dispatched");
  });
  const [result] = await Promise.allSettled([select(input)]);
  if (
    result.status !== "rejected" || sent || costs.length !== 1 || costs[0] !== 0
  ) throw Error("expired request must settle once at zero before dispatch");
});

for (const fault of ["model", "tokens", "missing"]) {
  Deno.test("unverified " + fault + " retains hold and suppresses valid-looking answer", async () => {
    const actions: string[] = [];
    const select = budgetSelector("A", "12:34", rate, (path) => {
      actions.push(path);
      return Promise.resolve(Response.json(true));
    }, () => Promise.resolve(Response.json({
      model: fault === "model" ? "other" : rate.model,
      usage: fault === "missing" ? undefined : {
        prompt_tokens: 5, completion_tokens: 1, total_tokens: fault === "tokens" ? 7 : 6,
      },
      choices: [{
        finish_reason: "stop",
        message: { content: '{"indexes":[0],"needsStaff":false}' },
      }],
    })));
    const reason = await select(input).then(() => "", (error) => error.message);
    if (reason !== "unverified model usage" || actions.length !== 1 ||
      !actions[0].endsWith("reserve_model")) throw Error("unverified usage settled");
  });
}
