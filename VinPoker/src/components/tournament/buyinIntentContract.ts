import {z} from "zod";
const money = z.number().nonnegative().refine(Number.isSafeInteger);
export const buyinIntentReceipt = z.object({
  ok: z.literal(true), workflow: z.literal("v04_funding_v2"), intent_id: z.string().uuid(),
  club_id: z.string().uuid(), tournament_id: z.string().uuid(), player_id: z.string().uuid(),
  reference_code: z.string().regex(/^VINQ[0-9A-F]{12}$/), quote_hash: z.string().regex(/^[0-9a-f]{32}$/),
  quote: z.object({version:z.literal("v04-quote-v1"),buy_in:money,rake:money,service_fee:money,
    platform_fee:z.literal(0),maximum_total:money,discounted_total:money})
    .refine(q => q.buy_in > 0 && q.maximum_total === q.buy_in + q.rake + q.service_fee
      && q.discounted_total === q.buy_in + q.service_fee),
  status:z.enum(["open","funding","committed","needs_review","cancelled"]),
  expires_at:z.string().refine(v => Number.isFinite(Date.parse(v))),accepted:z.boolean(),
  received:money,applied:money,unallocated:money,returned_unallocated_amount:money,net_received:money,
  registration_id:z.string().uuid().nullable(),registration_status:z.string().nullable(),
  free_rake_awarded:z.boolean(),refund_status:z.string().nullable(),refunded_amount:money,net_applied:money,
  admission_state:z.enum(["not_committed","committed"]),
}).refine(v => v.received - v.applied - v.returned_unallocated_amount === v.unallocated
  && v.received - v.returned_unallocated_amount - v.refunded_amount === v.net_received
  && v.applied - v.refunded_amount === v.net_applied);

export type BuyinIntentReceipt = z.infer<typeof buyinIntentReceipt>;

/** Read-only funding history attached to an authorized registration receipt. */
export const buyinFundingSnapshot = z.object({
 intent_id:z.string().uuid(),received:money,applied:money,unallocated:money,
 returned_unallocated_amount:money,refunded_amount:money,net_received:money,net_applied:money,
}).refine(v=>v.received-v.applied-v.returned_unallocated_amount===v.unallocated
 &&v.received-v.returned_unallocated_amount-v.refunded_amount===v.net_received
 &&v.applied-v.refunded_amount===v.net_applied);
export type BuyinFundingSnapshot = z.infer<typeof buyinFundingSnapshot>;
