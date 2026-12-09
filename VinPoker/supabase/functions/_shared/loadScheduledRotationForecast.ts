import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { loadRotationDemandSource } from "./rotationDemandSource.ts";
import { buildRotationSupply } from "./pickNextDealer.ts";
import {
  getFeatureTablePoolsByTableWithStatus,
  getReservedDealerIds,
} from "./featureTableGate.ts";
import { loadScheduledArrivalEligibility } from "./scheduledArrivalEligibility.ts";
import { solveScheduledRotationForecast } from "./scheduledRotationForecast.ts";
import { SWING_POLICY } from "./swingPolicy.ts";
import { computeSwingDuration } from "./computeSwingDuration.ts";

const unavailable = (): never => {
  throw new Error("scheduled_rotation_snapshot_unavailable");
};
/** Server-only read composition. Caller must check fresh actor/club/session before
 * and after. No reconcile, break-end, lock, persist, OT or notification worker.
 * Rechecks detect observed policy/demand drift, not an atomic DB snapshot. */
export async function loadScheduledRotationForecast(
  admin: SupabaseClient,
  clubId: string,
  nowMs: number,
) {
  try {
    if (!clubId || !Number.isFinite(nowMs)) return unavailable();
    const readConfig = async () => {
      const { data, error } = await admin.from("swing_config").select(
        "club_id,table_type,swing_duration_minutes,auto_adjust_duration,max_duration_minutes,break_duration_minutes,pre_announce_minutes,min_inter_swing_rest_minutes,tier_a_min_buyin,tier_b_min_buyin",
      )
        .eq("club_id", clubId).eq("table_type", "tournament").maybeSingle();
      if (
        error ||
        (data && (data.club_id !== clubId || data.table_type !== "tournament"))
      ) return unavailable();
      const number = (
        key: keyof NonNullable<typeof data>,
        fallback: number,
      ) => {
        const value = data?.[key] ?? fallback;
        return typeof value === "number" && Number.isFinite(value) && value >= 0
          ? value
          : unavailable();
      };
      const autoAdjustDuration = data?.auto_adjust_duration ?? false;
      if (typeof autoAdjustDuration !== "boolean") return unavailable();
      const config = {
        autoAdjustDuration,
        maxDuration: number("max_duration_minutes", 60),
        swingDurationMinutes: Math.max(
          SWING_POLICY.defaults.swingDurationMinutes,
          number(
            "swing_duration_minutes",
            SWING_POLICY.defaults.swingDurationMinutes,
          ),
        ),
        breakMinutes: number(
          "break_duration_minutes",
          SWING_POLICY.defaults.breakDurationMinutes,
        ),
        preAnnounceMinutes: Math.max(
          3,
          number(
            "pre_announce_minutes",
            SWING_POLICY.defaults.preAnnounceMinutes,
          ),
        ),
        restMinutes: Math.max(
          SWING_POLICY.rest.executeMinRestFloorMinutes,
          number(
            "min_inter_swing_rest_minutes",
            SWING_POLICY.rest.minInterSwingRestMinutes,
          ),
        ),
        tierAMinBuyin: number("tier_a_min_buyin", 10_000_000),
        tierBMinBuyin: number("tier_b_min_buyin", 3_000_000),
      };
      if (
        config.breakMinutes <= 0 || config.tierAMinBuyin < config.tierBMinBuyin
      ) return unavailable();
      // Pass 3 executes periodic swings with this helper. Ready/empty-table
      // fills use a different per-table override route and cannot supply the
      // duration for these projected rounds. The forecast must also refuse an
      // unverified dynamic read rather than presenting a fixed fallback as fact.
      const duration = await computeSwingDuration({
        rpc: async (name: string, args: Record<string, unknown>) => {
          const result = await admin.rpc(name, args);
          if (result.error || !Number.isSafeInteger(result.data) || result.data <= 0) return unavailable();
          return result;
        },
      }, clubId, {
        swing_duration_minutes: config.swingDurationMinutes,
        auto_adjust_duration: config.autoAdjustDuration,
        // Current computeSwingDuration reads only the fixed duration/auto flag
        // or the dynamic RPC. Keep the executor's default for its unused bound;
        // `min_duration` is not a column in the canonical swing_config catalog.
        min_duration: data ? 30 : 15,
        max_duration: config.maxDuration,
      });
      if (!Number.isSafeInteger(duration.durationMinutes) || duration.durationMinutes <= 0) return unavailable();
      return { ...config, configuredSwingDurationMinutes: config.swingDurationMinutes, swingDurationMinutes: duration.durationMinutes };
    };
    const config = await readConfig();
    const demand = await loadRotationDemandSource(admin, clubId, config);
    const tableIds = demand.demands.map((d) => d.tableId);
    const readGates = async () => {
      const pools = await getFeatureTablePoolsByTableWithStatus(
        admin,
        tableIds,
        { requireComplete: true },
      );
      if (pools.status !== "ok") return unavailable();
      const reserved = await getReservedDealerIds(admin, {
        requireComplete: true,
      });
      return { pools: pools.pools, reserved };
    };
    const gates = await readGates();
    const excluded = new Set(
      demand.demands.flatMap(
        (d) => [
          d.outAttendanceId,
          ...(d.lockedInAttendanceId ? [d.lockedInAttendanceId] : []),
        ],
      ),
    );
    const supply = await buildRotationSupply(admin, clubId, {
      excludeAttendanceIds: excluded,
      minInterSwingRestMinutes: config.restMinutes,
      clubBreakDurationMinutes: config.breakMinutes,
      persistSoftCapWarnings: false,
    });
    if (supply.status !== "ok") return unavailable();
    const arrivals = await loadScheduledArrivalEligibility(
      admin,
      clubId,
      nowMs,
      supply.avgBreakRatio,
    );
    const candidates = supply.supply.map((s) => {
      if (typeof s.score !== "number" || !Number.isFinite(s.score)) {
        return unavailable();
      }
      return {
        attendanceId: s.id,
        dealerId: s.dealer_id,
        fullName: s.full_name,
        tier: s.tier,
        skills: s.skills,
        prevSessionMinutes: s.prev_session_minutes,
        eligibleAtMs: s.eligible_at_ms,
        score: s.score,
      };
    });
    const forecast = solveScheduledRotationForecast({
      clubId,
      tables: demand.demands.map((d) => ({
        ...d,
        poolDealerIds: gates.pools.has(d.tableId)
          ? [...gates.pools.get(d.tableId)!]
          : null,
      })),
      currentCandidates: candidates,
      checkedInDealerIds: arrivals.checkedInScheduledDealerIds,
      arrivals: arrivals.arrivals,
    }, {
      nowMs,
      announceLeadMs: 3 * 60_000,
      preAnnounceMs: config.preAnnounceMinutes * 60_000,
      restMs: config.restMinutes * 60_000,
      forecastSlots: 2,
      reservedDealerIds: [...gates.reserved],
      solverVersion: "rotation-v1",
    });
    const finalGates = await readGates();
    const gateKey = (g: typeof gates) =>
      JSON.stringify({
        pools: [...g.pools].map(([id, ids]) => [id, [...ids].sort()]).sort((
          a,
          b,
        ) => String(a[0]).localeCompare(String(b[0]))),
        reserved: [...g.reserved].sort(),
      });
    if (
      JSON.stringify(config) !== JSON.stringify(await readConfig()) ||
      gateKey(gates) !== gateKey(finalGates)
    ) return unavailable();
    const finalDemand = await loadRotationDemandSource(admin, clubId, config);
    const demandKey = (d: typeof demand) =>
      JSON.stringify({
        demands: [...d.demands].sort((a, b) =>
          a.tableId.localeCompare(b.tableId)
        ),
        vacancies: [...d.unassignedTables].sort((a, b) =>
          a.id.localeCompare(b.id)
        ),
      });
    if (demandKey(demand) !== demandKey(finalDemand)) return unavailable();
    return {
      clubId,
      forecast,
      tableNames: Object.fromEntries([
        ...demand.demands.map((d) => [d.tableId, d.tableName]),
        ...demand.unassignedTables.map((t) => [t.id, t.table_name]),
      ]),
      scheduledArrivals: arrivals.arrivals.map((a) => ({
        assignmentId: a.assignmentId,
        dealerId: a.dealerId,
        fullName: a.fullName,
        startAtMs: a.startAtMs,
        endAtMs: a.endAtMs,
        state: a.state,
        late: a.late,
        eligibility: { state: a.eligibility.state },
      })),
      unassignedTables: demand.unassignedTables,
      attendanceNames: {
        ...demand.attendanceNames,
        ...Object.fromEntries(
          candidates.map((c) => [c.attendanceId, c.fullName]),
        ),
      },
      completedAtMs: Date.now(),
    };
  } catch {
    return unavailable();
  }
}
