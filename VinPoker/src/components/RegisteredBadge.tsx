import { Button } from "@/components/ui/button";
import {isPendingRegistrationRequest, partialRegistrationAmounts} from "@/components/tournament/seat/buyinReceiptCore";
import { formatVND } from '@/lib/format';
import { useCallback, useEffect, useRef, useState } from "react";
import {z} from 'zod';
import { AnimatePresence, motion } from "framer-motion";
import { BadgeCheck, Hourglass, Loader2, Ticket } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {observeTrackerContextRead} from '@/lib/tournament/observeTrackerContextRead';
import { SeatReceiptDialog } from "@/components/tournament/seat/SeatReceiptDialog";
import { fetchBuyinReceipt, toSeatReceiptData, type BuyinReceiptSnapshot } from "@/components/tournament/seat/buyinReceipt";

type Registration = {
  id: string;
  status: string;
  tournamentName: string;
  usedFreeRake: boolean;
};

const PAYMENT_STATUS_VI: Record<NonNullable<BuyinReceiptSnapshot['payment_state']>, string> = {
  unverified: "Chưa xác minh đăng ký",
  partial: "Hàng chờ đăng ký",
  paid_waiting_seat: "Đã đăng ký",
  confirmed: "Đã đăng ký",
  refunded: "Đã hoàn tiền",
};
const PAYMENT_NOTICE_VI: Record<NonNullable<BuyinReceiptSnapshot['payment_state']>, string> = {
  unverified: "Chưa xác minh được thanh toán. Hãy tải lại phiếu để kiểm tra trạng thái đăng ký.",
  partial: "Chưa thanh toán đủ. Yêu cầu đang trong hàng chờ đăng ký.",
  paid_waiting_seat: "Đã nhận đủ thanh toán. Đang chờ xếp chỗ và cấp phiếu buy-in.",
  confirmed: "Đã xác nhận, đang cấp phiếu xếp chỗ.",
  refunded: "Thanh toán đã được hoàn. Đăng ký này không còn được tính là đã thanh toán.",
};

/**
 * Mobile entry point for the same server-backed buy-in receipt used by staff.
 * The badge never generates a code or calculates payment/seat state locally.
 */
export function RegisteredBadge({placement='floating',tournamentId}:{tournamentId?:string;placement?:'floating'|'inline'}) {
  const { user,loading,authError } = useAuth();
  return user&&!loading&&!authError?<ActorRegisteredBadge key={JSON.stringify([user.id,tournamentId])} actorId={user.id} tournamentId={tournamentId} placement={placement}/>:null;
}

