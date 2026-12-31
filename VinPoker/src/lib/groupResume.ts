import { supabase } from "@/integrations/supabase/client";
import { olderFilter, messageOrder } from "./chatOrder";
import { waitForManualPlayerResponse } from "./floorManualPlayerIntent";

export async function readGroupMembership(room: string, actor: string, signal: AbortSignal, opening=false) {
  const members = await waitForManualPlayerResponse(Promise.resolve(supabase.from("chat_group_members")
    .select("user_id", {count:"exact"}).eq("group_id",room).abortSignal(signal)));
  if (signal.aborted) throw new Error("group_read_cancelled");
  if (members.error || !Array.isArray(members.data)) throw new Error("group_members_unavailable");
  // A truncated member list must not be treated as proof of removal.
  const found=members.data.some(row=>row.user_id===actor);
  if(!found&&(members.count==null||members.count<=members.data.length))return null;
  const count=members.count??members.data.length;
  // Only request the signed-in member's watermark. Never fetch other readers' timestamps.
  if (opening||!found) {
    const own = await waitForManualPlayerResponse(Promise.resolve(supabase.from("chat_group_members")
      .select("user_id,last_read_at").eq("group_id",room).eq("user_id",actor).abortSignal(signal).maybeSingle()));
    if (signal.aborted) throw new Error("group_read_cancelled");
    if (own.error) throw own.error;
    if (own.data?.user_id !== actor) return null;
    return {count,stamp:own.data.last_read_at};
  }
  return {count,stamp:undefined};
}

// Re-read the loaded window to account for messages withdrawn during a disconnect.
// Never replace the displayed history with an incomplete page or an uncertain read.
export async function resumeGroup(room: string, actor: string, since: string | undefined,
  size: number, signal: AbortSignal) {
  const membership = await readGroupMembership(room,actor,signal);
  if (membership === null) return null;
  const {count}=membership;
  const group = await waitForManualPlayerResponse(Promise.resolve(supabase.from("chat_groups")
    .select("id, name, avatar_url, is_public, created_by, deleted_at").eq("id",room)
    .abortSignal(signal).maybeSingle()));
  if (signal.aborted) throw new Error("group_read_cancelled");
  if (group.error) throw group.error;
  if (!group.data || group.data.deleted_at) return null;
  if (group.data.id !== room) throw new Error("group_scope_changed");

  const read = (cursor?: {id:string;created_at:string}) => {
    let query = supabase.from("chat_group_messages").select("*").eq("group_id",room).is("deleted_at",null);
    if (since) query = query.gte("created_at",since);
    if (cursor) query = query.or(olderFilter(cursor));
    return waitForManualPlayerResponse(query.order("created_at",{ascending:false}).order("id",{ascending:false})
      .abortSignal(signal).limit(size+1));
  };
  type Row = NonNullable<Awaited<ReturnType<typeof read>>["data"]>[number];
  const rows = new Map<string,Row>();
  let cursor: Row | undefined;
  for (;;) {
    const {data,error} = await read(cursor);
    if (signal.aborted) throw new Error("group_read_cancelled");
    if (error || !Array.isArray(data) || data.some(m => m.group_id !== room || m.deleted_at ||
        !m.id || !Number.isFinite(Date.parse(m.created_at)))) throw new Error("invalid_group_history");
    if (cursor && data.length && messageOrder(data[0],cursor)>=0) throw new Error("group_cursor_stalled");
    for (const row of data.slice(0,size)) rows.set(row.id,row);
    if (data.length <= size) break;
    cursor = data[size-1];
  }
  return {group:group.data, count, rows};
}

/** An empty page can mean either end of history or a membership change. */
export async function verifyGroupMember(room:string,actor:string,signal?:AbortSignal){
  const query=supabase.from("chat_group_members").select("user_id")
    .eq("group_id",room).eq("user_id",actor);
  if(signal)query.abortSignal(signal);
  const {data,error}=await waitForManualPlayerResponse(Promise.resolve(query.limit(1)));
  if(error?.code==="42501")return false;
  if(error||!Array.isArray(data))throw new Error("membership_unavailable");
  if(!data.length)return false;
  if(data.length!==1||data[0]?.user_id!==actor)throw new Error("membership_mismatch");
  return true;
}
