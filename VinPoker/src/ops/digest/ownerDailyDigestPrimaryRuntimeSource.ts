import { supabase } from "@/integrations/supabase/client";
import {
  createOwnerDailyDigestSupabaseSource,
  type OwnerDailyDigestRpcClient,
} from "@/ops/digest/ownerDailyDigestSupabaseSource";

export function versionedOwnerSource(revision?: number) {
  return createOwnerDailyDigestSupabaseSource(supabase as unknown as OwnerDailyDigestRpcClient, {revision});
}

export const ownerDailyDigestPrimarySupabaseSource = createOwnerDailyDigestSupabaseSource(
  supabase as unknown as OwnerDailyDigestRpcClient,
);
