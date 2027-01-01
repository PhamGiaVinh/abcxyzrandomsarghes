import { describe, expect, it, vi } from "vitest";
import { createOwnerDailyDigestSupabaseSource } from "@/ops/digest/ownerDailyDigestSupabaseSource";

describe("Owner Daily Digest Supabase source", () => {
  const scoped = {clubId:"10000000-0000-4000-8000-000000000001",reportDate:"2026-08-10"};
  it("selects the linked V2 revision and rejects another version",async()=>{
    const rpc=vi.fn().mockResolvedValueOnce({data:{schema_version:2,snapshot_version:3},error:null})
      .mockResolvedValueOnce({data:{schema_version:2,snapshot_version:4},error:null});
    const source=createOwnerDailyDigestSupabaseSource({rpc},{revision:3});
    await expect(source.getLatest(scoped)).resolves.toMatchObject({snapshot_version:3});
    expect(rpc).toHaveBeenCalledWith("assistant_owner_digest_v2",{p_club_id:scoped.clubId,p_business_date:scoped.reportDate,p_revision:3});
    await expect(source.getLatest(scoped)).rejects.toThrow("OWNER_DIGEST_ARTIFACT_MALFORMED");
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("reads V1 only on a successful empty V2 result, never after denial",async()=>{
    const rpc=vi.fn().mockResolvedValueOnce({data:null,error:null})
      .mockResolvedValueOnce({data:{schema_version:1},error:null})
      .mockResolvedValueOnce({data:null,status:403,error:{code:"42501"}});
    const source=createOwnerDailyDigestSupabaseSource({rpc},{});
    await expect(source.getLatest(scoped)).resolves.toMatchObject({schema_version:1});
    await expect(source.getLatest(scoped)).rejects.toThrow("OWNER_DIGEST_FORBIDDEN");
    expect(rpc.mock.calls.map(c=>c[0])).toEqual(["assistant_owner_digest_v2","get_latest_owner_daily_digest_artifact","assistant_owner_digest_v2"]);
  });
  it.each([401, 403])("treats HTTP %s without a database code as denied", async status => {
    const rpc = vi.fn().mockResolvedValue({ status, data: null, error: {} });
    await expect(createOwnerDailyDigestSupabaseSource({ rpc }).getLatest({
      clubId: "10000000-0000-4000-8000-000000000001",
    })).rejects.toThrow("OWNER_DIGEST_FORBIDDEN");
  });

  it("calls only the owner-scoped snapshot RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { artifact_id: "artifact" }, error: null });
    const source = createOwnerDailyDigestSupabaseSource({ rpc });

    await expect(source.getLatest({
      clubId: "10000000-0000-4000-8000-000000000001",
      reportDate: "2026-08-10",
    })).resolves.toEqual({ artifact_id: "artifact" });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("get_latest_owner_daily_digest_artifact", {
      p_club_id: "10000000-0000-4000-8000-000000000001",
      p_business_date: "2026-08-10",
    });
  });

  it.each(["42883", "42P01"])("maps missing read boundary %s to unavailable", async (code) => {
    const source = createOwnerDailyDigestSupabaseSource({
      rpc: vi.fn().mockResolvedValue({ data: null, error: { code } }),
    });
    await expect(source.getLatest({ clubId: "10000000-0000-4000-8000-000000000001" }))
      .rejects.toThrow("OWNER_DIGEST_READ_BOUNDARY_NOT_LIVE");
  });

  it("does not expose database error details", async () => {
    const source = createOwnerDailyDigestSupabaseSource({
      rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "XX000" } }),
    });
    await expect(source.getLatest({ clubId: "10000000-0000-4000-8000-000000000001" }))
      .rejects.toThrow("OWNER_DIGEST_READ_FAILED");
  });
});
