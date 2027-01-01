import { PreparedLineRefund } from "@/components/fnb/PreparedLineRefund";
import { useTranslation } from "react-i18next";
import { useOperationalCapabilities } from "@/hooks/useOperationalCapabilities";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { FEATURES } from "@/lib/featureFlags";
import { formatVND } from "@/lib/format";
import { mapFnbError } from "@/lib/fnbErrors";
import { fnbOrderMutationOutcome, type FnbOrderMutationRpc } from "@/lib/fnbMutationOutcome";
import {parseFnbPaymentQuote,fnbQuotePaymentOutcome,type FnbPaymentQuote} from '@/lib/fnbPaymentQuote';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import { useFnbCreateIntent } from "@/hooks/useFnbCreateIntent";
import { useFnbPendingAmendment } from '@/hooks/useFnbPendingAmendment';
import { FnbPendingAmendmentDialog } from '@/components/fnb/FnbPendingAmendmentDialog';
import { fnbShiftBackend } from "@/lib/fnbShiftIntent";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import type { FnbCreatePayload } from "@/lib/fnbCreateIntent";
import { useAuth } from "@/hooks/useAuth";
import { useFnbClubs } from "@/hooks/useFnbClubs";
import { FnbClubReadError } from "@/components/fnb/FnbClubReadError";
import { useFnbOrders, type FnbOrder } from "@/hooks/useFnbOrders";
import { useFnbLinkTargets, type FnbLinkTargets } from "@/hooks/useFnbLinkTargets";
import { OrderEntryPanel, type NewOrder } from "@/components/fnb/OrderEntryPanel";
import { FnbConfirmPaymentDialog } from "@/components/fnb/FnbConfirmPaymentDialog";
import { FnbReceiptDialog } from "@/components/fnb/FnbReceiptDialog";
import { ShiftReconciliationPanel } from "@/components/fnb/ShiftReconciliationPanel";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Wallet, X } from "lucide-react";

/**
 * F&B counter (/fnb) — create PENDING → read server quote → explicitly confirm its hash.
 * Gate FEATURES.fnbModule && fnbCounter (dark). Pay/cancel buttons gate on the cashier facet for
 * affordance; the server re-enforces. mark_paid can throw RECIPE_REQUIRED / INSUFFICIENT_STOCK — the
 * tx aborts and the order stays PENDING (retryable in "Chờ thanh toán"). Untyped fnb_* client.
 */
export default function FnbCounter() {
  if (!FEATURES.fnbModule || !FEATURES.fnbCounter) return <Navigate to="/" replace />;
  return <FnbCounterInner />;
}

function FnbCounterInner() {
  const { user, session, loading: authLoading, isClubOwner, isAdmin, isFnb, isFnbCashier } = useAuth();
  const { clubs, error: clubError, reload: reloadClubs } = useFnbClubs();
  const [clubId, setClubId] = useState("");
  const access = useOperationalCapabilities({ refreshOnResume: true });
  const activeClub = clubs?.find(club => club.id === clubId)?.id ?? clubs?.[0]?.id;

  const isOperator = access.allows("fnb");
  const canPay = Boolean(activeClub && access.hasFacet("can_fnb_cashier", activeClub)); // affordance only — server re-checks

  if (clubError) return <FnbClubReadError message={clubError} onRetry={reloadClubs} />;
  if (access.error) return <FnbClubReadError message="Chưa xác minh được quyền F&B. Vui lòng tải lại trang." onRetry={() => window.location.reload()} />;
  if (authLoading || access.loading || clubs === null) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-6 space-y-3">
        <Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!isOperator) {
    return <div className="container mx-auto max-w-5xl px-4 py-6"><Card><CardContent className="py-6 text-sm text-muted-foreground">Khu vực quầy F&amp;B chỉ dành cho nhân viên F&amp;B.</CardContent></Card></div>;
  }
  if (clubs.length === 0) {
    return <div className="container mx-auto max-w-5xl px-4 py-6"><Card><CardContent className="py-6 text-sm text-muted-foreground">Bạn chưa được gán vào câu lạc bộ F&amp;B nào.</CardContent></Card></div>;
  }

  let backend='invalid';try{backend=fnbShiftBackend(import.meta.env.VITE_SUPABASE_URL);}catch{/* Mutation hook fails closed. */}
  return <FnbCounterScope key={`${user?.id ?? "anonymous"}:${sessionReadEpoch(session)}:${backend}:${activeClub}:${canPay}`} clubs={clubs}
    actorId={user?.id ?? ''} accessToken={session?.access_token ?? ''} activeClub={activeClub} setClubId={setClubId} canPay={canPay} />;
}

