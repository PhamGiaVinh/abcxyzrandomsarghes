import { useTranslation } from "react-i18next";
import { useFnbVenue } from "@/hooks/useFnbVenue";
import { FnbVenuePicker } from "@/components/fnb/FnbVenuePicker";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { FEATURES } from "@/lib/featureFlags";
import { formatVND } from "@/lib/format";
import { mapFnbError } from "@/lib/fnbErrors";
import { fnbOrderMutationOutcome, type FnbOrderMutationRpc } from "@/lib/fnbMutationOutcome";
import { useAuth } from "@/hooks/useAuth";
import { FnbClubReadError } from "@/components/fnb/FnbClubReadError";
import { useFnbLinkTargets } from "@/hooks/useFnbLinkTargets";
import { useFnbServeQueue, type FnbServeOrder } from "@/hooks/useFnbServe";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Wallet, Bell } from "lucide-react";

/**
 * F&B GUEST-ORDER SERVER SURFACE (/fnb/serve) — the "phục vụ đến bàn thu tiền mặt" queue. Phone-first.
 * Shows TABLE-source CASH orders still pending (guest QR orders paying by cash); the server walks to
 * the table, collects cash, taps "Đã thu" → fnb_mark_paid (M3 allows the server facet for table+cash).
 * Realtime drops paid orders off. Gate: fnbModule && fnbGuestOrder, role isFnbServer || owner/admin.
 */
export default function FnbServe() {
  if (!FEATURES.fnbModule || !FEATURES.fnbGuestOrder) return <Navigate to="/" replace />;
  return <FnbServeInner />;
}

function FnbServeInner() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const { clubs, activeClub, setClubId, invalid, access, error: clubError, reload: reloadClubs } = useFnbVenue("serve");
  const qc = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const canServe = Boolean(activeClub && (access.hasFacet("can_fnb_server", activeClub) || access.hasFacet("can_fnb_cashier", activeClub))); // server re-enforces
  const isOperator = access.allows("fnb");

  if (clubError) return <FnbClubReadError message={clubError} onRetry={reloadClubs} />;
  if (access.error) return <FnbClubReadError message={t("fnbVenue.error")} onRetry={() => window.location.reload()} />;
  if (authLoading || access.loading || clubs === null) {
    return <div className="container mx-auto max-w-2xl px-4 py-6 space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (!isOperator) {
    return <div className="container mx-auto max-w-2xl px-4 py-6"><Card><CardContent className="py-6 text-sm text-muted-foreground">Khu vực phục vụ F&amp;B chỉ dành cho nhân viên.</CardContent></Card></div>;
  }
  if (clubs.length === 0) {
    return <div className="container mx-auto max-w-2xl px-4 py-6"><Card><CardContent className="py-6 text-sm text-muted-foreground">{t("fnbVenue.empty")}</CardContent></Card></div>;
  }


  if (!activeClub) return <div className="container mx-auto max-w-xl space-y-3 px-4 py-6">
    <h1 className="text-lg font-semibold">F&amp;B · {t("fnbVenue.serve")}</h1>
    <FnbVenuePicker clubs={clubs} setClubId={setClubId} invalid={invalid} />
  </div>;

  return (
    <div className="container mx-auto max-w-2xl px-4 py-6 space-y-4">
      <div className="vb-masthead vb-work flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold flex items-center gap-2"><Bell className="w-5 h-5 text-primary" /> F&amp;B · {t("fnbVenue.serve")}</h1>
          <p className="text-xs text-muted-foreground">{t("fnbWorkspace.serviceHint")}</p>
        </div>
        <FnbVenuePicker clubs={clubs} activeClub={activeClub} setClubId={setClubId} />
      </div>

      {!canServe && (
        <div className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-xs text-warning">
          Bạn chưa có vai trò Phục vụ/Thu ngân — không thể thu tiền (chủ CLB cấp quyền ở Quản trị → Nhân sự).
        </div>
      )}

      <ServeQueue key={JSON.stringify([user?.id, activeClub])} clubId={activeClub} canServe={canServe} busyId={busyId} onPay={async (o) => {
        setBusyId(o.id);
        try {
          const { data, error } = await (supabase.rpc as unknown as FnbOrderMutationRpc)("fnb_mark_paid", { p_order_id: o.id });
          const outcome = fnbOrderMutationOutcome(data, o.id);
          if (error || outcome.kind !== "confirmed") {
            toast.error(mapFnbError(error ?? (outcome.kind === "rejected" ? outcome.code : "FNB_MUTATION_UNKNOWN")));
            return;
          }
          toast.success(outcome.idempotent ? "Đơn đã thu trước đó." : "Đã thu tiền — đơn xuống bếp.");
        } catch {
          toast.error(mapFnbError("FNB_MUTATION_UNKNOWN"));
        } finally {
          setBusyId(null);
          void qc.invalidateQueries({ queryKey: ["fnb", "serve", activeClub] });
        }
      }} />
    </div>
  );
}

function ServeQueue({ clubId, canServe, busyId, onPay }: {
  clubId: string; canServe: boolean; busyId: string | null; onPay: (o: FnbServeOrder) => void;
}) {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useFnbServeQueue(clubId);
  const { data: linkTargets } = useFnbLinkTargets(clubId);
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (isError) return <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 p-4">
    <p className="text-sm text-destructive">{t("fnbWorkspace.serveError")}</p>
    <Button variant="outline" onClick={() => { void refetch(); }}>{t("fnbWorkspace.reload")}</Button>
  </div>;
  const orders = data ?? [];
  if (orders.length === 0) {
    return <div className="rounded-lg border border-border bg-muted/20 py-10 text-center text-sm text-muted-foreground">{t("fnbWorkspace.serviceEmpty")}</div>;
  }
  const tableName = (ref: string | null) => (ref ? linkTargets?.tables.find((t) => t.id === ref)?.table_name : null);
  return (
    <div className="grid gap-3">
      {orders.map((o) => (
        <Card key={o.id} className="min-w-0 space-y-3 p-4 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-base min-w-0 font-semibold">
              {tableName(o.table_ref) ?? t("fnbWorkspace.table")}{o.guest_seat ? ` · ${t("fnbWorkspace.seat")} ${o.guest_seat}` : ""}
              {o.customer_name ? ` · ${o.customer_name}` : ""}
            </div>
            <div className="max-w-full text-lg font-semibold tabular-nums">{formatVND(o.subtotal_vnd)}</div>
          </div>
          <div className="text-sm text-muted-foreground">
            {o.items.map((it) => `${it.qty}× ${it.name_snapshot}`).join(", ") || "—"}
          </div>
          {o.note ? <div className="text-xs text-warning">{t("fnbWorkspace.note")} · {o.note}</div> : null}
          <div className="pt-1">
            <Button className="h-auto min-h-11 w-full whitespace-normal"
              disabled={!canServe || busyId === o.id} onClick={() => onPay(o)}>
              {busyId === o.id ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Wallet className="w-4 h-4 mr-1" />}
              {t("fnbWorkspace.cashReceived")}
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
