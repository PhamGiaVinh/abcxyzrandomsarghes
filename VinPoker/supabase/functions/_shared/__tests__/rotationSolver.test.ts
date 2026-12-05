import { solveScheduledRotationForecast, type ScheduledDealerArrival } from "../scheduledRotationForecast.ts";
// Deterministic pure-function tests for solveRotationPlan (Forward Rotation Scheduler).
// HARD GATE: all cases must be green before any DB/edge integration goes live.
// Run: deno test supabase/functions/_shared/__tests__/rotationSolver.test.ts

import { solveRotationPlan } from "../rotationSolver.ts";
import type {
  RotationPlanCandidate,
  RotationPlanOptions,
  RotationPlanTable,
} from "../rotationTypes.ts";

const MIN = 60_000;
const NOW = 1_750_000_000_000; // fixed epoch — the solver never reads Date.now()

const OPTS: RotationPlanOptions = {
  nowMs: NOW,
  announceLeadMs: 3 * MIN,
  preAnnounceMs: 6 * MIN,
  restMs: 10 * MIN,
  forecastSlots: 0,
  solverVersion: "rotation-v1-test",
};

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
}
function assertEq<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`ASSERT FAILED: ${msg} — expected ${String(expected)}, got ${String(actual)}`);
  }
}

function mkTable(p: Partial<RotationPlanTable> & { tableId: string }): RotationPlanTable {
  return {
    tableName: p.tableId,
    assignmentId: `asg-${p.tableId}`,
    outAttendanceId: `out-${p.tableId}`,
    outDealerName: `Out ${p.tableId}`,
    outDealer: { dealerId: `dlr-out-${p.tableId}`, tier: "B", skills: [] },
    assignedAtMs: NOW - 30 * MIN,
    swingDueAtMs: NOW,
    swingDurationMs: 30 * MIN,
    requiredTier: null,
    tournamentId: null,
    tournamentName: null,
    gameTypes: [],
    ...p,
  };
}

function mkDealer(p: Partial<RotationPlanCandidate> & { attendanceId: string }): RotationPlanCandidate {
  return {
    dealerId: `dlr-${p.attendanceId}`,
    fullName: `Dealer ${p.attendanceId}`,
    tier: "B",
    skills: [],
    prevSessionMinutes: 0,
    eligibleAtMs: NOW - 20 * MIN, // fully rested by default
    score: 0,
    ...p,
  };
}

for (const count of [30, 40]) Deno.test(`${count} tables: actual forward solver assigns unique slot0 dealers with15minute rest`, () => {
  const tables = Array.from({ length: count }, (_, i) => mkTable({ tableId: `SCALE${i}`, assignedAtMs: NOW - (60 + i) * MIN }));
  const dealers = Array.from({ length: count }, (_, i) => mkDealer({ attendanceId: `RESTED${i}`, eligibleAtMs: NOW }));
  const plan = solveRotationPlan(tables, dealers, { ...OPTS, restMs: 15 * MIN, forecastSlots: 2 });
  const current = plan.rows.filter(r => r.slotIndex === 0);
  assertEq(current.length, count, "every table represented");
  assertEq(new Set(current.map(r => r.tableId)).size, count, "no repeated table");
  assertEq(new Set(current.map(r => r.inAttendanceId)).size, count, "no duplicate incoming dealer");
  for (const row of current) {
    assert(row.inAttendanceId !== null && !row.isShortage, "adequate rested supply must cover slot0");
    assert(row.plannedReliefAtMs >= NOW + 3 * MIN, "announce lead retained");
  }
});

Deno.test("1. 3 OT tables + 2 rested dealers → 2 longest-dealt CHỐT at now+3m, third honest shortage", () => {
  const tables = [
    mkTable({ tableId: "T3", assignedAtMs: NOW - 40 * MIN, swingDueAtMs: NOW - 5 * MIN }),
    mkTable({ tableId: "T1", assignedAtMs: NOW - 80 * MIN, swingDueAtMs: NOW - 13 * MIN }),
    mkTable({ tableId: "T2", assignedAtMs: NOW - 70 * MIN, swingDueAtMs: NOW - 8 * MIN }),
  ];
  const dealers = [mkDealer({ attendanceId: "d1" }), mkDealer({ attendanceId: "d2" })];

  const plan = solveRotationPlan(tables, dealers, OPTS);
  const bySlot0 = new Map(plan.rows.filter((r) => r.slotIndex === 0).map((r) => [r.tableId, r]));

  const t1 = bySlot0.get("T1")!;
  const t2 = bySlot0.get("T2")!;
  const t3 = bySlot0.get("T3")!;

  // R4: longest-dealt tables relieved first, at the 3-min emergency lead.
  assert(t1.inAttendanceId !== null, "T1 (longest dealt) must get a dealer");
  assert(t2.inAttendanceId !== null, "T2 (second longest) must get a dealer");
  assertEq(t1.plannedReliefAtMs, NOW + 3 * MIN, "T1 relief = now+3m");
  assertEq(t2.plannedReliefAtMs, NOW + 3 * MIN, "T2 relief = now+3m");
  assert(t1.isEmergency && t2.isEmergency, "overdue tables are emergency");

  // Shortage table: honest future relief = first out-dealer back from rest (+3m+10m+3m).
  assertEq(t3.inAttendanceId, null, "T3 has no dealer yet");
  assertEq(t3.isShortage, true, "T3 is shortage");
  assertEq(t3.plannedReliefAtMs, NOW + 16 * MIN, "T3 honest relief = now+3m relief +10m rest +3m announce");
});

