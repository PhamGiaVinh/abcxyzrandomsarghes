import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDealerLink } from "@/hooks/dealer/useDealerLink";
import { dealerDataSource } from "@/lib/dealerApp/dataSource";
import { DEFAULT_SHIFT_TEMPLATE_SEEDS } from "@/lib/shiftPlanner/templateSeeds";

/**
 * Selectable shift templates for the dealer's "Đăng ký lịch làm việc" picker.
 * MOCK = the default seed windows (id = label, since the mock RPC ignores template_id).
 * LIVE = the club's active dealer_shift_templates (real uuids → dealer_submit_availability).
 */
export interface DealerShiftTemplateOption {
  id: string;
  label: string;
  timeLabel: string;
}

export function useShiftTemplates() {
  const { dealer } = useDealerLink();
  const clubId = dealer?.clubId;
  const source = dealerDataSource();
  const query = useQuery({
    queryKey: ["dealerShiftTemplates", source, clubId, dealer?.dealerId],
    enabled: !!clubId,
    retry: false,
    queryFn: async (): Promise<DealerShiftTemplateOption[]> => {
      if (source === "mock") {
        return DEFAULT_SHIFT_TEMPLATE_SEEDS.filter(s => s.needCount > 0).map(s => ({
          id: s.label, label: s.label, timeLabel: s.start + "–" + s.end,
        }));
      }
      if (!clubId) throw new Error("Missing dealer club");
      const { data, error } = await supabase.from("dealer_shift_templates")
        .select("id, label, club_id")
        .eq("club_id", clubId)
        .eq("active", true)
        .order("scheduled_start_at");
      if (error) throw error;
      if (!Array.isArray(data) || data.some(row => !row.id || row.club_id !== clubId || !row.label)) {
        throw new Error("Invalid shift template list");
      }
      return data.map(row => ({ id: row.id, label: row.label, timeLabel: row.label }));
    },
  });
  const failed = !clubId || query.isError || query.isPaused;
  return { templates: failed ? [] : query.data ?? [], loading: query.isFetching, failed, retry: query.refetch };
}
