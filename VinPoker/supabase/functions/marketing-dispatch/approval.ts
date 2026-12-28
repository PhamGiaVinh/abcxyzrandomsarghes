type Reader = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
};

export async function canDeliver(
  admin: Reader,
  post: Record<string, unknown>,
  channel: string,
  target: string,
  followup = false,
) {
  if (post.source_kind === "manual") return true;
  if (!post.source_kind || !post.claimed_at || !target) return false;
  const { title, body, media_urls, hashtags, club_id, channels } = post;
  try {
    const result = await admin.rpc("assistant_campaign_begin_send", {
      p_post: post.id,
      p_followup: followup,
      p_claim: post.claimed_at,
      p_channel: channel,
      p_target: target,
      p_content: { title, body, media_urls, hashtags, club_id, channels },
    });
    return !result.error && result.data === true;
  } catch {
    return false;
  }
}