Deno.test("2. dealer released 5 min ago → entry only after full rest (release+13m), never early despite OT", () => {
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW - 10 * MIN })]; // overdue 10m
  // Released 5 min ago → eligibleAt = release + 10m = now + 5m.
  const dealers = [mkDealer({ attendanceId: "d1", eligibleAtMs: NOW + 5 * MIN })];

  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;

  // entry = eligibleAt + 3m announce = now+8m → release-to-entry = 13m total (R2).
  assertEq(row.inAttendanceId, "d1", "dealer is planned (honestly, in the future)");
  assertEq(row.plannedReliefAtMs, NOW + 8 * MIN, "relief = eligibleAt + 3m, NOT now+3m");
  assertEq(row.isShortage, true, "later than ideal → flagged shortage");
});

Deno.test("3. rested dealer, table due in 1m → planned relief still >= now+3m (announce lead enforced)", () => {
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW + 1 * MIN })];
  const dealers = [mkDealer({ attendanceId: "d1", eligibleAtMs: NOW - 2 * MIN })];

  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;

  assert(row.plannedReliefAtMs >= NOW + 3 * MIN, "relief >= now+3m");
  assert(row.announceAtMs !== null, "announce scheduled");
  assert(
    row.plannedReliefAtMs - (row.announceAtMs as number) >= 3 * MIN,
    "announce→entry gap >= 3 min"
  );
  assertEq(row.isEmergency, false, "due in future → not emergency");
});

Deno.test("4. prev sessions 20/35/50 → shortest previous session called first (R3)", () => {
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW - 1 * MIN })];
  const dealers = [
    mkDealer({ attendanceId: "d50", prevSessionMinutes: 50 }),
    mkDealer({ attendanceId: "d20", prevSessionMinutes: 20 }),
    mkDealer({ attendanceId: "d35", prevSessionMinutes: 35 }),
  ];

  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, "d20", "20-min dealer wins");
});

Deno.test("5. high buy-in table prefers tier A; without A, B/C still staff it (flagged unmatched)", () => {
  const tableA = [mkTable({ tableId: "TH", swingDueAtMs: NOW - 1 * MIN, requiredTier: "A" })];

  // A available (longer prev session) vs C (shorter): tier fit outranks fairness on tiered tables.
  const withA = solveRotationPlan(
    tableA,
    [
      mkDealer({ attendanceId: "dA", tier: "A", prevSessionMinutes: 35 }),
      mkDealer({ attendanceId: "dC", tier: "C", prevSessionMinutes: 10 }),
    ],
    OPTS
  );
  const rowA = withA.rows.find((r) => r.tableId === "TH" && r.slotIndex === 0)!;
  assertEq(rowA.inAttendanceId, "dA", "tier A preferred on >10M table");
  assertEq(rowA.tierMatched, true, "tier matched");

  // No A in pool → closest tier still staffs the table (shortage flexibility).
  const withoutA = solveRotationPlan(
    tableA,
    [
      mkDealer({ attendanceId: "dB", tier: "B", prevSessionMinutes: 40 }),
      mkDealer({ attendanceId: "dC", tier: "C", prevSessionMinutes: 5 }),
    ],
    OPTS
  );
  const rowB = withoutA.rows.find((r) => r.tableId === "TH" && r.slotIndex === 0)!;
  assertEq(rowB.inAttendanceId, "dB", "B (adjacent) beats C (distant) when no A");
  assertEq(rowB.tierMatched, false, "flagged as tier-unmatched (penalty visible)");
});

