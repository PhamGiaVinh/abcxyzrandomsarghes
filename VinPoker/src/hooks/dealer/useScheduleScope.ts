import { useAuth } from "@/hooks/useAuth";
import { dealerDataSource } from "@/lib/dealerApp/dataSource";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import type { DealerProfileView } from "@/types/dealerApp";

export type ScheduleMember = Pick<DealerProfileView, "userId" | "dealerId" | "clubId"> | null | undefined;

// Keep day, week and the notification bell on the same authenticated membership.
// This scopes browser caching only. Live row access is still checked by the server.
export function useScheduleScope(member: ScheduleMember) {
  const { user, session, loading } = useAuth();
  const source = dealerDataSource();
  const enabled = source === "mock" || !!(!loading && user && member?.userId === user.id &&
    member.clubId && member.dealerId);
  const key = [source, user?.id, sessionReadEpoch(session), member?.clubId, enabled] as const;
  return { source, enabled, key };
}
