import { useSearchParams } from "react-router-dom";
import { useOperationalCapabilities } from "@/hooks/useOperationalCapabilities";
import { useFnbClubs } from "@/hooks/useFnbClubs";

type Area = "hub" | "counter" | "serve" | "kitchen" | "admin";

// Club membership and the selected area's capability must agree before mounting a queue.
export function useFnbVenue(area: Area) {
  const membership = useFnbClubs({ revalidateOnReturn: area === "kitchen" || area === "hub" });
  // Keep the facet snapshot in sync when a returning operator reloads memberships.
  const access = useOperationalCapabilities(membership.attempt);
  const [params, setParams] = useSearchParams();
  const requested = params.getAll("club");
  const clubs = access.loading || access.error || membership.loading || membership.error
    ? null
    : membership.clubs?.filter(({ id }) => {
      if (area === "admin") return access.hasFacet("can_owner", id);
      if (area === "kitchen") return access.hasFacet("can_fnb_kitchen", id);
      const serve = access.hasFacet("can_fnb_server", id) || access.hasFacet("can_fnb_cashier", id);
      if (area === "serve") return serve;
      // Non-cashier F&B staff retain order entry. Cashier-only controls are checked separately.
      return serve || access.hasFacet("can_fnb_kitchen", id);
    }) ?? null;
  const activeClub = requested.length === 0 && clubs?.length === 1 ? clubs[0].id
    : requested.length === 1 ? clubs?.find(c => c.id === requested[0])?.id : undefined;
  const setClubId = (club: string) => {
    if (clubs?.some(c => c.id === club)) setParams({ club }, { replace: true });
  };
  return {
    access, clubs, activeClub, setClubId, user: membership.user,
    loading: access.loading || membership.loading, error: membership.error, reload: membership.reload,
    requestedClub: requested.length === 1 ? requested[0] : undefined,
    invalid: requested.length > 0 && !activeClub,
  };
}
