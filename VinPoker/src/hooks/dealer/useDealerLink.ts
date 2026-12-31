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
  selectionLost: boolean;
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
export function useDealerLink(monitor = false): UseDealerLinkResult {
  const { user, session, loading: authLoading } = useAuth();
  const source = dealerDataSource();
  const selectedId = useSelectedDealerId();

  const q = useQuery({
    queryKey: [...dealerKeys.link(user?.id), source, sessionReadEpoch(session)],
    enabled: !authLoading && (source === "mock" || !!user),
    staleTime: 60_000,
    refetchInterval: monitor && source === "live" ? 30_000 : false,
    refetchOnWindowFocus: monitor && source === "live" ? "always" : true,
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
      if (signal.aborted || !Array.isArray(data) || new Set(data.map(d => d?.id)).size !== data.length || data.some(d => !d?.id || !d.club_id || d.user_id !== user.id)) {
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
  // A revoked selection is not permission to enter another club, even if only one remains.
  const match = memberships.find(m => m.dealerId === selectedId);
  const selectionLost = !!selectedId && !match && memberships.length > 0;
  const dealer = match ?? (source === "mock" || (!selectedId && memberships.length === 1)
    ? memberships[0] ?? null : null);

  useEffect(() => {
    if (source === "live" && !selectedId && dealer) setSelectedDealerId(dealer.dealerId);
  }, [dealer, selectedId, source]);

  return {
    dealer,
    memberships,
    selectedDealerId: dealer?.dealerId ?? null,
    setSelectedDealerId,
    isDealer: !!dealer,
    selectionLost,
    loading: authLoading || q.isLoading,
    unavailable,
    retry: async () => { await q.refetch(); },
    source,
  };
}
