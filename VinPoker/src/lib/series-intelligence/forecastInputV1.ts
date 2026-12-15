import { z } from "zod";
import type { SeriesEvent } from "./nativeData";
import type { ForecastOptions } from "./turnoutForecast";

const number = z.number().finite().nullable();
const eventSchema = z.object({
  event_id: z.string().min(1), event_name: z.string().nullable(), event_date: z.string().nullable(),
  buy_in: number, fee: number, serviceFeeAmount: number, gtd: number, prize_pool_actual: number,
  total_entries: number, unique_entries: number, reentries: number, capacity: number.optional(),
  outcome_available_at: z.string().nullable().optional(), source: z.enum(["native", "csv"]),
  clubId: z.string().min(1), missingFields: z.array(z.string()),
}).strict();

export const forecastInputSchemaV1 = z.object({
  version: z.literal("series-forecast-input-v1"),
  event: eventSchema,
  history: z.array(eventSchema),
  options: z.object({ calendarFeatures: z.boolean().optional(), censoring: z.boolean().optional() }).strict(),
}).strict();

/** Copy at issuance: later refreshes must never alter the saved input. No identity protocol changes. */
export function buildForecastInputPayloadV1(event: SeriesEvent, history: readonly SeriesEvent[], options: ForecastOptions) {
  const payload = forecastInputSchemaV1.parse({
    version: "series-forecast-input-v1",
    // These target outcomes are never engine inputs and must not be retained as prospective facts.
    event: { ...event, total_entries: null, unique_entries: null, reentries: null, prize_pool_actual: null, outcome_available_at: null },
    history,
    options,
  });
  // Zod parsing deep-copies objects and arrays; callers keep ownership of live data.
  return payload;
}
