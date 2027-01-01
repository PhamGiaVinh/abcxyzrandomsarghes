import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ClipboardList } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { z } from "zod";
import { useAuth } from "@/hooks/useAuth";
import { useForegroundAccess } from "@/hooks/useForegroundAccess";
import type { DealerScope } from "@/hooks/dealer/useDispatchNotices";
import { supabase } from "@/integrations/supabase/client";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";

const id = z.string().uuid();
const response = z.object({
  actor: id, club: id, dealer: id, pending: z.number().int().nonnegative().safe(),
});

export function PendingDealerTasks({ scope }: { scope: DealerScope }) {
  const { t } = useTranslation();
  const { user, session, loading } = useAuth();
  const actor = user?.id;
  const { clubId: club, dealerId: dealer } = scope;
  const enabled = !!(!loading && actor && actor === scope.userId && club && dealer && scope.status === "active");
  const access = useForegroundAccess(enabled);
  const ready = enabled && access.online && access.visible;
  const query = useQuery({
    queryKey: ["dealer-pending-tasks", actor, sessionReadEpoch(session), club, dealer, access.epoch],
    enabled: ready, retry: false, gcTime: 0, staleTime: 0,
    refetchInterval: 30000, refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      const { data, error } = await observeTrackerContextRead(supabase.rpc(
        "dealer_task_pending_v1" as never, { p_club: club, p_dealer: dealer } as never,
      ).abortSignal(signal));
      if (error) throw error;
      const result = response.parse(data);
      if (result.actor !== actor || result.club !== club || result.dealer !== dealer)
        throw new Error("dealer_pending_scope");
      return result.pending;
    },
  });
  if (!ready || !query.isSuccess || query.isPaused || !query.data) return null;

  return (
    <Link to="/dealer/messages?view=tasks&filter=pending"
      className="my-3 flex min-h-12 items-center gap-3 rounded-xl border border-primary/40 bg-card p-3 text-sm font-semibold hover:bg-muted">
      <ClipboardList aria-hidden className="size-5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{t("clubTasks.pendingDealer")}</span>
      <span className="rounded-full bg-[#b81029] px-2.5 py-1 tabular-nums text-white">{query.data}</span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
