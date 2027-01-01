import { useOperationalCapabilities } from "@/hooks/useOperationalCapabilities";
import { useEffect,useRef,useState } from "react";
import { Navigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { FEATURES } from "@/lib/featureFlags";
import { formatVND } from "@/lib/format";
import { mapFnbError } from "@/lib/fnbErrors";
import {parseFnbPaymentQuote,fnbQuotePaymentOutcome,type FnbPaymentQuote} from '@/lib/fnbPaymentQuote';
import {waitForManualPlayerResponse} from '@/lib/floorManualPlayerIntent';
import {FnbConfirmPaymentDialog} from '@/components/fnb/FnbConfirmPaymentDialog';
import { useAuth } from "@/hooks/useAuth";
import { useFnbClubs } from "@/hooks/useFnbClubs";
import { FnbClubReadError } from "@/components/fnb/FnbClubReadError";
import { useFnbLinkTargets } from "@/hooks/useFnbLinkTargets";
import { useFnbServeQueue, type FnbServeOrder } from "@/hooks/useFnbServe";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Wallet, Bell } from "lucide-react";

/**
 * F&B GUEST-ORDER SERVER SURFACE (/fnb/serve) — the "phục vụ đến bàn thu tiền mặt" queue. Phone-first.
 * Shows TABLE-source CASH orders still pending (guest QR orders paying by cash); the server walks to
 * the table, reviews a current server quote, then explicitly confirms its hash.
 * Realtime drops paid orders off. Gate: fnbModule && fnbGuestOrder, role isFnbServer || owner/admin.
 */
export default function FnbServe() {
  if (!FEATURES.fnbModule || !FEATURES.fnbGuestOrder) return <Navigate to="/" replace />;
  return <FnbServeInner />;
}

function FnbServeInner() {
  const { user,session,loading: authLoading } = useAuth();
  const { clubs, error: clubError, reload: reloadClubs } = useFnbClubs();
  const [clubId, setClubId] = useState("");
  const access = useOperationalCapabilities();
  const activeClub = clubs?.find(club => club.id === clubId)?.id ?? clubs?.[0]?.id;
  const actorId=user?.id??'',accessToken=session?.access_token??'';
  const canServe = Boolean(activeClub&&actorId&&accessToken&&(access.hasFacet("can_fnb_server", activeClub) || access.hasFacet("can_fnb_cashier", activeClub))); // server re-enforces
  const isOperator = access.allows("fnb");

  if (clubError) return <FnbClubReadError message={clubError} onRetry={reloadClubs} />;
  if (access.error) return <FnbClubReadError message="Chưa xác minh được quyền F&B. Vui lòng tải lại trang." onRetry={() => window.location.reload()} />;
  if (authLoading || access.loading || clubs === null) {
    return <div className="container mx-auto max-w-2xl px-4 py-6 space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (!isOperator) {
    return <div className="container mx-auto max-w-2xl px-4 py-6"><Card><CardContent className="py-6 text-sm text-muted-foreground">Khu vực phục vụ F&amp;B chỉ dành cho nhân viên.</CardContent></Card></div>;
  }
  if (clubs.length === 0) {
    return <div className="container mx-auto max-w-2xl px-4 py-6"><Card><CardContent className="py-6 text-sm text-muted-foreground">Bạn chưa được gán vào câu lạc bộ F&amp;B nào.</CardContent></Card></div>;
  }


  return (
    <div className="container mx-auto max-w-2xl px-4 py-6 space-y-4">
      <div className="vb-masthead vb-work flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2"><Bell className="w-5 h-5 text-primary" /> F&amp;B · Phục vụ</h1>
          <p className="text-xs text-muted-foreground">Mở báo giá hiện tại, thu đúng số tiền rồi xác nhận.</p>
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

      {!canServe && (
        <div className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">
          Bạn chưa có vai trò Phục vụ/Thu ngân — không thể thu tiền (chủ CLB cấp quyền ở Quản trị → Nhân sự).
        </div>
      )}

      <ServeCollection key={JSON.stringify([actorId,activeClub,accessToken,canServe])} actorId={actorId} clubId={activeClub} accessToken={accessToken} canServe={canServe}/>
    </div>
  );
}

