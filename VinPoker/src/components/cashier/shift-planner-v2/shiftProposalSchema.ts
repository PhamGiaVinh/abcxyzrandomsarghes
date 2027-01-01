import { z } from "zod";

export const version = z.object({
  club_id: z.string().uuid(), work_date: z.string(), revision: z.number().int().nonnegative(),
});
export const receipt=z.object({proposal_id:z.string().uuid(),run_id:z.string().uuid(),publisher:z.string().uuid(),
  published_at:z.string().datetime({offset:true})});
// SELECT INTO a typed row with no match becomes a record of nulls in to_jsonb.
// Only normalize the complete, empty PostgreSQL shapes. Partial receipts must fail.
const emptyPublication=z.object({proposal_id:z.null(),run_id:z.null(),publisher:z.null(),published_at:z.null()})
  .strict().transform(()=>null);
const emptyReview=z.object({proposal_id:z.null(),decision:z.null(),reviewer:z.null(),reviewed_at:z.null()})
  .strict().transform(()=>null);
const gap = z.number().int().safe().nonnegative().nullable();
export const shiftRest = z.object({before:gap,after:gap,overlap:z.boolean()}).strict();
export const proposal = version.extend({
  publication:receipt.or(emptyPublication).nullish(),can_publish:z.boolean().optional(),
  can_review:z.boolean().optional(),
  review:z.object({proposal_id:z.string().uuid(),decision:z.enum(["approved","rejected"]),reviewer:z.string().uuid()}).or(emptyReview).nullish(),
  id: z.string().uuid(), actor: z.string().uuid(), solver: z.string(), zone: z.string(),
  created_at: z.string().datetime({offset:true}),
  roster: z.array(z.object({
    id: z.string().uuid(), full_name: z.string(), label: z.string(), role: z.enum(["Dealer","Lead"]),
    rest: shiftRest.optional(),
    starts: z.string().datetime({offset:true}), ends: z.string().datetime({offset:true}),
  })).min(1),
});
