import { directTextHash, readDirectTextIntent, retainDirectTextIntent, settleDirectTextIntent, type DirectTextIntent } from "./directTextIntent";
import type { Tables } from "@/integrations/supabase/types";

type Message = Tables<"chat_group_messages"> & { reply_to_id?: string | null };
export type GroupPayload = Omit<Tables<"chat_group_messages">, "deleted_at" | "created_at">;
export type PendingGroup = DirectTextIntent;
const lane = (group: string) => "group:" + group;
const digest = (m: GroupPayload) => directTextHash(JSON.stringify([
  m.group_id, m.sender_id, m.id, m.content, m.attachment_url, m.attachment_type, m.attachment_name, m.attachment_size,
]));

// Reuse the validated session journal in a disjoint namespace. No text, filenames or URLs on disk.
export function pendingGroup(actor: string, group: string) {
  const pending = readDirectTextIntent(sessionStorage, actor, lane(group));
  if (pending?.kind) throw new Error("GROUP_INTENT_INVALID");
  return pending;
}

export async function prepareGroup(payload: GroupPayload & Pick<Message, "reply_to_id">): Promise<PendingGroup> {
  return { version: 1, actorId: payload.sender_id, chatId: lane(payload.group_id),
    ...(payload.reply_to_id ? {replyTo: payload.reply_to_id} : {}),
    messageId: payload.id, contentHash: await digest(payload) };
}

export function retainGroup(intent: PendingGroup) {
  retainDirectTextIntent(sessionStorage, intent);
}

export function forgetGroup(intent: PendingGroup) {
  settleDirectTextIntent(sessionStorage, intent);
}

export async function confirmGroup(intent: PendingGroup, row: Message | null) {
  if (!row || (row.reply_to_id ?? undefined) !== intent.replyTo || row.id !== intent.messageId || row.sender_id !== intent.actorId
    || lane(row.group_id) !== intent.chatId || row.deleted_at != null
    || !row.created_at || !Number.isFinite(Date.parse(row.created_at))
    || await digest(row) !== intent.contentHash) throw new Error("GROUP_RECEIPT_INVALID");
  return row;
}
