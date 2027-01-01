import { z } from "zod";

const id = z.string().uuid();
const timestamp = z.string().datetime({ offset: true });
const snapshot = z.object({
  actor: id, club: id, dealer: id, observed: timestamp,
  rows: z.array(z.object({
    assignment_id: id, table_session_id: id, attendance_id: id, table_name: z.string(),
    dispatch_at: timestamp, acknowledged_at: timestamp.nullable(), incoming: z.boolean(),
  })),
  duty: z.object({
    kind: z.enum(["table", "rest", "meal"]), assignment: id.nullable(), attendance: id,
    started: timestamp, minutes: z.number().int().nonnegative(),
  }).nullable(),
});

export function readDutySnapshot(data: unknown, actor?: string, club?: string, dealer?: string) {
  const value = snapshot.parse(data);
  if (value.actor !== actor || value.club !== club || value.dealer !== dealer) {
    throw new Error("Invalid dealer duty scope");
  }
  const { rows, duty, observed } = value;
  if (duty) {
    const start = Date.parse(duty.started);
    const row = rows[0];
    const valid = duty.kind === "table"
      ? rows.length === 1 && row.assignment_id === duty.assignment && row.attendance_id === duty.attendance &&
        !row.incoming && row.acknowledged_at &&
        start === Math.max(Date.parse(row.dispatch_at), Date.parse(row.acknowledged_at))
      : rows.length === 0 && duty.assignment === null;
    if (!valid || !(start <= Date.parse(observed))) throw new Error("Invalid duty marker");
  }
  // Explicit projection keeps every field required under this app's non-strict null checking.
  return {
    rows: rows.map(({ assignment_id, attendance_id, table_session_id, table_name, dispatch_at, acknowledged_at, incoming }) =>
      ({ assignment_id, attendance_id, table_session_id, table_name, dispatch_at, acknowledged_at, incoming })),
    duty, observed,
  };
}