Deno.test("6. no-show locked dealer excluded → replacement planned, swing_due_at input untouched", () => {
  const table = mkTable({ tableId: "T1", swingDueAtMs: NOW - 4 * MIN });
  const originalDue = table.swingDueAtMs;
  // Caller excluded the no-show dealer from candidates (planner re-plan after no_show).
  const dealers = [mkDealer({ attendanceId: "replacement", prevSessionMinutes: 15 })];

  const plan = solveRotationPlan([table], dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;

  assertEq(row.inAttendanceId, "replacement", "replacement locked in");
  assertEq(row.plannedReliefAtMs, NOW + 3 * MIN, "replacement at emergency 3-min lead");
  assertEq(table.swingDueAtMs, originalDue, "solver never mutates swing_due_at");
});

Deno.test("7. sticky CHỐT: locked table is skipped for slot 0 and its dealer is consumed from the pool", () => {
  const tables = [
    mkTable({
      tableId: "TL",
      swingDueAtMs: NOW + 2 * MIN,
      lockedInAttendanceId: "dLocked",
      lockedPlannedReliefAtMs: NOW + 5 * MIN,
    }),
    mkTable({ tableId: "T2", swingDueAtMs: NOW - 1 * MIN }),
  ];
  const dealers = [
    mkDealer({ attendanceId: "dLocked" }),
    mkDealer({ attendanceId: "dFree", prevSessionMinutes: 25 }),
  ];

  const plan = solveRotationPlan(tables, dealers, OPTS);
  const slot0 = plan.rows.filter((r) => r.slotIndex === 0);

  assert(!slot0.some((r) => r.tableId === "TL"), "locked table gets no new slot-0 row");
  assert(plan.lockedTableIds.includes("TL"), "locked table reported");
  const t2 = slot0.find((r) => r.tableId === "T2")!;
  assertEq(t2.inAttendanceId, "dFree", "locked dealer not reused for another table");
});

Deno.test("8. forecast slots are emitted and never carry an assignmentId (predicted-never-locks contract)", () => {
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW + 5 * MIN })];
  const dealers = [
    mkDealer({ attendanceId: "d1", prevSessionMinutes: 10 }),
    mkDealer({ attendanceId: "d2", prevSessionMinutes: 20 }),
  ];

  const plan = solveRotationPlan(tables, dealers, { ...OPTS, forecastSlots: 2 });
  const slots = plan.rows.filter((r) => r.tableId === "T1").map((r) => r.slotIndex).sort();
  assertEq(JSON.stringify(slots), JSON.stringify([0, 1, 2]), "slots 0..2 emitted");
  for (const r of plan.rows.filter((x) => x.slotIndex > 0)) {
    assertEq(r.assignmentId, null, `forecast slot ${r.slotIndex} carries no assignmentId`);
  }
});

Deno.test("9. game-type table + generalist dealers (empty skills) → matched, NOT false shortage", () => {
  // Regression guard: every active table carries a default game_type ("NLH")
  // and clubs that don't track dealer skills leave skills empty. A generalist
  // must still be picked — skills are an additive specialty whitelist, never a
  // hard requirement. Bug symptom: 100% shortage on every tick.
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW - 5 * MIN, gameTypes: ["NLH"] })];
  const dealers = [mkDealer({ attendanceId: "gen", skills: [] })];

  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, "gen", "generalist dealer is matched to a game-typed table");
  assertEq(row.isShortage, false, "no false shortage when a generalist is available");

  // Specialty constraint preserved: a dealer who HAS skills but matches none
  // of the table's game types is still excluded (→ honest shortage).
  const specialistOnly = solveRotationPlan(
    [mkTable({ tableId: "T2", swingDueAtMs: NOW - 5 * MIN, gameTypes: ["PLO"] })],
    [mkDealer({ attendanceId: "nlhOnly", skills: ["NLH"] })],
    OPTS
  );
  const r2 = specialistOnly.rows.find((r) => r.tableId === "T2" && r.slotIndex === 0)!;
  assertEq(r2.inAttendanceId, null, "specialist with non-matching skill is excluded");
  assertEq(r2.isShortage, true, "PLO table with only an NLH-skilled dealer → shortage");
});

