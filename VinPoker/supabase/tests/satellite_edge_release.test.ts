import { deepStrictEqual, equal } from "node:assert/strict";
import { runTableRunner } from "../functions/_shared/pokerRuntime/tableRunner.ts";
import {
  sweepTournamentTimeouts,
  timeoutScope,
} from "../functions/_shared/pokerRuntime/tournamentTimeouts.ts";
import { handleTournamentAction } from "../functions/_shared/pokerRuntime/tournamentActions.ts";

Deno.test("Tournament-only dispatch never falls through to cash or claims a lease", async () => {
  const calls: string[] = [];
  const client = {
    from() {
      throw Error("unexpected relation");
    },
    async rpc(name: string) {
      calls.push(name);
      return {
        data: name === "op_is_enabled" ? true : { jobs: [] },
        error: null,
      };
    },
  };
  const runner = await runTableRunner(client, { onlyTournament: true });
  equal(runner.dealt, 0);
  equal(runner.errors, 0);
  equal(timeoutScope('{"onlyTournament":true}'), "tournament");
  equal(timeoutScope("{}"), "cash");
  equal(timeoutScope('{"onlyTournament":true,"limit":2}'), "invalid");
  const sweep = await sweepTournamentTimeouts(client);
  equal(sweep.outcome, "ok");
  equal(sweep.forced, 0);
  deepStrictEqual(calls, [
    "op_is_enabled",
    "op_tournament_runner_jobs_v1",
    "op_tournament_timeout_jobs_v1",
  ]);
});

Deno.test("A switched actor cannot invoke even the tournament action context", async () => {
  const reject = () => {
    throw Error("unexpected read or write");
  };
  const client = { from: reject, rpc: reject };
  const response = await handleTournamentAction(
    client,
    client,
    "current",
    {
      op: "tournament_legal_actions",
      expectedActorId: "previous",
      handId: "hand",
      tournament: {
        tableId: "table",
        entryId: "entry",
        entryEpoch: "1",
        runtimeEpoch: "1",
        tableEpoch: "1",
        roundNo: "1",
        leaseEpoch: "1",
      },
    },
    (data, status) => Response.json(data, { status }),
    () => {},
  );
  equal(response.status, 403);
  equal((await response.json()).code, "actor_context_changed");
});
