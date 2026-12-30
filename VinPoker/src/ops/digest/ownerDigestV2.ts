import { z } from "zod";

// PostgreSQL can distinguish timestamps within a single JavaScript millisecond.
const fraction = (s:string) => (s.match(/\.(\d+)/)?.[1] ?? "").replace(/0+$/,"");
export function compareDigestTime(a:string,b:string) {
  const delta=Date.parse(a)-Date.parse(b);
  if (delta!==0) return delta;
  const x=fraction(a),y=fraction(b);
  return x===y ? 0 : x<y ? -1 : 1;
}

const id = z.string().regex(/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const version = z.string().max(64).regex(/^owner-daily-digest-v\d+\.\d+\.\d+$/);
const stamp = z.string().datetime({ offset: true });
const available = (min: number, max: number) =>
  z.object({ state: z.literal("AVAILABLE"), value: z.number().int().min(min).max(max) }).strict();
const count = available(0, 1e6);
const money = (min = 0) => z.union([
  available(min, 1e12),
  z.object({ state: z.literal("UNAVAILABLE"), value: z.null() }).strict(),
]);
const codes = (values: [string, ...string[]]) =>
  z.array(z.enum(values)).max(32).refine(list => new Set(list).size === list.length);

export const digestV2 = z.object({
  artifact_id: id, club_id: id, artifact_type: z.literal("OWNER_DAILY_DIGEST"),
  schema_version: z.literal(2), snapshot_version: z.number().int().positive().safe(),
  calculation_version: version, privacy_class: z.literal("NO_PII"),
  sensitivity: z.literal("CLUB_CONFIDENTIAL"), generation_mode: z.literal("DETERMINISTIC"),
  approval_status: z.literal("NOT_REQUIRED"), source_data_hash: hash, input_hash: hash,
  output_hash: hash, content_sha256: hash, source_as_of: stamp, generated_at: stamp, expires_at: stamp,
  content_payload: z.object({
    business_date: z.string().date(), calculation_version: version,
    effective_timezone: z.string().min(1).max(64), window_start_utc: stamp, window_end_utc: stamp,
    freshness_state: z.enum(["FRESH","PARTIAL"]), money_state: z.literal("PROVISIONAL"),
    metrics: z.object({
      registered_players: count, attendance_players: count, entries_count: count, staff_count: count,
      rake_paid_vnd: money(), service_fee_paid_vnd: money(), fnb_net_revenue_vnd: money(-1e12),
      payout_outstanding_vnd: money(), dealer_payroll_outstanding_vnd: money(),
    }).strict(),
    warning_codes: codes(["REGISTRATION_FEE_SPLIT_UNAVAILABLE","FNB_SOURCE_UNAVAILABLE",
      "PAYROLL_AMOUNT_UNAVAILABLE","PAYOUT_OUTSTANDING","ATTENDANCE_BELOW_REGISTRATION"]),
    action_codes: codes(["REVIEW_LEGACY_REGISTRATIONS","REVIEW_FNB_CONFIGURATION",
      "REVIEW_PAYROLL_DATA","REVIEW_PAYOUT_OUTSTANDING","REVIEW_ATTENDANCE_GAP"]),
  }).strict(),
}).strict().refine(a => {
  const p = a.content_payload;
  return p.calculation_version === a.calculation_version &&
    validClubDay(p.business_date, p.effective_timezone, p.window_start_utc, p.window_end_utc) &&
    compareDigestTime(p.window_end_utc,a.source_as_of) <= 0 &&
    compareDigestTime(a.source_as_of,a.generated_at) <= 0 &&
    compareDigestTime(a.generated_at,a.expires_at) < 0;
});

export function validClubDay(day: string, zone: string, start: string, end: string, generatedAt?: string) {
  try {
    const local = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, year:"numeric", month:"2-digit", day:"2-digit",
      hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23",
    });
    const atSix = (stamp: string, day: string) => {
      const instant = new Date(stamp);
      const fields = Object.fromEntries(local.formatToParts(instant).map(part => [part.type, part.value]));
      return [fields.year,fields.month,fields.day].join("-") === day &&
        [fields.hour,fields.minute,fields.second].join(":") === "06:00:00" && !fraction(stamp);
    };
    const next = new Date(Date.parse(day) + 86400000).toISOString().slice(0,10);
    if (!atSix(start, day) || !atSix(end, next)) return false;
    if (generatedAt === undefined) return true;
    const made = Object.fromEntries(local.formatToParts(new Date(generatedAt)).map(part => [part.type, part.value]));
    const date = [made.year, made.month, made.day].join("-");
    return Date.parse(generatedAt) >= Date.parse(end) && (date > next || (date === next && Number(made.hour) >= 7));
  } catch { return false; }
}
