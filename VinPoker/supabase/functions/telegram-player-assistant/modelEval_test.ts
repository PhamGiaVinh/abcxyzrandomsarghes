import { evaluate } from "./modelEval.ts";

for (const model of ["vp-test", "wrong-model"]) {
  Deno.test(
    "six-language evaluation checks model identity and private isolation " +
      model,
    async () => {
      let requests = 0;
      const rows = await evaluate(async (_url, init) => {
        const input = JSON.parse(
          JSON.parse(String(init.body)).messages[1].content,
        );
        const topic = requests++ % 2 ? "transport" : "schedule";
        const index = input.choices.findIndex((c: { topic: string }) =>
          c.topic === topic
        );
        const content = JSON.stringify({ indexes: [index], needsStaff: false });
        return Response.json({
          model,
          choices: [{ finish_reason: "stop", message: { content } }],
        });
      });
      const errors = rows.filter((row) =>
        row.index === 2
          ? !row.ok || row.calls !== 0
          : row.calls !== 1 || row.ok !== (model === "vp-test")
      );
      if (errors.length || requests !== 12 || rows.length !== 18) {
        throw Error(JSON.stringify(errors));
      }
    },
  );
}
