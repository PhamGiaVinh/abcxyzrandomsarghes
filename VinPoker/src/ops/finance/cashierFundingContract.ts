import { z } from "zod";

const amount = z.number().nonnegative().refine(Number.isSafeInteger);
export const cashierFundingSummary = z.object({
  flow_scope: z.enum(["club_range", "shift"]),
  balance_scope: z.literal("club"),
  as_of: z.string().refine(value => Number.isFinite(Date.parse(value))),
  received_cash_in_period: amount,
  received_bank_in_period: amount,
  applied_in_period: amount,
  refunded_cash_in_period: amount,
  refunded_bank_in_period: amount,
  unapplied_cash_at_end: amount,
  unapplied_bank_at_end: amount,
  applied_at_end: amount,
  refunded_at_end: amount,
  net_applied_at_end: amount,
  paid_waiting_at_end: amount,
}).refine(value => value.applied_at_end - value.refunded_at_end === value.net_applied_at_end
  && value.paid_waiting_at_end <= value.net_applied_at_end);

export type CashierFundingSummaryData = z.infer<typeof cashierFundingSummary>;
