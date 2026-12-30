import { FEATURES } from "@/lib/featureFlags";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

const preview = z.object({
  created_at: z.string().datetime({ offset: true }),
  sender_id: z.string().uuid().nullable(),
  content: z.string().max(320),
  kind: z.string(),
});
const schema = z.object({
  actor: z.string().uuid(),
  threads: z.array(z.object({
    space: z.enum(["booking", "dm", "group"]),
    id: z.string().uuid(),
    unread: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    latest: preview.nullable(),
  })),
});
export type InboxThread = { unread: number; latest: z.infer<typeof preview> | null };
export type ThreadIndex = Record<string, InboxThread>;

export function parseInboxSummary(payload: unknown, actor: string, previews: boolean) {
  const snapshot = schema.parse(payload);
  if (snapshot.actor !== actor) throw new Error("inbox_scope");
  const spaces: Record<"dm" | "booking" | "group", ThreadIndex> = { dm: {}, booking: {}, group: {} };
  let total = 0;
  let conversations = 0;
  const counts: Record<string, number> = {};
  for (const { space, id, unread, latest } of snapshot.threads) {
    if (spaces[space][id] || (!previews && latest)) throw new Error("inbox_invalid_snapshot");
    spaces[space][id] = { unread, latest };
    if (unread) {
      total += unread;
      conversations++;
      if (space === "booking") counts[id] = unread;
    }
  }
  if (!Number.isSafeInteger(total)) throw new Error("inbox_count");
  return { total, conversations, counts, spaces };
}

export async function readInboxSummary(actor: string, previews: boolean, signal: AbortSignal) {
  const rpc = FEATURES.bookingPersonalReads && FEATURES.chatInboxSummary ? "chat_inbox_summary_v2" : "chat_inbox_summary_v1";
  const { data, error } = await supabase.rpc(rpc as never,
    { p_previews: previews } as never).abortSignal(signal);
  if (error) throw new Error("inbox_unavailable");
  return parseInboxSummary(data, actor, previews);
}
