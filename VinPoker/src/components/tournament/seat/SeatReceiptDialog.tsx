import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useSupabaseClient } from "@/integrations/supabase/SupabaseClientContext";
import { Printer, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { SeatReceipt, type SeatReceiptData } from "./SeatReceipt";
import { fetchBuyinReceiptWithClient, toSeatReceiptData } from "./buyinReceiptCore";
import { fetchFloorSeatTicketWithClient } from "./floorSeatTicketCore";

interface Props {
  open: boolean;
  playerView?: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: SeatReceiptData | null;
}

// A seat move supersedes the QR without changing the paid registration.
async function readBuyinTicket(
  client: ReturnType<typeof useSupabaseClient>,
  receipt: SeatReceiptData,
  verifyCurrentSeat: boolean,
): Promise<SeatReceiptData | null> {
  const { registrationId, receiptCode, cashierScope, seatHistory } = receipt;
  if (verifyCurrentSeat && !registrationId) return null;
  const ticket = await fetchBuyinReceiptWithClient(client,
    verifyCurrentSeat && registrationId && !seatHistory ? { registrationId } : { receiptCode });
  if (!ticket || (registrationId && ticket.registration_id !== registrationId)) return null;
  if (!verifyCurrentSeat) return toSeatReceiptData(ticket, receipt);
  if (ticket.status !== "confirmed" || ticket.payment_state !== "confirmed"
    || !ticket.receipt_code?.trim() || ticket.qr_value !== ticket.receipt_code) return null;
  const verified = toSeatReceiptData(ticket, null);
  if (!registrationId || !verified.seatNumber || !verified.tableNumber) return null;

  // A bust can retire the seat without changing the confirmed payment or QR.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  if (!cashierScope) {
    // Registration payment stays confirmed after elimination, even when realtime is offline.
    try {
      const { data, error } = await client.from("tournament_entries").select("seat_id")
        .eq("registration_id", registrationId).eq("status", "seated")
        .eq("seat_number", verified.seatNumber).abortSignal(controller.signal).maybeSingle();
      return !error && data?.seat_id ? verified : null;
    } finally { clearTimeout(timeout); }
  }
  const { data, error } = await Promise.resolve(client.rpc("cashier_tour_worklist_v1" as never, {
    p_club_id: cashierScope.clubId, p_tournament_id: cashierScope.tournamentId,
    p_query: registrationId, p_bucket: "all", p_page: 0, p_limit: 2,
  } as never).abortSignal(controller.signal)).finally(() => clearTimeout(timeout));
  const list = data as { ok?: boolean; rows?: Record<string, unknown>[] } | null;
  if (error || list?.ok !== true || !Array.isArray(list.rows) || list.rows.length !== 1) return null;
  const row = list.rows[0];
  if (row?.id !== registrationId || row.tournament_id !== cashierScope.tournamentId
    || row.status !== "confirmed" || row.receipt_code !== ticket.receipt_code
    || row.table_number !== ticket.table_number || row.seat_number !== ticket.seat_number
    || typeof row.receipt_is_historical !== "boolean"
    || (seatHistory && (!row.receipt_is_historical || ticket.receipt_code !== receiptCode))) return null;
  return { ...verified, seatHistory: row.receipt_is_historical };
}

const PX_TO_MM = 25.4 / 96;

/**
 * Dialog that shows a SeatReceipt and lets the cashier print it or download a
 * single-page PDF. Mirrors the html2canvas + jspdf approach from
 * src/lib/exportPayrollPdf.ts, but captures the on-screen receipt node directly.
 * Reusable for the initial draw and (later) for reprints.
 */
