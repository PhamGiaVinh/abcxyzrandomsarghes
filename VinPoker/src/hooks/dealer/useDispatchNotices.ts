import {useForegroundAccess} from "@/hooks/useForegroundAccess";
import {observeTrackerContextRead} from "@/lib/tournament/observeTrackerContextRead";
import {useQuery} from "@tanstack/react-query";
import {z} from "zod";
import {useAuth} from "@/hooks/useAuth";
import {weekDates} from "@/lib/dealerApp/selectors";
import {FEATURES} from "@/lib/featureFlags";
import {sessionReadEpoch} from "@/lib/sessionReadEpoch";
import {supabase} from "@/integrations/supabase/client";
import type {DealerProfileView,DealerShiftView} from "@/types/dealerApp";

const id = z.string().uuid();
const timestamp = z.string().datetime({ offset: true });
const notice = z.object({
  assignment: id, session: id, attendance: id, dispatched: timestamp, incoming: z.boolean(),
  table: z.string(), tournament: z.string().nullable(), seen: timestamp.nullable(),
});
const response = z.object({ actor: id, club: id, dealer: id, rows: z.array(notice) });
export type Notice = z.infer<typeof notice>;
export type DealerScope = Pick<DealerProfileView, "dealerId" | "clubId" | "userId" | "status">;

export function publishedShifts(shifts: DealerShiftView[], scope: DealerScope, today: string) {
  const days = new Set(weekDates(today));
  return shifts.filter(s => s.dealerId === scope.dealerId && s.clubId === scope.clubId &&
    s.status === "published" && days.has(s.workDate))
    .sort((a,b) => Date.parse(a.scheduledStartAt) - Date.parse(b.scheduledStartAt));
}

export function useDispatchNotices(scope?: DealerScope | null, poll = false) {
  const { user, session, loading } = useAuth();
  const actor = user?.id, club = scope?.clubId, dealer = scope?.dealerId;
  const enabled = !!(FEATURES.workChat && FEATURES.dealerDispatchNotices && !loading && actor &&
    actor === scope?.userId && club && dealer && scope?.status === "active");
  const access = useForegroundAccess(enabled);
  const ready = enabled && access.online && access.visible;
  const scopeKey = ["dealer-dispatch", actor, sessionReadEpoch(session), club, dealer] as const;
  const key = [...scopeKey, access.epoch] as const;
  const query = useQuery({
    queryKey: key, enabled: ready, retry: false, gcTime: 0, staleTime: 0,
    refetchInterval: poll ? 15000 : false, refetchOnWindowFocus: "always",
    queryFn: async ({signal}) => {
      const {data,error} = await observeTrackerContextRead(supabase.rpc("dealer_dispatch_notices_v1" as never,
        {p_club:club,p_dealer:dealer} as never).abortSignal(signal));
      if (error) throw error;
      const result = response.parse(data);
      if (result.actor !== actor || result.club !== club || result.dealer !== dealer)
        throw new Error("dispatch_scope");
      return result.rows;
    },
  });
  return { key, scopeKey, query, enabled, access, ready, rows: ready && query.isSuccess && !query.isPaused ? query.data : [] };
}
