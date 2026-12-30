import type { DealerOperationalTable } from "../_shared/dealerOperationalTables.ts";

/** Inventory absence means unverified/repair required, never permission to release. */
export function isExactOperationalAssignment(
  tables: DealerOperationalTable[],
  assignment: { table_id: string; table_session_id: string | null },
): boolean {
  return !!assignment.table_session_id && tables.some((table) =>
    table.id === assignment.table_id && table.table_session_id === assignment.table_session_id);
}

/** The normal look-ahead window must not shorten an emergency announcement. */
export function isEmergencyTimeReady(
  row: { is_emergency_pre_assign: boolean | null; swing_due_at: string | null },
  nowMs: number,
): boolean {
  return !row.is_emergency_pre_assign ||
    (row.swing_due_at !== null && Date.parse(row.swing_due_at) <= nowMs);
}
