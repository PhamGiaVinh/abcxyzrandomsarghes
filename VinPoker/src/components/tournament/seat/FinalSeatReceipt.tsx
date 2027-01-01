import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { formatStack } from "@/lib/format";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";

const positive = z.number().int().positive();
const schema = z.object({
  tournamentId: z.string().uuid(), playerId: z.string().uuid(),
  receiptCode: z.string().trim().min(1), tableNumber: positive, seatNumber: positive, seedStack: positive,
});

export function FinalSeatReceipt({ tournamentId, actorId, name }: {
  tournamentId: string; actorId: string; name: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [ticket, setTicket] = useState<z.infer<typeof schema> | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await observeTrackerContextRead(supabase.rpc(
          "my_final_receipt_v1" as never, { p_tournament_id: tournamentId } as never,
        ).abortSignal(controller.signal));
        if (controller.signal.aborted) return;
        if (error) throw error;
        if (data === null) {
          setMessage("Chưa có phiếu ghế đang hoạt động. Vui lòng kiểm tra lại với Floor.");
          return;
        }
        const result = schema.parse(data);
        if (result.tournamentId !== tournamentId || result.playerId !== actorId) throw Error("scope");
        setTicket(result);
      } catch {
        if (!controller.signal.aborted) setMessage("Chưa thể xác minh phiếu ghế.");
      } finally {
        controller.abort();
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, tournamentId, actorId]);

  const show = () => { setMessage(""); setTicket(null); setAttempt(n => n + 1); };
  return <>
    <Button className="w-full" size="lg" onClick={show}>Xem phiếu ghế Final Day</Button>
    <Dialog open={attempt > 0} onOpenChange={open => {
      if (!open) { setAttempt(0); setTicket(null); setMessage(""); }
    }}>
      <DialogContent className="max-w-sm text-center">
        <DialogTitle>Phiếu ghế Final Day</DialogTitle>
        <DialogDescription>{name}</DialogDescription>
        {ticket ? <>
          <p className="text-xl font-bold">Bàn {ticket.tableNumber} · Ghế {ticket.seatNumber}</p>
          <p>Chip mang sang: {formatStack(ticket.seedStack)}</p>
          <QRCodeSVG className="mx-auto" value={ticket.receiptCode} size={180} level="M" includeMargin />
          <p className="text-sm text-muted-foreground">Phiếu xếp ghế, không thu thêm tiền mua lượt.</p>
        </> : <p role="status">{message || "Đang kiểm tra phiếu ghế…"}</p>}
        {message && <Button onClick={show}>Thử lại</Button>}
      </DialogContent>
    </Dialog>
  </>;
}
