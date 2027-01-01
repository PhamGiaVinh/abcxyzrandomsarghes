import { answerPublic, type Article } from "./publicKnowledge.ts";
import { verifySchedule } from "./schedule.ts";
const start = "2026-12-28T05:00:00Z";
const now = Date.parse(start) - 1000;
const row = {
  id: "T",
  club_id: "A",
  start_time: start,
  status: "scheduled",
  deleted_at: null,
};
const article: Article = {
  id: "a",
  version: 1,
  clubId: "A",
  locale: "vi",
  topic: "schedule",
  visibility: "public",
  approvedAt: 1,
  validFrom: 1,
  validUntil: now + 5000,
  questions: ["Giờ?"],
  answer: "12:00",
  schedule: { id: "T", startTime: start },
};
const input = {
  articles: [article],
  text: "Giờ?",
  clubId: "A",
  locale: "vi",
  now,
};
const answer = await answerPublic(input);
Deno.test("a selected FAQ must still be public, approved and current at enqueue", async () => {
  const price: Article = {
    ...article, topic: "room", questions: ["Giá phòng?"], answer: "900 TEST", schedule: undefined,
  };
  const selected = await answerPublic({ ...input, articles: [price], text: price.questions[0] });
  if (selected.text !== price.answer) throw Error("missing first read");
  for (const articles of [
    [{ ...price, visibility: "staff" as const }],
    [{ ...price, approvedAt: null }],
    [{ ...price, approvedAt: now + 1 }],
    [{ ...price, validFrom: now + 1 }],
    [{ ...price, validUntil: NaN }],
    [price, { ...price, version: 2, answer: "950 TEST" }],
    [price, { ...price, version: 2, validUntil: now }],
  ]) {
    const result = await verifySchedule({ ...input, articles }, selected);
    if (!result.needsStaff || result.sources.length || result.text.includes("TEST")) {
      throw Error("stale price retained");
    }
  }
  const draft = { ...price, version: 2, approvedAt: null };
  const current = await verifySchedule({ ...input, articles: [price, draft] }, selected);
  if (current.text !== price.answer || current.needsStaff) throw Error("draft hid approved price");
});

Deno.test("independent FAQ recheck keeps only original, still-approved versions in order", async () => {
  const rows = ["room", "menu", "policy"].map((topic, i): Article => ({
    ...article, id: topic, topic: topic as Article["topic"], schedule: undefined,
    questions: [["Phòng", "Món", "Quy định"][i]], answer: ["900 TEST", "Cơm chay", "Xin phép"][i],
  }));
  const selected = await answerPublic({ ...input, articles: rows, text: "Phòng, Món và Quy định" });
  const [room, menu, policy] = rows;
  for (const change of [
    { version: 2, answer: "950 TEST" }, { validUntil: now }, { approvedAt: null },
    { clubId: "B" }, { locale: "en" }, { visibility: "staff" as const },
  ]) {
    const result = await verifySchedule({ ...input, articles: [policy, { ...room, ...change }, menu] }, selected);
    if (!result.needsStaff || !result.text.startsWith("Cơm chay\n\nXin phép\n\n") ||
      result.text.includes("TEST") || result.sources.map(s => s.id).join() !== "menu,policy")
      throw Error("partial answer or attribution");
  }
  const ranked = await answerPublic({ ...input, articles: rows, text: "Khác",
    select: () => Promise.resolve({ indexes: [0, 1], needsStaff: false }) });
  const mixed = await answerPublic({ ...input, articles: [article, menu], text: "Giờ? Món?" });
  for (const proposal of [ranked, mixed]) {
    if (proposal.sources.length !== 2) throw Error("missing selection");
    const result = await verifySchedule({ ...input, articles: [menu] }, proposal);
    if (result.sources.length || !result.needsStaff) throw Error("dependent answer split");
  }
});

Deno.test("club scoped schedule accepts equivalent timestamps", async () => {
  const reply = await verifySchedule(input, answer, (club, id) => {
    if (club !== "A" || id !== "T") throw Error("scope");
    return Promise.resolve({ ...row, start_time: "2026-12-28T12:00:00+07:00" });
  });
  if (reply.text !== "12:00") throw Error("schedule missing");
});
Deno.test("Ops pre-start states retain the verified schedule", async () => {
  for (const status of ["upcoming", "registering"]) {
    const reply = await verifySchedule(input, answer, () =>
      Promise.resolve({ ...row, status })
    );
    if (reply.text !== "12:00") throw Error(status);
  }
});
Deno.test("missing, changed, cancelled, deleted, foreign and stale schedules require staff", async () => {
  for (
    const candidate of [
      null,
      { ...row, club_id: "B" },
      { ...row, id: "X" },
      { ...row, status: "cancelled" },
      { ...row, status: "live" },
      { ...row, status: "active" },
      { ...row, deleted_at: start },
      { ...row, start_time: "2026-12-28T06:00:00Z" },
    ]
  ) {
    const reply = await verifySchedule(
      input,
      answer,
      () => Promise.resolve(candidate),
    );
    if (
      !reply.needsStaff || reply.sources.length || reply.text.includes("12:00")
    ) throw Error("stale");
  }
  for (const time of [now + 1000, now + 5000]) {
    if (
      !(await verifySchedule(
        { ...input, now: time },
        answer,
        () => Promise.resolve(row),
      )).needsStaff
    ) throw Error("expired");
  }
  if (!(await verifySchedule(input, answer)).needsStaff) {
    throw Error("missing reader");
  }
});

import { tournamentReader } from "./tournamentReader.ts";
Deno.test("read only one club and scheduled tournament through PostgREST", async () => {
  const read = tournamentReader((path) => {
    const url = new URL(path, "http://localhost");
    const p = url.searchParams;
    if (
      url.pathname !== "/rest/v1/tournaments" || p.get("club_id") !== "eq.A" ||
      p.get("id") !== "eq.T" || p.get("deleted_at") !== "is.null" ||
      p.get("status") !== "in.(scheduled,upcoming,registering)" ||
      p.get("select") !== "id,club_id,start_time,status,deleted_at"
    ) throw Error("query scope");
    return Promise.resolve(Response.json([row]));
  });
  if ((await read("A", "T"))?.id !== "T") throw Error("missing event");
  for (
    const response of [
      Response.json([row, row]),
      Response.json([row], { status: 403 }),
      Response.json([]),
    ]
  ) {
    if (await tournamentReader(() => Promise.resolve(response))("A", "T")) {
      throw Error("unexpected event");
    }
  }
});