Deno.test("10. shortage relief estimate never sourced from a skill-incapable dealer (phantom supply)", () => {
  // Regression guard: the shortage branch's futureSupply must apply the same
  // skillsMatch as the eligible filter. A resting NLH-only dealer must not
  // become the relief promise for a PLO table — skill-incapable supply has to
  // produce the SAME estimate as no supply at all (idealReliefMs fallback).
  const ploTable = () => mkTable({ tableId: "T1", swingDueAtMs: NOW - 5 * MIN, gameTypes: ["PLO"] });
  const restingMismatch = mkDealer({
    attendanceId: "nlhOnly",
    skills: ["NLH"],
    eligibleAtMs: NOW + 20 * MIN, // resting — phantom would promise relief at +23m
  });

  const withMismatch = solveRotationPlan([ploTable()], [restingMismatch], OPTS);
  const withNoSupply = solveRotationPlan([ploTable()], [], OPTS);
  const rowMismatch = withMismatch.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  const rowEmpty = withNoSupply.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;

  assertEq(rowMismatch.isShortage, true, "still an honest shortage");
  assertEq(rowMismatch.inAttendanceId, null, "incapable dealer never planned in");
  assertEq(
    rowMismatch.plannedReliefAtMs,
    rowEmpty.plannedReliefAtMs,
    "skill-incapable supply must yield the same relief estimate as no supply (no phantom promise)"
  );
  assert(
    rowMismatch.plannedReliefAtMs !== NOW + 23 * MIN,
    "relief must not anchor to the incapable dealer's rest completion (+20m rest +3m lead)"
  );
});

// ── Patch 5c — feature/final pool gate in the proactive planner ──────────────
// Mirrors the SQL trigger _assert_dealer_allowed_for_table: a special table
// (poolDealerIds non-null) may be relieved ONLY by a pool dealer; a non-pool
// dealer must NEVER be planned in (it would later fail the seat trigger DT006 and
// strand the table — the exact pgv/Bàn 1 incident). dealerId convention = dlr-<att>.

Deno.test("PG-1: single-dealer pool (the seated dealer) → honest shortage, NEVER a non-pool substitute (pgv case)", () => {
  // Pool = [dlr-d1], but d1 is the SEATED dealer (out), so not in the available supply.
  // The only available dealer is non-pool d2 → must NOT be picked.
  const tables = [mkTable({ tableId: "T1", poolDealerIds: ["dlr-d1"], swingDueAtMs: NOW - 10 * MIN })];
  const dealers = [mkDealer({ attendanceId: "d2" })]; // dlr-d2, non-pool, rested+available
  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, null, "no non-pool dealer may relieve a special table");
  assertEq(row.isShortage, true, "single-available-pool-member table is an honest shortage (keep-seat)");
});

Deno.test("PG-2: relief comes from the 2nd POOL dealer, never the higher non-pool dealer", () => {
  // Pool = [d1, d2]; d2 available (pool) + d3 available (non-pool, higher score).
  const tables = [mkTable({ tableId: "T1", poolDealerIds: ["dlr-d1", "dlr-d2"], swingDueAtMs: NOW - 10 * MIN })];
  const dealers = [
    mkDealer({ attendanceId: "d3", score: 999 }), // non-pool, best score — must be ignored
    mkDealer({ attendanceId: "d2", score: 0 }),   // pool member
  ];
  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, "d2", "only the pool dealer is eligible (non-pool d3 excluded despite higher score)");
});

Deno.test("PG-3: ungated table (poolDealerIds null) keeps today's behavior — any dealer eligible", () => {
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW - 10 * MIN })]; // no poolDealerIds → ungated
  const dealers = [mkDealer({ attendanceId: "d3" })]; // non-pool but table isn't special
  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, "d3", "ungated table planned normally");
});

Deno.test("PG-4: empty pool (special table, no members) → shortage, never a non-pool substitute", () => {
  const tables = [mkTable({ tableId: "T1", poolDealerIds: [], swingDueAtMs: NOW - 10 * MIN })];
  const dealers = [mkDealer({ attendanceId: "d2" }), mkDealer({ attendanceId: "d3" })];
  const plan = solveRotationPlan(tables, dealers, OPTS);
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, null, "empty-pool special table never substitutes a non-pool dealer");
  assertEq(row.isShortage, true, "empty-pool special table is an honest shortage");
});

// ── Patch 5d — reserved pool dealers are EXCLUSIVE to their special table ─────
// A dealer in any feature/final pool (reservedDealerIds) must never be planned onto a
// NORMAL table, so the in-pool A↔B rotation can't leak. dealerId convention = dlr-<att>.

Deno.test("PG-5: a reserved pool dealer is EXCLUDED from a normal table", () => {
  const tables = [mkTable({ tableId: "T1", swingDueAtMs: NOW - 10 * MIN })]; // normal (ungated)
  const dealers = [
    mkDealer({ attendanceId: "dR", score: 999 }), // reserved (dlr-dR) — highest score, must be skipped
    mkDealer({ attendanceId: "dN", score: 0 }),   // not reserved
  ];
  const plan = solveRotationPlan(tables, dealers, { ...OPTS, reservedDealerIds: ["dlr-dR"] });
  const row = plan.rows.find((r) => r.tableId === "T1" && r.slotIndex === 0)!;
  assertEq(row.inAttendanceId, "dN", "normal table must NOT take a reserved feature/final dealer (even higher-scored)");
});