type QuoteRpc=(name:'fnb_get_payment_quote_v1'|'fnb_mark_quote_paid_v1',args:Record<string,unknown>)=>{setHeader:(name:string,value:string)=>PromiseLike<{data:unknown;error:{code?:string;message?:string}|null}>};
function ServeCollection({actorId,clubId,accessToken,canServe}:{actorId:string;clubId:string;accessToken:string;canServe:boolean}){
 const qc=useQueryClient(),{data:targets}=useFnbLinkTargets(clubId),[open,setOpen]=useState(false),[target,setTarget]=useState<string|null>(null);
 const [quote,setQuote]=useState<FnbPaymentQuote|null>(null),[loading,setLoading]=useState(false),[paying,setPaying]=useState(false),[error,setError]=useState<string|null>(null),[denied,setDenied]=useState(false);
 const alive=useRef(true),sequence=useRef(0),writing=useRef(false);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;sequence.current++;};},[]);
 const forbidden=(cause:unknown)=>!!cause&&typeof cause==='object'&&['42501','PT403','PGRST301','PGRST302'].includes(String((cause as {code?:unknown}).code));
 const close=()=>{if(writing.current)return;sequence.current++;setOpen(false);setTarget(null);setQuote(null);setError(null);setLoading(false);};
 const deny=()=>{setDenied(true);setOpen(false);setQuote(null);setError(null);};
 const load=async(orderId:string)=>{
  if(!canServe||denied||writing.current)return;const epoch=++sequence.current;setTarget(orderId);setOpen(true);setQuote(null);setError(null);setLoading(true);
  try{const{data,error}=await waitForManualPlayerResponse((supabase.rpc as unknown as QuoteRpc)('fnb_get_payment_quote_v1',{p_order_id:orderId}).setHeader('Authorization',`Bearer ${accessToken}`));
   if(!alive.current||sequence.current!==epoch)return;if(error)throw error;const fresh=parseFnbPaymentQuote(data,{orderId,clubId,actorId});
   if(fresh.source!=='table'||fresh.payment_method!=='cash'||fresh.guest_seat===undefined)throw Error('FNB_QUOTE_DATA_INVALID');setQuote(fresh);
  }catch(cause){if(!alive.current||sequence.current!==epoch)return;if(forbidden(cause))deny();else setError(mapFnbError(cause instanceof Error?cause.message==='FNB_QUOTE_DATA_INVALID'?cause.message:'FNB_QUOTE_READ_UNKNOWN':cause as {message?:string}));
  }finally{if(alive.current&&sequence.current===epoch)setLoading(false);}
 };
 const confirm=async()=>{
  if(!canServe||denied||!quote||quote.status!=='pending'||loading||error||writing.current)return;const displayed=quote;writing.current=true;setPaying(true);
  try{const{data,error}=await waitForManualPlayerResponse((supabase.rpc as unknown as QuoteRpc)('fnb_mark_quote_paid_v1',{p_order_id:displayed.order_id,p_quote_hash:displayed.quote_hash}).setHeader('Authorization',`Bearer ${accessToken}`));
   if(!alive.current)return;if(error)throw error;const outcome=fnbQuotePaymentOutcome(data,displayed);
   if(outcome.kind!=='confirmed'){setQuote(null);if(outcome.kind==='rejected'&&['Forbidden','Unauthorized'].includes(outcome.code))deny();else setError(mapFnbError(outcome.kind==='rejected'?outcome.code:'FNB_MUTATION_UNKNOWN'));return;}
   toast.success(outcome.idempotent?'Đơn đã thu trước đó.':'Đã thu tiền — đơn xuống bếp.');setOpen(false);setQuote(null);setTarget(null);
  }catch(cause){if(!alive.current)return;setQuote(null);if(forbidden(cause))deny();else setError(mapFnbError(cause instanceof Error?'FNB_MUTATION_UNKNOWN':cause as {message?:string}));
  }finally{writing.current=false;if(alive.current){setPaying(false);void qc.invalidateQueries({queryKey:['fnb','serve',clubId]});}}
 };
 const table=quote?.table_ref?targets?.tables.find(t=>t.id===quote.table_ref)?.table_name:undefined;
 return <>
  {denied&&<p role="alert" className="text-sm text-destructive">Quyền thu tiền hoặc phiên đăng nhập đã thay đổi. Tải lại để xác minh.</p>}
  <ServeQueue clubId={clubId} canServe={canServe&&!denied&&!paying} busyId={paying?target:null} onPay={o=>{
   if(o.club_id!==clubId||o.source!=='table'||o.payment_method!=='cash'||o.status!=='pending'){toast.error(mapFnbError('FNB_QUOTE_DATA_INVALID'));return;}void load(o.id);
  }}/>
  <FnbConfirmPaymentDialog order={quote} open={open} onOpenChange={value=>{if(!value)close();}} confirming={paying} onConfirm={()=>void confirm()} loading={loading} error={error} onReload={()=>{if(target)void load(target);}} locationLabel={table?`Bàn: ${table}`:undefined}/>
 </>;
}

function ServeQueue({ clubId, canServe, busyId, onPay }: {
  clubId: string; canServe: boolean; busyId: string | null; onPay: (o: FnbServeOrder) => void;
}) {
  const { data, isLoading, isError, refetch } = useFnbServeQueue(clubId);
  const { data: linkTargets } = useFnbLinkTargets(clubId);
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (isError) return <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 p-4">
    <p className="text-sm text-destructive">Không tải được danh sách đơn cần thu tiền. Chưa thể xác minh trạng thái đơn; hãy tải lại trước khi thu.</p>
    <Button variant="outline" onClick={() => { void refetch(); }}>Thử tải lại đơn</Button>
  </div>;
  const orders = data ?? [];
  if (orders.length === 0) {
    return <div className="rounded-lg border border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">Chưa có đơn nào cần thu tiền mặt.</div>;
  }
  const tableName = (ref: string | null) => (ref ? linkTargets?.tables.find((t) => t.id === ref)?.table_name : null);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      {orders.map((o) => (
        <Card key={o.id} className="min-w-0 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 text-base font-semibold truncate">
              {tableName(o.table_ref) ?? "Bàn"}{o.guest_seat ? ` · Ghế ${o.guest_seat}` : ""}
              {o.customer_name ? ` · ${o.customer_name}` : ""}
            </div>
            <div className="font-mono text-lg font-semibold shrink-0">{formatVND(o.subtotal_vnd)}</div>
          </div>
          <div className="break-words text-sm text-muted-foreground">
            {o.items.map((it) => `${it.qty}× ${it.name_snapshot}`).join(", ") || "—"}
          </div>
          {o.note ? <div className="break-words text-xs text-warning">Ghi chú: {o.note}</div> : null}
          <div className="pt-1">
            <Button className="w-full h-11 bg-success hover:bg-success/90 text-success-foreground"
              disabled={!canServe || busyId === o.id} onClick={() => onPay(o)}>
              {busyId === o.id ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Wallet className="w-4 h-4 mr-1" />}
              Xem báo giá thu tiền
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