export function SeatReceiptDialog({ open, onOpenChange, receipt, playerView = false }: Props) {
  const verifyCurrentSeat = playerView || Boolean(receipt?.cashierScope);
  const { t } = useTranslation();
  const supabase = useSupabaseClient();
  const ref = useRef<HTMLDivElement>(null);
  const receiptRef = useRef<SeatReceiptData | null>(null);
  const [busy, setBusy] = useState(false);
  const [hydratedReceipt, setHydratedReceipt] = useState<SeatReceiptData | null>(null);
  const [proofScope, setProofScope] = useState<string | null>(null);
  const [proofError, setProofError] = useState<{ scope: string; message: string } | null>(null);
  const [readRetry, setReadRetry] = useState(0);
  const exportRun = useRef<object | null>(null);
  const dialogLifetime = useRef<object | null>(null);
  const floorContext = receipt?.floorSeatContext;
  const liveBuyin = !floorContext && Boolean(receipt?.registrationId);
  const requiresProof = Boolean(floorContext) || liveBuyin || verifyCurrentSeat;
  const scope = `${receipt?.cashierScope?.clubId ?? ""}:${receipt?.cashierScope?.tournamentId ?? ""}:${!!receipt?.seatHistory}:${verifyCurrentSeat}:${playerView}:${receipt?.registrationId ?? ""}:${floorContext?.actorId ?? ""}:${floorContext?.tournamentId ?? ""}:${floorContext?.entryId ?? ""}:${receipt?.receiptCode ?? ""}`;
  const currentScope = useRef(scope);
  currentScope.current = open ? scope : "";
  receiptRef.current = receipt;

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const lifetime = {};
    dialogLifetime.current = lifetime;
    const dispose = () => {
      current = false;
      clearTimeout(timer);
      if (dialogLifetime.current === lifetime) dialogLifetime.current = null;
    };
    exportRun.current = null;
    setBusy(false);
    setHydratedReceipt(null);
    setProofScope(null);
    setProofError(null);
    const receiptCode = receiptRef.current?.receiptCode;
    if (!open || !receiptCode) return dispose;

    if (floorContext) {
      void fetchFloorSeatTicketWithClient(supabase, floorContext, receiptCode).then((snapshot) => {
        if (current && currentScope.current === scope) {
          setHydratedReceipt(snapshot); setProofScope(scope);
        }
      }).catch((cause) => {
        if (current && currentScope.current === scope) setProofError({ scope,
          message: `Phiếu chưa được xác minh hoặc không còn hiệu lực (${cause instanceof Error ? cause.message : "lỗi tải dữ liệu"}).` });
      });
      return dispose;
    }
    const refresh = async () => {
      try {
        if (!receiptRef.current) return;
        const snapshot = await readBuyinTicket(supabase, receiptRef.current, verifyCurrentSeat);
        if (!current || currentScope.current !== scope) return;
        if ((verifyCurrentSeat || liveBuyin) && !snapshot) throw new Error("receipt_unavailable");
        if (snapshot) {
          setHydratedReceipt(snapshot);
          setProofScope(scope); setProofError(null);
        }
      } catch {
        if (current && (verifyCurrentSeat || liveBuyin) && currentScope.current === scope) {
          setProofScope(null);
          setProofError({ scope, message: "Chưa xác minh được trạng thái phiếu. Hãy tải lại trước khi sử dụng hoặc xuất phiếu." });
        }
      } finally {
        if (current && liveBuyin) timer = setTimeout(() => void refresh(), 5000);
      }
    };
    void refresh();
    return dispose;
  }, [open, receipt?.receiptCode, supabase, scope, readRetry, liveBuyin, verifyCurrentSeat]);

  const displayReceipt = useMemo(() => requiresProof
    ? proofScope === scope ? hydratedReceipt : null
    : hydratedReceipt ?? receipt, [hydratedReceipt, receipt, proofScope, scope, requiresProof]);

  const verifyForExport = async (lifetime: object | null) => {
    if (!requiresProof || !receipt || !displayReceipt) return;
    let latest: SeatReceiptData;
    if (floorContext) latest = await fetchFloorSeatTicketWithClient(supabase, floorContext, receipt.receiptCode);
    else {
      const snapshot = await readBuyinTicket(supabase, receipt, verifyCurrentSeat);
      if (!snapshot) throw new Error("receipt_unavailable");
      latest = snapshot;
    }
    if (currentScope.current !== scope || dialogLifetime.current !== lifetime) throw new Error("Phạm vi phiếu đã thay đổi.");
    if (["seatHistory", "receiptCode", "tableNumber", "seatNumber", "startingStack", "playerName", "tournamentName", "status", "qrValue", "totalPay", "completedAt", "confirmationCode", "funding"].some((field) =>
      JSON.stringify(latest[field as keyof SeatReceiptData]) !== JSON.stringify(displayReceipt[field as keyof SeatReceiptData]))) {
      throw new Error("Nội dung phiếu đã thay đổi. Hãy xác minh lại trước khi in.");
    }
  };
  const failProof = (cause: unknown, lifetime: object | null) => {
    if (currentScope.current !== scope || dialogLifetime.current !== lifetime) return;
    setProofScope(null);
    setProofError({ scope, message: `Chưa thể xuất phiếu (${cause instanceof Error ? cause.message : "lỗi xác minh"}).` });
  };

  const printReceipt = async () => {
    if (!ref.current || !displayReceipt || exportRun.current) return;
    const lifetime = dialogLifetime.current;
    const win = window.open("", "_blank", "width=420,height=680");
    if (!win) {
      toast.error(t("seatReceipt.printError"));
      return;
    }
    if (requiresProof) {
      const operation = {};
      exportRun.current = operation;
      setBusy(true);
      try {
        await verifyForExport(lifetime);
        if (currentScope.current !== scope || dialogLifetime.current !== lifetime || exportRun.current !== operation) { win.close(); return; }
      } catch (cause) {
        win.close(); failProof(cause, lifetime); return;
      } finally {
        if (exportRun.current === operation) { exportRun.current = null; setBusy(false); }
      }
      if (!ref.current) { win.close(); return; }
    }
    win.document.write(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${floorContext ? "Seat Transfer Receipt" : "Buy-in Receipt"}</title>` +
        `<style>@page{size:80mm auto;margin:0}html,body{width:80mm;margin:0;padding:0;background:#fff}body{display:block}section{margin:0!important;border:0!important;border-radius:0!important;max-width:80mm!important;break-inside:avoid}</style>` +
        `</head><body>${ref.current.outerHTML}</body></html>`,
    );
    win.document.close();
    win.document.title = displayReceipt?.confirmationCode ?? displayReceipt?.receiptCode ?? "Receipt";
    win.focus();
    // Let the browser lay out the inline SVG before printing.
    setTimeout(() => currentScope.current === scope && dialogLifetime.current === lifetime ? win.print() : win.close(), 250);
  };

  const downloadPdf = async () => {
    if (!ref.current || !displayReceipt || exportRun.current) return;
    const lifetime = dialogLifetime.current;
    const operation = {};
    exportRun.current = operation;
    setBusy(true);
    if (requiresProof) {
      try { await verifyForExport(lifetime); }
      catch (cause) {
        failProof(cause, lifetime);
        if (exportRun.current === operation) { exportRun.current = null; setBusy(false); }
        return;
      }
      if (currentScope.current !== scope || dialogLifetime.current !== lifetime || exportRun.current !== operation) return;
    }
    try {
      const html2canvasMod = await import("html2canvas").catch(() => null);
      const jspdfMod = await import("jspdf").catch(() => null);
      if (currentScope.current !== scope || dialogLifetime.current !== lifetime || exportRun.current !== operation || !ref.current) return;
      if (!html2canvasMod || !jspdfMod) throw new Error("pdf-libs-missing");

      const html2canvas = html2canvasMod.default;
      const jsPDF = jspdfMod.jsPDF ?? (jspdfMod as { default?: typeof jspdfMod.jsPDF }).default;
      if (!jsPDF) throw new Error("jspdf-missing");

      const canvas = await html2canvas(ref.current, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
      if (currentScope.current !== scope || dialogLifetime.current !== lifetime || exportRun.current !== operation) return;
      if (verifyCurrentSeat) {
        try { await verifyForExport(lifetime); }
        catch (cause) { failProof(cause, lifetime); return; }
        if (currentScope.current !== scope || dialogLifetime.current !== lifetime || exportRun.current !== operation) return;
      }
      const imgData = canvas.toDataURL("image/png");

      // Captured at scale 2 → divide back to CSS px, then convert to mm.
      const wMm = (canvas.width / 2) * PX_TO_MM;
      const hMm = (canvas.height / 2) * PX_TO_MM;
      const pdf = new jsPDF({ orientation: wMm > hMm ? "l" : "p", unit: "mm", format: [wMm, hMm] });
      pdf.addImage(imgData, "PNG", 0, 0, wMm, hMm);
      const filenameCode = (displayReceipt.confirmationCode ?? displayReceipt.receiptCode ?? "buyin")
        .replace(/[^A-Za-z0-9_-]/g, "_");
      pdf.save(`receipt-${filenameCode}.pdf`);
    } catch {
      // Fall back to the print window if the PDF libs are unavailable.
      if (currentScope.current === scope && dialogLifetime.current === lifetime && exportRun.current === operation) {
        exportRun.current = null;
        setBusy(false);
        void printReceipt();
      }
    } finally {
      if (exportRun.current === operation) { exportRun.current = null; setBusy(false); }
    }
  };

  const playerSeat = playerView && displayReceipt?.tableNumber != null && displayReceipt.seatNumber != null
    ? t("seatReceipt.tableSeat", { table: displayReceipt.tableNumber, seat: displayReceipt.seatNumber })
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="mb-[env(safe-area-inset-bottom)] grid max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[420px] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden p-4 sm:max-h-[90vh] sm:p-6">
        <DialogHeader>
          <DialogTitle>{floorContext ? "Phiếu chuyển ghế" : t("seatReceipt.title")}</DialogTitle>
          <DialogDescription className={playerSeat ? "text-lg font-semibold text-foreground" : "text-xs"}>
            {playerView ? playerSeat ?? t("seatReceipt.title") : floorContext ? "Xác minh đúng entry và phiên bàn trước khi in. Không phải chứng từ thu tiền." : t("seatReceipt.dialogDesc")}
          </DialogDescription>
        </DialogHeader>

        {requiresProof && proofError?.scope === scope ? <div role="alert" className="text-sm text-destructive">{proofError.message}
          <Button variant="outline" onClick={() => setReadRetry((value) => value + 1)}>Xác minh lại</Button></div>
          : requiresProof && !displayReceipt ? <div role="status" className="text-sm text-muted-foreground">Đang xác minh phiếu…</div> : null}
        {displayReceipt ? (
          <div className="min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain py-2">
            <div className="flex justify-center">
              <SeatReceipt ref={ref} {...displayReceipt} />
            </div>
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={printReceipt} disabled={!displayReceipt || busy}>
            <Printer className="w-4 h-4 mr-1" /> {t("seatReceipt.print")}
          </Button>
          <Button onClick={downloadPdf} disabled={!displayReceipt || busy}>
            {busy ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Download className="w-4 h-4 mr-1" />} {t("seatReceipt.downloadPdf")}
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("seatReceipt.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
