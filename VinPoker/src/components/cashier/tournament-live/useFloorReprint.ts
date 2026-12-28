import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentFloorSeatTicketWithClient } from "@/components/tournament/seat/floorSeatTicketCore";
import type { SeatReceiptData } from "@/components/tournament/seat/SeatReceipt";

export function useFloorReprint(actorId: string | null, tournamentId: string, entryBySeat: Record<string, string>) {
  const [receipt, setReceipt] = useState<SeatReceiptData | null>(null);
  const active = useRef<{ seatId: string; entryId: string } | null>(null);
  const closeReceipt = useCallback(() => {
    active.current = null;
    setReceipt(null);
  }, []);

  useLayoutEffect(() => {
    closeReceipt();
    return () => { active.current = null; };
  }, [actorId, tournamentId, closeReceipt]);

  useLayoutEffect(() => {
    const current = active.current;
    if (current && entryBySeat[current.seatId] !== current.entryId) closeReceipt();
  }, [entryBySeat, closeReceipt]);

  const openReceipt = async (target: { seat_id: string } | null) => {
    closeReceipt();
    const seatId = target?.seat_id;
    const entryId = seatId && entryBySeat[seatId];
    if (!actorId || !tournamentId || !seatId || !entryId) {
      toast.error("Chưa xác định được lượt đang ngồi. Hãy tải lại danh sách.");
      return;
    }
    const request = { seatId, entryId };
    active.current = request;
    try {
      const ticket = await fetchCurrentFloorSeatTicketWithClient(supabase, { actorId, tournamentId, entryId }, seatId);
      if (active.current === request) setReceipt(ticket);
    } catch {
      if (active.current !== request) return;
      closeReceipt();
      toast.error("Không xác minh được phiếu ghế hiện hành. Hãy tải lại danh sách rồi thử lại.");
    }
  };
  return { receipt, openReceipt, closeReceipt };
}
