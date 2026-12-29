import { deepStrictEqual, equal, ok } from "node:assert/strict";

const read = (path: string) =>
  Deno.readTextFile(new URL("../" + path, import.meta.url));
const activation = await read("maintenance/satellite_dispatch_v1.activate.sql");

Deno.test("Satellite activation checks every tournament Edge RPC before either schedule", async () => {
  const sources = [
    "online-poker-action/index.ts",
    "online-poker-table-runner/index.ts",
    "online-poker-timeout-sweep/index.ts",
    "_shared/pokerRuntime/tableRunner.ts",
    "_shared/pokerRuntime/dealTournamentHand.ts",
    "_shared/pokerRuntime/tournamentActions.ts",
    "_shared/pokerRuntime/tournamentTimeouts.ts",
  ];
  const code =
    (await Promise.all(sources.map((path) => read("functions/" + path)))).join(
      "\n",
    );
  const required = new Set(
    code.match(/\bop_(?:tournament_[a-z_0-9]+|is_enabled)\b/g),
  );
  const start = activation.indexOf("WITH expected(");
  const stop = activation.indexOf("satellite_dispatch_dependency_drift");
  ok(start > 0 && stop > start && stop < activation.indexOf("cron.schedule("));
  const rows = activation.slice(start, stop).matchAll(
    /\('(op_\w+)', '[a-f0-9]{32}', (true|false), (true|false)\)/g,
  );
  const covered = [];
  for (const [, name, player, worker] of rows) {
    equal(
      player === "true",
      name === "op_is_enabled" ||
        name === "op_tournament_get_action_receipt_v1",
      name,
    );
    equal(
      worker === "true",
      name !== "op_tournament_get_action_receipt_v1",
      name,
    );
    covered.push(name);
  }
  deepStrictEqual(covered.sort(), [...required].sort());
  ok(
    activation.slice(start, stop).includes(
      "online_tournament_private.settle_hand_v1(uuid)",
    ),
  );
});