Deno.test("PG-6: reserved dealer only goes to its OWN special table; the normal table gets a non-reserved dealer", () => {
  const tables = [
    // special X (pool A,B) — more overdue so it's planned first
    mkTable({ tableId: "X", poolDealerIds: ["dlr-A", "dlr-B"], assignedAtMs: NOW - 80 * MIN, swingDueAtMs: NOW - 20 * MIN }),
    // normal Y
    mkTable({ tableId: "Y", assignedAtMs: NOW - 50 * MIN, swingDueAtMs: NOW - 8 * MIN }),
  ];
  const dealers = [
    mkDealer({ attendanceId: "A" }), // reserved to X
    mkDealer({ attendanceId: "B" }), // reserved to X
    mkDealer({ attendanceId: "C" }), // free
  ];
  const plan = solveRotationPlan(tables, dealers, { ...OPTS, reservedDealerIds: ["dlr-A", "dlr-B"] });
  const x = plan.rows.find((r) => r.tableId === "X" && r.slotIndex === 0)!;
  const y = plan.rows.find((r) => r.tableId === "Y" && r.slotIndex === 0)!;
  assert(x.inAttendanceId === "A" || x.inAttendanceId === "B", "special table X must be relieved by one of its pool dealers");
  assertEq(y.inAttendanceId, "C", "normal table Y must get the non-reserved dealer, never A/B");
});

Deno.test("a shortage keeps the original dealing session overdue in every forecast round", () => {
  const table = mkTable({
    tableId: "STUCK",
    assignedAtMs: NOW - 80 * MIN,
    swingDueAtMs: NOW - 20 * MIN,
  });
  const original = JSON.stringify(table);
  const plan = solveRotationPlan([table], [], { ...OPTS, restMs: 15 * MIN, forecastSlots: 2 });
  assertEq(plan.rows.length, 3, "all forecast slots reported");
  for (const row of plan.rows) {
    assertEq(row.outAttendanceId, table.outAttendanceId, "same dealer is still working");
    assertEq(row.inAttendanceId, null, "no invented relief dealer");
    assertEq(row.isShortage, true, "shortage remains visible");
    assertEq(row.reason.needAtMs, NOW, "overdue need is not postponed by an imaginary replacement");
  }
  assertEq(JSON.stringify(table), original, "input timestamps stay immutable");
});

Deno.test("a stuck dealer keeps priority when another table releases future forecast supply", () => {
  const plan = solveRotationPlan([
    mkTable({ tableId: "FIRST", assignedAtMs: NOW - 90 * MIN, swingDueAtMs: NOW - 30 * MIN }),
    mkTable({ tableId: "STUCK", assignedAtMs: NOW - 80 * MIN, swingDueAtMs: NOW - 20 * MIN }),
  ], [mkDealer({ attendanceId: "spare" })], { ...OPTS, restMs: 15 * MIN, forecastSlots: 1 });
  const current = plan.rows.filter(row => row.slotIndex === 0);
  assertEq(current.find(row => row.tableId === "STUCK")?.inAttendanceId, null, "only one spare in reality");
  const forecast = plan.rows.filter(row => row.slotIndex === 1);
  assertEq(forecast[0].tableId, "STUCK", "unrelieved session stays the most urgent");
  assertEq(forecast[0].inAttendanceId, "out-FIRST", "future replacement comes from the relieved table");
  assert(forecast[0].plannedReliefAtMs >= NOW + 18 * MIN, "released dealer takes the full 15-minute rest");
});


Deno.test("forecast never leaks a released reserved dealer onto a normal table", () => {
  const tables = [
    mkTable({ tableId: "X", poolDealerIds: ["dlr-out-X", "dlr-B"], lockedInAttendanceId: "B", lockedPlannedReliefAtMs: NOW + 3 * MIN }),
    mkTable({ tableId: "Y" }),
  ];
  const plan = solveRotationPlan(tables, [mkDealer({ attendanceId: "B" })],
    { ...OPTS, restMs: 15 * MIN, forecastSlots: 2, reservedDealerIds: ["dlr-out-X", "dlr-B"] });
  assert(plan.rows.filter(r => r.tableId === "Y").every(r => r.inAttendanceId !== "out-X" && r.inAttendanceId !== "B"),
    "reserved pool identity must survive simulated rest and every forecast round");
});

