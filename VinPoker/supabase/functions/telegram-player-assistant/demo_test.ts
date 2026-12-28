import { runDemo } from "./demo.ts";

Deno.test("two clubs replay six localized questions and one unknown each after restart", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const path = dir + "/demo.sqlite";
    const first = await runDemo(path);
    const again = await runDemo(path);
    if (
      first.length !== 14 || JSON.stringify(first) !== JSON.stringify(again)
    ) throw Error("replay mismatch");
    for (const club of ["TEST-A", "TEST-B"]) {
      const jobs = again.filter((job) => job.clubId === club);
      const answers = jobs.filter((job) => !job.needsStaff);
      if (
        jobs.length !== 7 || answers.length !== 6 ||
        new Set(answers.map((job) => job.text)).size !== 6 ||
        answers.some((job) =>
          !job.text.includes(club === "TEST-A" ? "12:00" : "16:00") ||
          job.sources.length !== 1
        )
      ) throw Error("wrong schedule");
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