const registrationsSchema=z.array(z.object({id:z.string().min(1),status:z.enum(['pending','confirmed']),tournament_id:z.string().min(1),used_free_rake:z.boolean().nullish()}));
const tournamentsSchema=z.array(z.object({id:z.string().min(1),name:z.string().nullable(),status:z.string().min(1)}));
function ActorRegisteredBadge({actorId,placement,tournamentId}:{actorId:string;tournamentId?:string;placement:'floating'|'inline'}){
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [open, setOpen] = useState(false);
  const [receipt, setReceipt] = useState<BuyinReceiptSnapshot | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [registrationError,setRegistrationError]=useState<string|null>(null);
  const [receiptError,setReceiptError]=useState<string|null>(null);
  const lastVerified = useRef<{id:string;state:BuyinReceiptSnapshot["payment_state"]} | null>(null);
  const [receiptRetry,setReceiptRetry]=useState(0);
  const request=useRef(0),transport=useRef<AbortController|null>(null);
  const invalidateRegistrationRead=useCallback(()=>{request.current++;transport.current?.abort();},[]);

  const fetchRegistration = useCallback(async () => {
    const generation=++request.current;
    transport.current?.abort();const controller=new AbortController();transport.current=controller;
    try {
    const result=await observeTrackerContextRead((async()=>{
    const query = supabase
      .from("tournament_registrations")
      .select("id, status, tournament_id, used_free_rake")
      .eq("player_id", actorId);
    if (tournamentId) query.eq("tournament_id", tournamentId);
    const { data,error } = await query.in("status", ["pending", "confirmed"])
      .order("created_at", { ascending: false })
      .limit(8).abortSignal(controller.signal);
    if(error)throw error;
    if(generation!==request.current)throw Error('stale_read');
    const registrations = registrationsSchema.parse(data).filter(row => !tournamentId || row.tournament_id === tournamentId);
    if (!registrations.length) {
      return null;
    }

    const tournamentIds = Array.from(new Set(registrations.map((row) => row.tournament_id).filter(Boolean)));
    const { data: tournaments,error:tournamentError } = await supabase
      .from("tournaments")
      .select("id, name, status")
      .in("id", tournamentIds).abortSignal(controller.signal);
    if(tournamentError)throw tournamentError;
    const tournamentById = new Map(tournamentsSchema.parse(tournaments).map((row) => [row.id, row]));
    if(tournamentIds.some(id=>!tournamentById.has(id)))throw Error('tournament_metadata_missing');
    const active = registrations.find((row) => !["completed", "cancelled"].includes(tournamentById.get(row.tournament_id)?.status ?? ""));
    if (!active) {
      return null;
    }

    return {
      id: active.id,
      status: active.status,
      usedFreeRake: active.used_free_rake === true,
      tournamentName: tournamentById.get(active.tournament_id)?.name ?? "Giải đấu",
    };
    })());
    if(generation===request.current){setReceipt(null);setReceiptError(null);setRegistration(result);setRegistrationError(null);}
    }catch{if(generation===request.current)setRegistrationError('Không tải được đăng ký. Chưa xác minh được trạng thái giải.');}
    finally{controller.abort();if(transport.current===controller)transport.current=null;}
  }, [actorId,tournamentId]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "hidden") void fetchRegistration();
    };
    const retire = () => {
      invalidateRegistrationRead();
      setRegistration(null);
      setRegistrationError(null);
      setReceipt(null);
      setOpen(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") retire();
      else refresh();
    };
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) { retire(); refresh(); }
    };
    refresh();
    window.addEventListener("vinpoker:registration-changed", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onRestore);
    return () => {
      invalidateRegistrationRead();
      window.removeEventListener("vinpoker:registration-changed", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onRestore);
    };
  }, [fetchRegistration,invalidateRegistrationRead]);

  useEffect(() => {
    let current = true;
    const registrationId = registration?.id;
    if (!registrationId) {
      setReceipt(null);
      setReceiptLoading(false);
      setReceiptError(null);
      return () => { current = false; };
    }
    setReceiptLoading(true);
    setReceipt(null);setReceiptError(null);
    void fetchBuyinReceipt({ registrationId }).then((snapshot) => {
      if (!current) return;
      const matched = snapshot?.registration_id && snapshot.registration_id !== registrationId ? null : snapshot;
      setReceipt(matched);
      if (tournamentId && matched?.registration_id === registrationId && matched.payment_state) {
        const prior = lastVerified.current;
        lastVerified.current = {id:registrationId,state:matched.payment_state};
        if (prior?.id === registrationId && prior.state !== matched.payment_state) {
          window.dispatchEvent(new CustomEvent("vinpoker:receipt-changed", {
            detail:{actorId,tournamentId,registrationId},
          }));
        }
      }
      setReceiptError(matched?null:'Chưa xác minh được phiếu. Hãy thử tải lại; chưa kết luận trạng thái thanh toán.');
      setReceiptLoading(false);
    }).catch(()=>{if(current){setReceiptLoading(false);setReceiptError('Chưa xác minh được phiếu. Hãy thử tải lại; chưa kết luận trạng thái thanh toán.');}});
    return () => { current = false; };
  }, [registration,receiptRetry,actorId,tournamentId]);

  // Cashier payments happen in a separate session. Re-read the registration too
  // so a newly committed waiver and its receipt stay in the same refresh cycle.
  useEffect(() => {
    if (!open || registrationError || receiptLoading || receiptError || receipt?.status !== "pending"
      || (receipt.payment_state !== "partial" && receipt.payment_state !== "unverified")) return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") void fetchRegistration();
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [open, registrationError, receiptLoading, receiptError, receipt, fetchRegistration]);

  const floatingBottom = tournamentId ? "bottom-[calc(160px+env(safe-area-inset-bottom))]" : "bottom-[calc(140px+env(safe-area-inset-bottom))]";
  if(registrationError)return <div role="alert" className={`${placement==='inline'?'mb-3':'fixed left-3 right-3 z-50 '+floatingBottom} rounded-lg border border-warning/40 bg-background p-3 text-sm ${tournamentId ? "md:static md:mb-3" : "md:hidden"}`}>
    <p>{registrationError}</p><button type="button" className="mt-2 underline" onClick={()=>void fetchRegistration()}>Thử tải lại đăng ký</button>
  </div>;

  if (!registration) return null;

  const confirmedReceipt = receipt?.status === "confirmed" && receipt.receipt_code
    ? toSeatReceiptData(receipt)
    : null;
  const paymentState = receipt?.payment_state ?? "unverified";
  const paidAmount = paymentState === "paid_waiting_seat" && receipt?.registration_id === registration.id
    && receipt.remaining_amount === 0 && receipt.received_amount === receipt.total_pay
    && Number.isSafeInteger(receipt.received_amount) && (receipt.received_amount ?? 0) > 0
    ? receipt.received_amount : null;
  const partial = partialRegistrationAmounts(receipt, registration.id);
  const paid = paymentState === "confirmed" || paymentState === "paid_waiting_seat";
  // A pending request can exist before the first movement. Keep payment unverified in the dialog.
  const pendingRequest = isPendingRegistrationRequest(receipt);
  const registrationLabel = receiptLoading ? "Đang xác minh đăng ký"
    : pendingRequest ? "Hàng chờ đăng ký" : PAYMENT_STATUS_VI[paymentState];

  return (
    <>
      <AnimatePresence>
        <motion.button
          key="reg-pill"
          type="button"
          onClick={() => {
            setReceipt(null);
            setReceiptLoading(true);
            setReceiptError(null);
            setOpen(true);
            setReceiptRetry(value=>value+1);
          }}
          initial={{ opacity: 0, y: 8, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.9 }}
          transition={{ type: "spring", stiffness: 420, damping: 26 }}
          className={`${placement==='inline'?'mb-3 inline-flex':'fixed inset-x-0 mx-auto w-fit min-h-11 z-50 flex '+floatingBottom} items-center gap-1 rounded-full border border-primary/40 bg-primary px-3 py-1 text-[11px] font-bold text-primary-foreground shadow-lg shadow-primary/30 ${tournamentId ? "md:static md:mb-3 md:mx-0 md:text-sm" : "md:hidden"}`}
          aria-label="Xem phiếu đăng ký"
        >
          {paid ? <BadgeCheck className="h-3.5 w-3.5" /> : <Hourglass className="h-3.5 w-3.5" />} {registrationLabel}
        </motion.button>
      </AnimatePresence>

      {confirmedReceipt ? (
        <SeatReceiptDialog open={open} onOpenChange={setOpen} receipt={confirmedReceipt} />
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="mb-[env(safe-area-inset-bottom)] w-[calc(100%-1.5rem)] max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-primary" /> Phiếu đăng ký
              </DialogTitle>
              <DialogDescription className="sr-only">Trạng thái đăng ký và phiếu buy-in được đọc lại từ máy chủ.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="font-semibold">{registration.tournamentName}</div>
              <span className="inline-flex rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                {registrationLabel}
              </span>
              {receiptLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải phiếu...</div>
              ) : receiptError ? <div role="alert" className="rounded-lg border border-warning/40 p-3 text-sm text-warning">
                <p>{receiptError}</p><button type="button" className="mt-2 underline" onClick={()=>setReceiptRetry(value=>value+1)}>Thử tải lại phiếu</button>
              </div> : (
                <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2.5 text-warning">
                  <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
                  <p className="text-sm">{PAYMENT_NOTICE_VI[paymentState]}</p>
                </div>
              )}
              {(pendingRequest || partial) && !receiptLoading && !receiptError && receipt?.registration_id === registration.id
                && receipt.total_pay != null && Number.isSafeInteger(receipt.total_pay) && (
                <div className="space-y-1 rounded-lg border p-3 text-sm">
                  <p className="text-muted-foreground">Tổng phí đã chốt khi đăng ký</p>
                  <p className="text-lg font-semibold tabular-nums">{formatVND(receipt.total_pay)}</p>
                  {partial && (
                    <dl className="space-y-1 tabular-nums">
                      <div className="flex flex-wrap justify-between gap-x-2"><dt>Đã nhận</dt><dd>{formatVND(partial.received)}</dd></div>
                      <div className="flex flex-wrap justify-between gap-x-2 font-semibold"><dt>Còn thiếu</dt><dd>{formatVND(partial.remaining)}</dd></div>
                    </dl>
                  )}
                  {receipt.reference_code && (
                    <p>Mã tra cứu tại quầy <code className="select-all break-all">{receipt.reference_code}</code></p>
                  )}
                </div>
              )}
              {paymentState === "paid_waiting_seat" && receipt?.status === "pending"
                && receipt.registration_id === registration.id && !receiptLoading && !receiptError && (
                <Button type="button" variant="outline" className="w-full min-h-11"
                  onClick={() => setReceiptRetry(value => value + 1)}>
                  Kiểm tra ghế
                </Button>
              )}
              {paidAmount != null && !receiptLoading && !receiptError && (
                <div className="space-y-1 rounded-lg border p-3 text-sm">
                  <p className="text-muted-foreground">Đã thanh toán cho lượt này</p>
                  <p className="text-lg font-semibold tabular-nums">{formatVND(paidAmount)}</p>
                  {receipt?.status === "pending" && receipt.reference_code && (
                    <p>Mã tra cứu tại quầy <code className="select-all break-all">{receipt.reference_code}</code></p>
                  )}
                  {registration.usedFreeRake && <p className="text-primary">Đã miễn rake</p>}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