Deno.test("forecast does not turn an outgoing specialist into an eligible generalist", () => {
  const table = mkTable({ tableId: "PLO", gameTypes: ["PLO"], outDealer: { dealerId: "nlh-only", tier: "A", skills: ["NLH"] } });
  const plan = solveRotationPlan([table], [mkDealer({ attendanceId: "P", skills: ["PLO"] })],
    { ...OPTS, restMs: 15 * MIN, forecastSlots: 1 });
  assertEq(plan.rows.find(r => r.slotIndex === 1)!.inAttendanceId, null, "NLH-only outgoing dealer cannot relieve a PLO table");
});

Deno.test("forecast preserves the verified outgoing dealer tier", () => {
  const table = mkTable({ tableId: "A", requiredTier: "A", outDealer: { dealerId: "qualified-A", tier: "A", skills: [] } });
  const plan = solveRotationPlan([table], [mkDealer({ attendanceId: "P", tier: "A" })],
    { ...OPTS, restMs: 15 * MIN, forecastSlots: 1 });
  const forecast = plan.rows.find(r => r.slotIndex === 1)!;
  assertEq(forecast.inAttendanceId, "out-A", "verified outgoing dealer returns after rest");
  assertEq(forecast.tierMatched, true, "tier A must not become fabricated tier B");
});

Deno.test("forecast does not invent qualifications for an unknown outgoing dealer", () => {
  const plan = solveRotationPlan([mkTable({ tableId: "UNKNOWN", outDealer: undefined })], [mkDealer({ attendanceId: "P" })],
    { ...OPTS, restMs: 15 * MIN, forecastSlots: 1 });
  assertEq(plan.rows.find(r => r.slotIndex === 1)!.inAttendanceId, null, "missing qualification snapshot remains unknown supply");
});

Deno.test("forecast keeps a qualified dealer in its own special pool after rest", () => {
  const table = mkTable({ tableId: "X", poolDealerIds: ["dlr-out-X", "dlr-B"], outDealer: { dealerId: "dlr-out-X", tier: "A", skills: ["PLO"] }, gameTypes: ["PLO"], requiredTier: "A" });
  const plan = solveRotationPlan([table], [mkDealer({ attendanceId: "B", tier: "A", skills: ["PLO"] })],
    { ...OPTS, restMs: 15 * MIN, forecastSlots: 2, reservedDealerIds: ["dlr-out-X", "dlr-B"] });
  assertEq(plan.rows.find(r => r.slotIndex === 1)!.inAttendanceId, "out-X", "qualified outgoing dealer may return to its own pool");
  assertEq(plan.rows.find(r => r.slotIndex === 2)!.inAttendanceId, "B", "incoming dealer keeps its real identity on later re-entry");
  assert(plan.rows.every(r => r.tierMatched), "verified tier survives multiple rotations");
});


Deno.test("availability window never promises relief after the scheduled stint can finish", () => {
  const candidate = mkDealer({ attendanceId: "scheduled", eligibleAtMs: NOW, availableUntilMs: NOW + 32 * MIN });
  const plan = solveRotationPlan([mkTable({ tableId: "T", swingDurationMs: 30 * MIN })], [candidate], OPTS);
  assertEq(plan.rows[0].inAttendanceId, null, "3-minute announce plus 30-minute stint cannot fit a 32-minute window");
});

Deno.test("availability window accepts a stint ending exactly at the boundary", () => {
  const candidate = mkDealer({ attendanceId: "scheduled", eligibleAtMs: NOW, availableUntilMs: NOW + 33 * MIN });
  const plan = solveRotationPlan([mkTable({ tableId: "T", swingDurationMs: 30 * MIN })], [candidate], OPTS);
  assertEq(plan.rows[0].inAttendanceId, "scheduled", "an exact-boundary full stint fits");
});

Deno.test("availability window survives the incoming dealer's simulated rest", () => {
  const table = mkTable({ tableId: "T", swingDurationMs: 30 * MIN });
  const candidate = mkDealer({ attendanceId: "scheduled", eligibleAtMs: NOW, availableUntilMs: NOW + 40 * MIN });
  const plan = solveRotationPlan([table], [candidate], { ...OPTS, restMs: 15 * MIN, forecastSlots: 2 });
  assertEq(plan.rows.find(r => r.slotIndex === 0)!.inAttendanceId, "scheduled", "first stint fits");
  assertEq(plan.rows.find(r => r.slotIndex === 1)!.inAttendanceId, "out-T", "real outgoing dealer relieves after rest");
  assertEq(plan.rows.find(r => r.slotIndex === 2)!.inAttendanceId, null, "scheduled dealer cannot return after its availability ended");
});

