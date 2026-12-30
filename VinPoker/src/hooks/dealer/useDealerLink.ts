import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { useAuth } from "@/hooks/useAuth";
import { dealerKeys } from "@/lib/dealerApp/queryKeys";
import { dealerDataSource } from "@/lib/dealerApp/dataSource";
import { mockDealerMemberships } from "@/lib/dealerApp/mockDealerData";
import { useSelectedDealerId, setSelectedDealerId } from "@/lib/dealerApp/selectedClub";
import type { DealerDataSource, DealerProfileView } from "@/types/dealerApp";

function embeddedName(clubs: { name: string } | { name: string }[] | null): string {
  if (!clubs) return "";
  return Array.isArray(clubs) ? (clubs[0]?.name ?? "") : (clubs.name ?? "");
}

export interface UseDealerLinkResult {
  /** The currently-selected membership (multi-club aware). */
  dealer: DealerProfileView | null;
  /** ALL dealer rows linked to this user — one per club. */
  memberships: DealerProfileView[];
  selectedDealerId: string | null;
  setSelectedDealerId: (id: string) => void;
  isDealer: boolean;
  loading: boolean;
  unavailable: boolean;
  retry: () => Promise<void>;
  source: DealerDataSource;
}

/**
 * Resolves the current user's dealer memberships. A single auth.uid() may be a
 * dealer of multiple clubs (multiple `dealers` rows), so this returns the full
 * list plus the selected one; `dealer` is the active membership (back-compat).
 * Enriched with open-market identity from `profiles` (region / verification /
 * avatar). In mock mode it returns two demo clubs so the switcher is browsable
 * with no DB / no login. READ ONLY — dealers / profiles only.
 */
export function useDealerLink(): UseDealerLinkResult {
  const { user, session, loading: authLoading } = useAuth();
  const source = dealerDataSource();
  const selectedId = useSelectedDealerId();

  const q = useQuery({
    queryKey: [...dealerKeys.link(user?.id), source, sessionReadEpoch(session)],
    enabled: !authLoading && (source === "mock" || !!user),
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<DealerProfileView[]> => {
      if (source === "mock") return mockDealerMemberships();
      if (authLoading || !user) return [];

      const { data, error } = await supabase
        .from("dealers")
        .select("id, club_id, user_id, full_name, tier, status, shift_preference, clubs(name)")
        .eq("user_id", user.id)
        .is("deleted_at", null)
        .order("full_name").abortSignal(signal);
      if (error) throw error;
      if (signal.aborted || !Array.isArray(data) || data.some(d => !d?.id || !d.club_id || d.user_id !== user.id)) {
        throw new Error("dealer_membership_scope");
      }
      const rows = data;
      if (rows.length === 0) return [];

      const { data: prof } = await supabase
        .from("profiles")
        .select("region, avatar_url, is_verified")
        .eq("user_id", user.id)
        .abortSignal(signal).maybeSingle();

      return rows.map(
        (d): DealerProfileView => ({
          dealerId: d.id,
          userId: d.user_id,
          clubId: d.club_id,
          clubName: embeddedName(d.clubs),
          fullName: d.full_name,
          tier: d.tier,
          status: d.status,
          region: prof?.region ?? null,
          avatarUrl: prof?.avatar_url ?? null,
          isVerified: !!prof?.is_verified,
          shiftPreference: d.shift_preference ?? null,
        })
      );
    },
  });

  const unavailable = q.isError || q.isPaused;
  const memberships = useMemo(() => authLoading || unavailable ? [] : q.data ?? [],
    [authLoading, unavailable, q.data]);
  const dealer = memberships.find((m) => m.dealerId === selectedId) ?? memberships[0] ?? null;

  // Default / reconcile the selection when memberships load or change.
  useEffect(() => {
    if (memberships.length === 0) return;
    if (!selectedId || !memberships.some((m) => m.dealerId === selectedId)) {
      setSelectedDealerId(memberships[0].dealerId);
    }
  }, [memberships, selectedId]);

  return {
    dealer,
    memberships,
    selectedDealerId: dealer?.dealerId ?? null,
    setSelectedDealerId,
    isDealer: memberships.length > 0,
    loading: authLoading || q.isLoading,
    unavailable,
    retry: async () => { await q.refetch(); },
    source,
  };
}
