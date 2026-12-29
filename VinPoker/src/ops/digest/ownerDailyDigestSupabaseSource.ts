import {
  OwnerDailyDigestReadError,
  type OwnerDailyDigestReadSource,
} from "@/ops/digest/ownerDailyDigestReadAdapter";

type DigestRpcResult = {
  data: unknown | null;
  error: { code?: string | null } | null;
};

export type OwnerDailyDigestRpcClient = {
  rpc(
    name: "get_latest_owner_daily_digest_artifact" | "get_owner_daily_digest_v3",
    args: { p_club_id: string; p_business_date?: string },
  ): PromiseLike<DigestRpcResult>;
};

export function createOwnerDailyDigestSupabaseSource(
  client: OwnerDailyDigestRpcClient,
): OwnerDailyDigestReadSource {
  return {
    async getLatest({ clubId, reportDate }) {
      const args = { p_club_id: clubId, ...(reportDate ? { p_business_date: reportDate } : {}) };
      const canonical = await client.rpc("get_owner_daily_digest_v3", args);
      if (!canonical.error) {
        const envelope = canonical.data as Record<string, unknown> | null;
        if (!envelope || envelope.version !== "owner-digest-read-v3" || !("artifact" in envelope)) {
          throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_FAILED");
        }
        // V3 selects the last snapshot and the latest generation attempt independently.
        const latestRun = envelope.latestRun as { status?: unknown } | null;
        if (latestRun?.status === "FAILED") throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_FAILED");
        if (envelope.artifact !== null) return envelope.artifact;
        // A failed current publication must not silently show an older legacy result.
        if (envelope.latestRun !== null) throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_FAILED");
      } else if (!["42883", "PGRST202"].includes(canonical.error.code ?? "")) {
        throw new OwnerDailyDigestReadError(canonical.error.code === "42501" ? "OWNER_DIGEST_FORBIDDEN"
          : canonical.error.code === "42P01" ? "OWNER_DIGEST_READ_BOUNDARY_NOT_LIVE" : "OWNER_DIGEST_READ_FAILED");
      }
      // Compatibility is limited to an absent V3 API or a day with no V3 history.
      const { data, error } = await client.rpc("get_latest_owner_daily_digest_artifact", {
        p_club_id: clubId,
        ...(reportDate ? { p_business_date: reportDate } : {}),
      });

      if (!error) return data;
      if (error.code === "42883" || error.code === "42P01") {
        throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_BOUNDARY_NOT_LIVE");
      }
      if (error.code === "42501") {
        throw new OwnerDailyDigestReadError("OWNER_DIGEST_FORBIDDEN");
      }
      throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_FAILED");
    },
  };
}
