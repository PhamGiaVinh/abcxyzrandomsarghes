import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { dealerKeys } from "@/lib/dealerApp/queryKeys";
import type { DealerProfileView } from "@/types/dealerApp";

export function CurrentDealerTable({ dealer }: { dealer: DealerProfileView }) {
  const { t } = useTranslation();
  const { userId, dealerId, clubId } = dealer;
  const table = useQuery({
    queryKey: [...dealerKeys.all, "currentTable", userId, clubId, dealerId],
    enabled: !!userId && !!clubId && !!dealerId,
    gcTime: 0,
    retry: false,
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_current_dealer_table_v1" as never, {
        p_club_id: clubId, p_dealer_id: dealerId,
      } as never);
      if (error) throw error;
      if (data === null) return null;
      if (typeof data !== "number" || !Number.isSafeInteger(data) || data < 1) throw new Error("Invalid table number");
      return data;
    },
  });

  if (!userId || !clubId || !dealerId) return null;
  if (table.isError || table.isPaused) {
    return (
      <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border px-3 text-sm" role="status">
        {t("dealer.day.tableError", "Chưa xác minh được bàn hiện tại.")}
        <button type="button" className="min-h-11 shrink-0 font-bold text-primary" disabled={table.isFetching}
          onClick={() => void table.refetch()}>
          {t("dealer.day.retryTable", "Tải lại bàn")}
        </button>
      </div>
    );
  }
  if (!table.data) return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3" role="status">
      <span className="text-sm">{t("dealer.day.currentTable", "Bàn đang phụ trách")}</span>
      <strong className="text-primary">{t("dealer.checkin.table", "Bàn")} {table.data}</strong>
    </div>
  );
}