Deno.test("availability window also considers a later table need", () => {
  const candidate = mkDealer({ attendanceId: "scheduled", eligibleAtMs: NOW, availableUntilMs: NOW + 35 * MIN });
  const plan = solveRotationPlan([mkTable({ tableId: "T", swingDueAtMs: NOW + 10 * MIN, swingDurationMs: 30 * MIN })], [candidate], OPTS);
  assertEq(plan.rows[0].inAttendanceId, null, "a candidate window must fit need-time plus the whole stint");
});

// Conditional-arrival contract exercises the real solver, including availability bounds.
const ARRIVAL_NOW = Date.parse("2026-12-05T04:00:00Z");
const arrivalOptions: RotationPlanOptions = { nowMs: ARRIVAL_NOW, announceLeadMs: 3 * MIN, preAnnounceMs: 6 * MIN,
  restMs: 15 * MIN, forecastSlots: 2, solverVersion: "conditional-test" };
const table: RotationPlanTable = { tableId: "T", tableName: "T", assignmentId: "actual-assignment",
  outAttendanceId: "actual-out", outDealerName: "Current dealer", outDealer: { dealerId: "current", tier: "B", skills: [] },
  assignedAtMs: ARRIVAL_NOW - 60 * MIN, swingDueAtMs: ARRIVAL_NOW, swingDurationMs: 30 * MIN,
  requiredTier: "B", tournamentId: "tour", tournamentName: "TEST", gameTypes: [] };
const arrival = (extra: Partial<ScheduledDealerArrival> = {}): ScheduledDealerArrival => ({
  assignmentId: "shift-a", clubId: "club", dealerId: "future", fullName: "Future dealer", tier: "B", skills: [],
  startAtMs: ARRIVAL_NOW + 5 * MIN, endAtMs: ARRIVAL_NOW + 90 * MIN, state: "confirmed", arrivalAtMs: null, late: false,
  eligibility: { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW, previousSessionMinutes: 0, score: 0 }, ...extra,
});
const run = (arrivals: ScheduledDealerArrival[], checkedInDealerIds: string[] = [], tables = [table]) =>
  solveScheduledRotationForecast({ clubId: "club", tables, currentCandidates: [], checkedInDealerIds, arrivals }, arrivalOptions);
const eq = (actual: unknown, expected: unknown) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); };
const throws = (fn: () => unknown) => { let caught = false; try { fn(); } catch { caught = true; } if (!caught) throw Error("expected unavailable snapshot, not a fabricated empty forecast"); };

Deno.test("scheduled arrival is conditional and leaves actual baseline supply unchanged", () => {
  const result = run([arrival()]);
  eq(result.executable, false);
  eq(result.baselineRows[0].incoming, null);
  eq(result.ifArrivalsOnTimeRows[0].incoming, { kind: "scheduled_arrival", dealerId: "future", scheduleAssignmentId: "shift-a", expectedArrivalAtMs: ARRIVAL_NOW + 5 * MIN, requiresCheckIn: true });
  eq(result.ifArrivalsOnTimeRows[0].plannedReliefAtMs, ARRIVAL_NOW + 9 * MIN);
  eq(JSON.stringify(result).includes("planned-arrival:"), false);
  eq("assignmentId" in result.ifArrivalsOnTimeRows[0], false);
});
Deno.test("late, no-show and arrived-but-waiting shifts never become ready attendance", () => {
  for (const row of [arrival({ startAtMs: ARRIVAL_NOW - MIN }), arrival({ late: true }), arrival({ state: "checked_in", arrivalAtMs: ARRIVAL_NOW - MIN })]) {
    const result = run([row]);
    eq(result.ifArrivalsOnTimeRows[0].incoming, null);
    eq(result.excluded.length, 1);
  }
});
Deno.test("a checked-in dealer is never added again as a scheduled arrival", () => {
  const result = run([arrival()], ["future"]);
  eq(result.ifArrivalsOnTimeRows[0].incoming, null);
  eq(result.excluded[0].reason, "already_checked_in");
});
Deno.test("a short published shift cannot promise a full dealing stint", () => {
  const result = run([arrival({ endAtMs: ARRIVAL_NOW + 38 * MIN })]);
  eq(result.ifArrivalsOnTimeRows[0].incoming, null);
  eq(result.ifArrivalsOnTimeRows[0].plannedReliefAtMs, null);
});
Deno.test("scheduled skills and special-table reservations are enforced", () => {
  const special = { ...table, poolDealerIds: ["pool-only"], gameTypes: ["PLO"] };
  eq(run([arrival({ skills: ["PLO"] })], [], [special]).ifArrivalsOnTimeRows[0].incoming, null);
  eq(run([arrival({ dealerId: "pool-only", skills: ["NLH"] })], [], [special]).ifArrivalsOnTimeRows[0].incoming, null);
  const result = run([arrival({ dealerId: "pool-only", skills: ["PLO"] })], [], [special]);
  eq(result.ifArrivalsOnTimeRows[0].incoming?.kind, "scheduled_arrival");
});
Deno.test("multiple future windows do not manufacture two copies of one dealer", () => {
  const result = run([arrival(), arrival({ assignmentId: "shift-b", startAtMs: ARRIVAL_NOW + 10 * MIN })]);
  eq(result.ifArrivalsOnTimeRows[0].incoming, null);
  eq(result.partial, true);
  eq(result.excluded.map(row => row.reason), ["multiple_schedule_windows", "multiple_schedule_windows"]);
});
Deno.test("malformed or cross-club schedule data is unavailable, not an empty schedule", () => {
  for (const row of [arrival({ clubId: "other" }), arrival({ endAtMs: NaN }), arrival({ endAtMs: ARRIVAL_NOW }), arrival({ fullName: "" })]) throws(() => run([row]));
});
Deno.test("forecast does not mutate its server snapshot or scheduling options", () => {
  const arrivals = [arrival()], before = JSON.stringify({ arrivals, arrivalOptions, table });
  run(arrivals);
  eq(JSON.stringify({ arrivals, arrivalOptions, table }), before);
});

