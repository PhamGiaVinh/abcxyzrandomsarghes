import {
  OwnerDailyDigestReadError,
  type OwnerDailyDigestReadSource,
} from "@/ops/digest/ownerDailyDigestReadAdapter";

type DigestRpcResult = {
  status?: number;
  data: unknown | null;
  error: { code?: string | null } | null;
};

type DigestRpc = "get_latest_owner_daily_digest_artifact" | "assistant_owner_digest_v2";
export type OwnerDailyDigestRpcClient<Name extends DigestRpc = DigestRpc> = {
  rpc(
    name: Name,
    args: { p_club_id: string; p_business_date?: string; p_revision?: number },
  ): PromiseLike<DigestRpcResult>;
};

export function createOwnerDailyDigestSupabaseSource(
  client: OwnerDailyDigestRpcClient<"get_latest_owner_daily_digest_artifact">,
): OwnerDailyDigestReadSource;
export function createOwnerDailyDigestSupabaseSource(
  client: OwnerDailyDigestRpcClient,
  v2: { revision?: number },
): OwnerDailyDigestReadSource;
export function createOwnerDailyDigestSupabaseSource(
  client: OwnerDailyDigestRpcClient,
  v2?: { revision?: number },
): OwnerDailyDigestReadSource {
  return {
    async getLatest({ clubId, reportDate }) {
      const args = {
        p_club_id: clubId,
        ...(reportDate ? { p_business_date: reportDate } : {}),
      };
      if (v2 && reportDate) {
        const data = unwrap(await client.rpc("assistant_owner_digest_v2", {
          ...args, ...(v2.revision ? { p_revision: v2.revision } : {}),
        }));
        if (data !== null) {
          if (!data || typeof data !== "object" || !("schema_version" in data) || data.schema_version !== 2 ||
              (v2.revision && (!("snapshot_version" in data) || data.snapshot_version !== v2.revision))) {
            throw new OwnerDailyDigestReadError("OWNER_DIGEST_ARTIFACT_MALFORMED");
          }
          return data;
        }
      }
      return unwrap(await client.rpc("get_latest_owner_daily_digest_artifact", args));
    },
  };
}

function unwrap({data,error,status}:DigestRpcResult) {
  if (status === 401 || status === 403 || error?.code === "42501") {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_FORBIDDEN");
  }
  if (!error && (status === undefined || (status >= 200 && status < 300))) return data;
  if (error?.code === "42883" || error?.code === "42P01") {
    throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_BOUNDARY_NOT_LIVE");
  }
  throw new OwnerDailyDigestReadError("OWNER_DIGEST_READ_FAILED");
}
