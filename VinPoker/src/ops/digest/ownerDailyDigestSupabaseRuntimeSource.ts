import { opsClient } from "@/integrations/supabase/opsClient";
import { createOwnerDigestAiSource } from "./ownerDigestAiSource";
import {
  createOwnerDailyDigestSupabaseSource,
  type OwnerDailyDigestRpcClient,
} from "@/ops/digest/ownerDailyDigestSupabaseSource";

export const ownerDailyDigestSupabaseSource = createOwnerDailyDigestSupabaseSource(
  opsClient as unknown as OwnerDailyDigestRpcClient,
);
export const ownerDigestAiOpsSource = createOwnerDigestAiSource(opsClient);