Deno.test("unknown future eligibility is partial evidence, never a ready first-session dealer", () => {
  const result = run([arrival({ eligibility: { state: "unavailable" } })]);
  eq(result.ifArrivalsOnTimeRows[0].incoming, null);
  eq(result.excluded[0].reason, "eligibility_unavailable");
  eq(result.partial, true);
});
Deno.test("a canonical fatigue or eligibility block excludes a planned arrival", () => {
  const result = run([arrival({ eligibility: { state: "blocked" } })]);
  eq(result.ifArrivalsOnTimeRows[0].incoming, null);
  eq(result.excluded[0].reason, "eligibility_blocked");
  eq(result.partial, false);
});
Deno.test("a returner waits for verified rest eligibility after its arrival", () => {
  const result = run([arrival({ eligibility: { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW + 20 * MIN, previousSessionMinutes: 90, score: 10 } })]);
  eq(result.ifArrivalsOnTimeRows[0].plannedReliefAtMs, ARRIVAL_NOW + 23 * MIN);
});
Deno.test("verified prior sessions keep the solver fairness order for arrivals", () => {
  const result = run([
    arrival({ eligibility: { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW, previousSessionMinutes: 120, score: 100 } }),
    arrival({ assignmentId: "shift-b", dealerId: "future-b", eligibility: { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW, previousSessionMinutes: 30, score: 0 } }),
  ]);
  const incoming = result.ifArrivalsOnTimeRows[0].incoming;
  eq(incoming?.kind === "scheduled_arrival" ? incoming.scheduleAssignmentId : null, "shift-b");
});
Deno.test("verified health scores remain the arrival tie-break after fairness", () => {
  const result = run([
    arrival(),
    arrival({ assignmentId: "shift-b", dealerId: "future-b", eligibility: { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW, previousSessionMinutes: 0, score: 100 } }),
  ]);
  const incoming = result.ifArrivalsOnTimeRows[0].incoming;
  eq(incoming?.kind === "scheduled_arrival" ? incoming.scheduleAssignmentId : null, "shift-b");
});
Deno.test("invalid future eligibility does not become fabricated zero values", () => {
  for (const proof of [undefined,
    { state: "eligible_at", eligibleAtMs: NaN, previousSessionMinutes: 0, score: 0 },
    { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW, previousSessionMinutes: -1, score: 0 },
    { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW, previousSessionMinutes: 0, score: NaN },
  ]) throws(() => run([arrival({ eligibility: proof as ScheduledDealerArrival["eligibility"] })]));
});
Deno.test("verified rest eligibility must still leave room for the whole stint", () => {
  const result = run([arrival({ endAtMs: ARRIVAL_NOW + 45 * MIN,
    eligibility: { state: "eligible_at", eligibleAtMs: ARRIVAL_NOW + 20 * MIN, previousSessionMinutes: 90, score: 0 } })]);
  eq(result.ifArrivalsOnTimeRows[0].incoming, null);
  eq(result.ifArrivalsOnTimeRows[0].plannedReliefAtMs, null);
});