type QuoteRpc=(name:'fnb_get_payment_quote_v1'|'fnb_mark_quote_paid_v1',args:{p_order_id:string;p_quote_hash?:string})=>
 PromiseLike<{data:unknown;error:{code?:string;message?:string}|null}>&{setHeader:(name:string,value:string)=>PromiseLike<{data:unknown;error:{code?:string;message?:string}|null}>};
function FnbCounterScope({clubs,actorId,accessToken,activeClub,setClubId,canPay}: {
  clubs: {id:string;name?:string|null}[];actorId:string;accessToken:string;activeClub:string;setClubId:(id:string)=>void;canPay:boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const current = useRef(true);
  useEffect(() => { current.current=true; return () => { current.current=false; }; }, []);
  const [resetKey, setResetKey] = useState(0);
  const [payOrder, setPayOrder] = useState<FnbPaymentQuote | null>(null);
  const [payTarget,setPayTarget]=useState<string|null>(null);
  const [quoteLoading,setQuoteLoading]=useState(false);
  const [quoteError,setQuoteError]=useState<string|null>(null);
  const [paymentDenied,setPaymentDenied]=useState(false);
  const [amendOrderId,setAmendOrderId]=useState<string|null>(null);
  const quoteSequence=useRef(0),paymentWriting=useRef(false);
  const [payOpen, setPayOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showShipped, setShowShipped] = useState(false);
  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  useEffect(() => {
    if (!canPay) setReceiptOrderId(null);
  }, [canPay]);
  const [compOpen, setCompOpen] = useState(false);
  const [compOrder, setCompOrder] = useState<NewOrder | null>(null);
  const [compReason, setCompReason] = useState("");
  const submittedRequest = useRef<string|null>(null);
  const clearOwnDraft=(requestId:string)=>{
    if(submittedRequest.current!==requestId)return;
    submittedRequest.current=null;
    setResetKey(k=>k+1);setCompOpen(false);setCompOrder(null);setCompReason('');
  };
  const invalidate = () => qc.invalidateQueries({ queryKey: ["fnb", "orders", activeClub] });
  const denied=(cause:unknown)=>!!cause&&typeof cause==='object'&&['42501','PT403','PGRST301','PGRST302'].includes(String((cause as {code?:string}).code));
  const closePayment=(open:boolean)=>{
    if(paymentWriting.current)return;
    setPayOpen(open);
    if(!open){quoteSequence.current++;setPayOrder(null);setPayTarget(null);setQuoteError(null);setQuoteLoading(false);}
  };
  const amendment=useFnbPendingAmendment(actorId,activeClub,accessToken,async(_intent,receipt)=>{
    if(!current.current)return;
    setAmendOrderId(null);closePayment(false);
    await invalidate();if(!current.current)return;
    if(receipt.status==='applied')toast.success('Đã lưu sửa món. Kiểm tra đơn và chỉ dẫn thanh toán hiện tại trước khi thu tiền.');
    else if(receipt.status==='cancelled')toast.success('Đã bỏ yêu cầu sửa chưa ghi. Đơn vẫn giữ nguyên.');
    else toast.error(mapFnbError(receipt.code));
  },()=>{if(current.current){setAmendOrderId(null);closePayment(false);setPaymentDenied(true);}});
  const amendmentBlocks=(id:string)=>amendment.pending?.orderId===id||amendment.busy&&amendOrderId===id;
  const amendmentRecovery=(amendment.pending||amendment.message)&&<Card role="alert" className="min-w-0 p-4 space-y-2 text-sm">
    <p>{amendment.message??'Bản sửa chưa được đối chiếu. Giữ yêu cầu gốc trước khi thu tiền trên đơn này.'}</p>
    {amendment.pending&&<><p className="break-all">Đơn: {amendment.pending.orderId}</p><p className="break-all">Mã sửa: {amendment.pending.requestId}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="min-h-11" disabled={amendment.busy||amendment.blocked} onClick={()=>void amendment.recover()}>Đối chiếu bản sửa</Button>
        <Button variant="outline" className="min-h-11" disabled={!canPay||amendment.busy||amendment.blocked||amendment.readOnlyRecovery} onClick={()=>void amendment.retry()}>Gửi lại cùng bản sửa</Button>
        <Button variant="outline" className="min-h-11" disabled={!canPay||amendment.busy||amendment.blocked||amendment.readOnlyRecovery} onClick={()=>void amendment.cancel()}>Bỏ yêu cầu sửa chưa ghi</Button>
      </div><p className="text-xs text-muted-foreground">Bỏ yêu cầu chỉ ngăn bản sửa chưa ghi. Nếu đã lưu, hệ thống đối chiếu bản đó; không hủy đơn hoặc hoàn tiền.</p></>}
  </Card>;
  const loadQuote=async(orderId:string)=>{
    if(!canPay||paymentWriting.current||!accessToken||amendmentBlocks(orderId))return;
    const sequence=++quoteSequence.current;setPayTarget(orderId);setPayOpen(true);setPayOrder(null);setQuoteError(null);setQuoteLoading(true);
    try{
      const {data,error}=await waitForManualPlayerResponse((supabase.rpc as unknown as QuoteRpc)('fnb_get_payment_quote_v1',{p_order_id:orderId})
        .setHeader('Authorization',`Bearer ${accessToken}`));
      if(!current.current||sequence!==quoteSequence.current)return;
      if(error)throw error;
      setPayOrder(parseFnbPaymentQuote(data,{orderId,clubId:activeClub,actorId}));
    }catch(cause){
      if(!current.current||sequence!==quoteSequence.current)return;
      if(denied(cause)){setPaymentDenied(true);setPayOpen(false);setPayTarget(null);}
      else setQuoteError(mapFnbError(cause instanceof Error
        ?cause.message==='FNB_QUOTE_DATA_INVALID'?cause.message:'FNB_QUOTE_READ_UNKNOWN'
        :cause as {message?:string}));
    }finally{if(current.current&&sequence===quoteSequence.current)setQuoteLoading(false);}
  };
  const journal=useFnbCreateIntent(actorId,activeClub,async(intent,order,resumed)=>{
    clearOwnDraft(intent.requestId);
    await invalidate();if(!current.current)return;
    if(intent.operation==='comp')toast.success(resumed?'Đã đối chiếu đơn COMP. Hãy xem trạng thái hiện tại; không ghi COMP lần nữa.':'Đã ghi COMP — kho đã trừ.');
    else if(resumed)toast.success('Đã đối chiếu đơn. Mở Chờ thanh toán để tải trạng thái và số tiền hiện tại trước khi thu.');
  },intent=>{
    clearOwnDraft(intent.requestId);
    toast.success('Đã hủy yêu cầu chưa ghi. Yêu cầu đến muộn không thể tạo đơn.');
  });
  const creating=journal.busy,comping=journal.busy;
  const payload=(o:NewOrder,operation:'order'|'comp'):FnbCreatePayload=>({source:'counter',table:o.table_label,customer:o.customer_name,note:o.note,
    lines:o.items.map(it=>({menu_item_id:it.menu_item_id,qty:it.qty})),
    ...(operation==='order'?{table_ref:FEATURES.fnbTableLink?o.table_ref??null:null,player_ref:FEATURES.fnbTableLink?o.player_ref??null:null}:{reason:compReason.trim()||null})});

  const createOrder = async (o: NewOrder) => {
    if(!canPay||journal.busy||journal.pending||journal.blocked)return;
    submittedRequest.current=o.client_request_id;
    const result=await journal.submit('order',o.client_request_id,payload(o,'order'));
    if(!result||!current.current||result.resumed||result.order.status!=='pending')return;
    await loadQuote(result.order.id);
  };

  const doPay = async () => {
    if (!canPay||!payOrder||payOrder.status!=='pending'||quoteLoading||quoteError||paymentWriting.current||!accessToken||amendmentBlocks(payOrder.order_id)) return;
    const quote=payOrder;paymentWriting.current=true;
    setPaying(true);
    try {
      const { data, error } = await waitForManualPlayerResponse((supabase.rpc as unknown as QuoteRpc)("fnb_mark_quote_paid_v1",
        { p_order_id: quote.order_id,p_quote_hash:quote.quote_hash }).setHeader('Authorization',`Bearer ${accessToken}`));
      if (!current.current) return;
      if (error) throw error;
      const outcome = fnbQuotePaymentOutcome(data,quote);
      if (outcome.kind !== "confirmed") {
        if(outcome.kind==='rejected'&&['Forbidden','Unauthorized'].includes(outcome.code)){setPaymentDenied(true);setPayOpen(false);}
        setPayOrder(null);setQuoteError(mapFnbError(outcome.kind === "rejected" ? outcome.code : "FNB_MUTATION_UNKNOWN"));
        return;
      }
      toast.success(outcome.idempotent ? "Đơn này đã thu tiền trước đó." : "Đã thu tiền — đơn xuống bếp.");
      setPayOpen(false); setPayOrder(null);
    } catch(cause) {
      if (current.current){
        setPayOrder(null);
        if(denied(cause)){setPaymentDenied(true);setPayOpen(false);setPayTarget(null);}
        else setQuoteError(mapFnbError(cause instanceof Error?'FNB_MUTATION_UNKNOWN':cause as {message?:string}));
      }
    } finally {
      paymentWriting.current=false;
      if(current.current)setPaying(false);
      void invalidate();
    }
  };

  const handleCompClick = (o: NewOrder) => {
    setCompOrder(o); setCompReason(""); setCompOpen(true);
  };

  const doComp = async () => {
    if (!compOrder||journal.busy||journal.pending||journal.blocked) return;
    const draft=compOrder;setCompOpen(false);
    submittedRequest.current=draft.client_request_id;
    await journal.submit('comp',draft.client_request_id,payload(draft,'comp'));
  };

  const payPending = (ord: FnbOrder) => {
    if(ord.payment_method==='bank_transfer')return;
    void loadQuote(ord.id);
  };

  const cancel = async (id: string, reason: string) => {
    if(amendmentBlocks(id))return;
    setBusyId(id);
    try {
      const { data, error } = await (supabase.rpc as unknown as FnbOrderMutationRpc)("fnb_cancel_order", { p_order_id: id, p_reason: reason });
      if (!current.current) return;
      if (error) { toast.error(mapFnbError(error)); return; }
      const outcome = fnbOrderMutationOutcome(data, id);
      if (outcome.kind !== "confirmed") {
        toast.error(mapFnbError(outcome.kind === "rejected" ? outcome.code : "FNB_MUTATION_UNKNOWN"));
        return;
      }
      toast.success(outcome.idempotent ? "Đơn đã được huỷ trước đó." : "Đã huỷ đơn.");
    } catch {
      if (current.current) toast.error(mapFnbError("FNB_MUTATION_UNKNOWN"));
    } finally {
      setBusyId(null);
      void invalidate();
    }
  };

  if(paymentDenied)return <FnbClubReadError message="Quyền thu tiền hoặc phiên đăng nhập đã thay đổi. Tải lại để xác minh quyền hiện tại." onRetry={()=>window.location.reload()}/>;
  return (
    <div className="container mx-auto max-w-5xl px-4 py-6 space-y-4">
      <div className="vb-masthead vb-work flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2"><Wallet className="w-5 h-5 text-primary" /> F&amp;B · Quầy thu ngân</h1>
          <p className="text-xs text-muted-foreground">Gọi món = trả trước. Tạo đơn → thu tiền → đơn xuống bếp.</p>
        </div>
        {clubs.length > 1 && (
          <div className="w-full max-w-xs">
            <Label className="mb-1 block text-xs text-muted-foreground">Câu lạc bộ</Label>
            <Select value={activeClub} onValueChange={setClubId}>
              <SelectTrigger className="bg-card border-border text-foreground"><SelectValue /></SelectTrigger>
              <SelectContent className="bg-card border-border text-foreground">
                {clubs.map((c) => <SelectItem key={c.id} value={c.id}>{c.name ?? c.id}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {!canPay && (
        <div className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">
          Quầy này yêu cầu quyền Thu ngân để tạo đơn, thu tiền hoặc hủy/hoàn. Chủ CLB cấp quyền ở Quản trị → Nhân sự.
        </div>
      )}
      {(journal.pending||journal.message)&&<Card role="alert" className="p-4 space-y-2 text-sm">
        <p>{journal.message??'Yêu cầu tạo đơn chưa được xác minh. Không tạo mã mới.'}</p>
        {journal.pending&&<><p>Mã {journal.pending.operation==='comp'?'COMP':'đơn'}: {journal.pending.requestId}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={journal.busy||journal.blocked} onClick={()=>void journal.recover()}>Đối chiếu đơn</Button>
            <Button variant="outline" disabled={!canPay||journal.busy||journal.blocked||journal.readOnlyRecovery} onClick={()=>void journal.retry()}>Gửi lại cùng mã đơn</Button>
            <Button variant="outline" disabled={!canPay||journal.busy||journal.blocked||journal.readOnlyRecovery} onClick={()=>void journal.cancel()}>Hủy yêu cầu chưa ghi</Button>
          </div></>}
        {journal.pending&&<p className="text-xs text-muted-foreground">Hủy chỉ ngăn yêu cầu chưa ghi. Nếu đơn đã được ghi, hệ thống sẽ đối chiếu đơn đó, không hoàn tác hoặc tự thu tiền.</p>}
      </Card>}
      {!amendOrderId&&amendmentRecovery}

      <Tabs defaultValue="new" className="w-full">
        <TabsList>
          <TabsTrigger value="new">Tạo đơn</TabsTrigger>
          <TabsTrigger value="pending">Chờ thanh toán</TabsTrigger>
          <TabsTrigger value="paid">Đã thu</TabsTrigger>
          {FEATURES.fnbShifts && <TabsTrigger value="shift">Chốt ca</TabsTrigger>}
        </TabsList>

        <TabsContent value="new" className="mt-4">
          <fieldset disabled={!canPay||journal.blocked||journal.busy||!!journal.pending} className="min-w-0">
            <OrderEntryPanel clubId={activeClub} submitting={creating||journal.blocked||!!journal.pending} resetKey={resetKey} onSubmit={createOrder} onSubmitComp={canPay ? handleCompClick : undefined} />
          </fieldset>
        </TabsContent>

        <TabsContent value="pending" className="mt-4">
          <OrdersTab clubId={activeClub} status="pending" emptyText="Không có đơn chờ thanh toán.">
            {(o) => (
              <>
                <Button size="sm" variant="outline" className="border-destructive/40 text-destructive" disabled={!canPay || busyId === o.id || amendmentBlocks(o.id)} onClick={() => cancel(o.id, "Huỷ tại quầy")}>
                  <X className="w-3.5 h-3.5 mr-1" /> Huỷ cả đơn
                </Button>
                {((o.source==='counter'&&o.payment_method==='cash')||(o.source==='table'&&o.payment_method==='bank_transfer'))&&<Button size="sm" variant="outline" disabled={!canPay||busyId===o.id||amendment.busy||amendment.blocked||!!amendment.pending||paying}
                  onClick={()=>{if(canPay&&!amendment.busy&&!amendment.blocked&&!amendment.pending&&!paymentWriting.current){closePayment(false);setAmendOrderId(o.id);}}}>Sửa món</Button>}
                {o.payment_method!=='bank_transfer'&&<Button size="sm" className="bg-success hover:bg-success/90 text-success-foreground" disabled={!canPay || busyId === o.id || amendmentBlocks(o.id)} onClick={() => payPending(o)}>
                  <Wallet className="w-3.5 h-3.5 mr-1" /> Thu tiền
                </Button>}
              </>
            )}
          </OrdersTab>
        </TabsContent>

        <TabsContent value="paid" className="mt-4">
          {canPay && (
            <Button className="mb-3" variant="outline" onClick={() => setShowShipped(value => !value)}>
              {showShipped ? "Quay lại đơn đã thu" : "Xem đơn đã bưng"}
            </Button>
          )}
          <OrdersTab clubId={activeClub} status={canPay && showShipped ? "shipped" : "paid"} canPay={canPay}
            emptyText={canPay && showShipped ? "Chưa có đơn đã bưng." : "Chưa có đơn đã thu."}>
            {(o, refreshing, verifyPaid) => (
              <>
              <Button size="sm" variant="outline" disabled={!canPay} onClick={() => setReceiptOrderId(o.id)}>{t("fnbReceipt.open")}</Button>
              {o.status === "paid" && !o.items.some(it => it.line_status === "cancelled") &&
              <Button size="sm" variant="outline" className="border-destructive/40 text-destructive" disabled={!canPay || refreshing || busyId === o.id} onClick={() => verifyPaid(o, () => cancel(o.id, "Hoàn tại quầy"))}>
                {busyId === o.id ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" /> : <X className="w-3.5 h-3.5 mr-1" />} Huỷ toàn bộ đơn
              </Button>}
              </>
            )}
          </OrdersTab>
        </TabsContent>

        {FEATURES.fnbShifts && (
          <TabsContent value="shift" className="mt-4">
            <ShiftReconciliationPanel clubId={activeClub} canClose={canPay} />
          </TabsContent>
        )}
      </Tabs>

      <FnbConfirmPaymentDialog order={payOrder} open={payOpen} onOpenChange={closePayment} confirming={paying} onConfirm={doPay}
        loading={quoteLoading} error={quoteError} onReload={()=>{if(payTarget)void loadQuote(payTarget);}} />
      {amendOrderId&&<FnbPendingAmendmentDialog key={amendOrderId} actorId={actorId} clubId={activeClub} orderId={amendOrderId} accessToken={accessToken}
        busy={amendment.busy} locked={!!amendment.pending||amendment.blocked} notice={null} recovery={amendmentRecovery}
        onSubmit={draft=>{if(canPay)void amendment.submit(draft);}} onClose={()=>setAmendOrderId(null)}
        onUnavailable={()=>{setAmendOrderId(null);closePayment(false);setPaymentDenied(true);}}/>}
      {canPay && receiptOrderId && <FnbReceiptDialog key={activeClub + receiptOrderId} actorId={actorId} clubId={activeClub} orderId={receiptOrderId} onClose={() => setReceiptOrderId(null)} />}

      {FEATURES.fnbComp && (
        <Dialog open={compOpen} onOpenChange={setCompOpen}>
          <DialogContent className="bg-card border-border text-foreground max-w-sm">
            <DialogHeader>
              <DialogTitle>Comp / Miễn phí</DialogTitle>
            </DialogHeader>
            <DialogDescription className="text-sm text-muted-foreground">
              Xác nhận miễn phí đơn này — tiền không thu, nhưng nguyên liệu vẫn trừ kho và COGS được ghi nhận.
            </DialogDescription>
            {compOrder && (
              <div className="text-xs text-muted-foreground bg-muted/30 rounded p-2 leading-relaxed">
                {compOrder.items.map((it) => `${it.qty}× ${it.name_snapshot}`).join(" · ")}
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Lý do (tuỳ chọn)</Label>
              <Input value={compReason} onChange={(e) => setCompReason(e.target.value)}
                placeholder="vd: Khách VIP, Sự kiện…"
                className="bg-card border-border text-foreground" />
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" className="border-border" onClick={() => setCompOpen(false)}>Huỷ bỏ</Button>
              <Button disabled={comping} onClick={doComp}>
                {comping && <Loader2 className="w-4 h-4 animate-spin mr-1" />}
                Xác nhận COMP
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// A2 — prefer a resolved REAL table/player name over the free-text fallback when a ref is present
// (a ref may point at a table/player no longer in `linkTargets`, e.g. the tournament ended — falls
// back to the free-text label in that case, never shows a blank).
function orderDisplayLabel(o: FnbOrder, linkTargets: FnbLinkTargets | undefined): string {
  const tableName = o.table_ref ? linkTargets?.tables.find((t) => t.id === o.table_ref)?.table_name : undefined;
  const playerName = o.player_ref ? linkTargets?.players.find((p) => p.player_id === o.player_ref)?.name : undefined;
  const atTable = o.source === "table";
  const table = tableName?.trim() || (o.table_label?.trim() ? `Bàn ${o.table_label.trim()}` : null);
  const location = table ?? (atTable ? "Bàn chưa xác định" : "Khách lẻ");
  const place = atTable && o.guest_seat ? `${location} · Ghế ${o.guest_seat}` : location;
  const who = playerName ?? o.customer_name;
  return who ? `${place} · ${who}` : place;
}

function deliveryLabel(item: FnbOrder["items"][number]) {
  if (item.line_status === "cancelled") return "Đã hủy";
  // Cancellation uses shipped_at. Never imply a return when the line fields disagree.
  if (item.line_status === "paid" && item.shipped_at === null) return "Chưa bưng";
  if (item.line_status === "shipped" && item.shipped_at && Number.isFinite(Date.parse(item.shipped_at))) return "Đã bưng";
  return "Cần đối chiếu";
}

function OrdersTab({ clubId, status, emptyText, children, canPay = false }: {
  clubId: string; status: "pending" | "paid" | "shipped"; emptyText: string; canPay?: boolean;
  children: (o: FnbOrder, refreshing: boolean, verifyPaid: (order: FnbOrder, run: () => Promise<void>) => void) => React.ReactNode;
}) {
  const { data, isLoading, isError, isFetching, isPaused, awaitingPaidRefresh, refetch } = useFnbOrders(clubId, [status]);
  const checking = useRef<FnbOrder | null>(null);
  const [verifying, setVerifying] = useState(false);
  useLayoutEffect(() => () => { checking.current = null; }, [clubId, status, canPay, isPaused, awaitingPaidRefresh]);

  // Realtime can miss an update without reporting a disconnect. Verify the displayed receipt on click.
  const verifyPaid = async (order: FnbOrder, run: () => Promise<void>) => {
    if (!canPay || status !== "paid" || verifying || checking.current || isFetching || isPaused || awaitingPaidRefresh) return;
    checking.current = order;
    setVerifying(true);
    try {
      const result = await refetch({ throwOnError: true });
      if (checking.current !== order) return;
      const latest = result.data?.find(row => row.id === order.id && row.club_id === clubId);
      if (!result.isSuccess || result.fetchStatus !== "idle" || !latest || latest.status !== "paid" ||
          latest.paid_at !== order.paid_at || latest.subtotal_vnd !== order.subtotal_vnd ||
          latest.payment_method !== order.payment_method || latest.is_comp !== order.is_comp ||
          latest.items.length !== order.items.length || !order.items.every(item => latest.items.some(next =>
            next.id === item.id && next.menu_item_id === item.menu_item_id && next.line_status === item.line_status && next.shipped_at === item.shipped_at &&
            next.qty === item.qty && next.unit_price_snapshot === item.unit_price_snapshot))) {
        toast.error("Đơn đã thay đổi. Hãy kiểm tra lại trước khi hủy.");
        return;
      }
      await run();
    } catch {
      if (checking.current === order) toast.error("Chưa xác minh được đơn. Chưa gửi yêu cầu hủy.");
    } finally {
      if (checking.current === order) checking.current = null;
      setVerifying(false);
    }
  };
  const { data: linkTargets } = useFnbLinkTargets(clubId);
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (isError) return <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 p-4">
    <p className="text-sm text-destructive">Không tải được danh sách đơn tại quầy. Chưa thể xác minh trạng thái đơn; hãy tải lại trước khi thu hoặc hoàn tiền.</p>
    <Button variant="outline" onClick={() => { void refetch(); }}>Thử tải lại đơn</Button>
  </div>;
  const orders = (data ?? []).filter(o => o.club_id === clubId && o.status === status);
  if (orders.length === 0) {
    return <div className="rounded-lg border border-border bg-muted/20 py-8 text-center text-sm text-muted-foreground">{emptyText}</div>;
  }
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {orders.map((o) => (
        <Card key={status + ":" + o.id} className="min-w-0 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 text-sm font-semibold truncate" title={orderDisplayLabel(o, linkTargets)}>{orderDisplayLabel(o, linkTargets)}</div>
            <div className="font-mono font-semibold shrink-0">{formatVND(o.subtotal_vnd)}</div>
          </div>
          {canPay && status !== "pending" && (
            <dl className="space-y-1 text-xs text-muted-foreground">
              <div><dt>Mã đơn tra kho</dt><dd className="select-all break-all font-mono text-foreground">{o.id}</dd></div>
              {canPay && o.club_id === clubId && (o.status === "paid" || o.status === "shipped") &&
                o.paid_at && o.is_comp === false && o.payment_method === "bank_transfer" && o.reference_code?.trim() && (
                <div><dt>Mã chuyển khoản</dt><dd className="select-all break-all font-mono text-foreground">{o.reference_code}</dd></div>
              )}
            </dl>
          )}
          <div className="break-words text-xs text-muted-foreground">
            {status !== "pending" && o.items.length > 0 ? (
              <ul className="space-y-1">
                {o.items.map((it) => (
                  <li key={it.id}>
                    <span>{it.qty}× {it.name_snapshot} · {deliveryLabel(it)}</span>
                    {Number.isSafeInteger(it.unit_price_snapshot) && it.unit_price_snapshot >= 0 && (
                      <span className="block tabular-nums">Đơn giá {formatVND(it.unit_price_snapshot)}</span>
                    )}
                    {canPay && (it.line_status === "cancelled" ||
                      (o.status === "paid" && o.is_comp === false && it.line_status === "paid" &&
                        it.shipped_at === null && it.unit_price_snapshot > 0 &&
                        o.items.some(other => other.id !== it.id && ["paid", "shipped"].includes(other.line_status)))) && (
                      <PreparedLineRefund orderId={o.id} lineId={it.id} cancelled={it.line_status === "cancelled"}
                        label={it.qty + "× " + it.name_snapshot} onChanged={() => { void refetch(); }} />
                    )}
                  </li>
                ))}
              </ul>
            ) : o.items.map((it) => `${it.qty}× ${it.name_snapshot}`).join(", ") || "—"}
          </div>
          <div className="flex flex-wrap gap-2 justify-end pt-1">{children(o, verifying || isFetching || isPaused || awaitingPaidRefresh, verifyPaid)}</div>
        </Card>
      ))}
    </div>
  );
}
