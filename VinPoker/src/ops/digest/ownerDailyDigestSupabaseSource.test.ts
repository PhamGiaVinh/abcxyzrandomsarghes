import { describe, expect, it, vi } from "vitest";
import { createOwnerDailyDigestSupabaseSource } from "@/ops/digest/ownerDailyDigestSupabaseSource";

describe("Owner Daily Digest Supabase source", () => {
  it("uses the canonical owner-scoped V3 reader", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { version: "owner-digest-read-v3", artifact: { artifact_id: "artifact" }, latestRun: null }, error: null });
    const source = createOwnerDailyDigestSupabaseSource({ rpc });

    await expect(source.getLatest({
      clubId: "10000000-0000-4000-8000-000000000001",
      reportDate: "2026-08-10",
    })).resolves.toEqual({ artifact_id: "artifact" });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("get_owner_daily_digest_v3", {
      p_club_id: "10000000-0000-4000-8000-000000000001",
      p_business_date: "2026-08-10",
    });
  });

  it.each(["FAILED", "CREATED", "UNCHANGED_REUSED"])("checks the latest run before returning a saved snapshot: %s", async status => {
    const artifact = { artifact_id: "saved" };
    const rpc = vi.fn().mockResolvedValue({
      data: { version: "owner-digest-read-v3", artifact, latestRun: { status } }, error: null,
    });
    const read = createOwnerDailyDigestSupabaseSource({ rpc }).getLatest({
      clubId: "10000000-0000-4000-8000-000000000001",
    });
    if (status === "FAILED") await expect(read).rejects.toThrow("OWNER_DIGEST_READ_FAILED");
    else await expect(read).resolves.toEqual(artifact);
    expect(rpc).toHaveBeenCalledOnce();
  });

  it.each(["42883", "PGRST202"])("retains the legacy reader only when V3 is absent: %s", async code => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: null, error: { code } })
      .mockResolvedValueOnce({ data: { artifact_id: "legacy" }, error: null });
    await expect(createOwnerDailyDigestSupabaseSource({ rpc }).getLatest({ clubId: "club" })).resolves.toEqual({ artifact_id: "legacy" });
    expect(rpc.mock.calls[1][0]).toBe("get_latest_owner_daily_digest_artifact");
  });
  it("never falls back after permission loss or a failed canonical publication", async () => {
    for (const response of [
      { data: null, error: { code: "42501" } },
      { data: { version: "owner-digest-read-v3", artifact: null, latestRun: { status: "FAILED" } }, error: null },
    ]) {
      const rpc = vi.fn().mockResolvedValue(response);
      await expect(createOwnerDailyDigestSupabaseSource({ rpc }).getLatest({ clubId: "club" })).rejects.toThrow();
      expect(rpc).toHaveBeenCalledOnce();
    }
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
