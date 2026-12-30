import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";

interface Props {
  playerId: string | null;
  playerName?: string;
  avatarUrl?: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

// player_results stores both amounts as non-null whole đồng. A malformed
// amount must never be presented as a verified zero, even in the summary.
const wholeAmount = (value: unknown) =>
  (typeof value === "number" || (typeof value === "string" && /^-?\d+$/.test(value)))
  && Number.isSafeInteger(Number(value));

const fmt = (n: number) =>
  (n < 0 ? "-₫" : "₫") + Math.abs(n).toLocaleString("vi-VN");

export default function PlayerHistoryDialog(props: Props) {
  return <ScopedPlayerHistoryDialog key={JSON.stringify([props.playerId,props.open])} {...props} />;
}

function ScopedPlayerHistoryDialog({ playerId, playerName, avatarUrl, open, onOpenChange }: Props) {
  const { t } = useTranslation();
  const opener = useRef<HTMLButtonElement | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);

  useEffect(() => {
    let active=true;
    const controller=new AbortController();
    setRows([]);setLoading(true);setReadError(false);
    if (!open || !playerId) {setLoading(false);setReadError(true);return ()=>controller.abort();}
    const load=async()=>{try {
    const {data,error}=await observeTrackerContextRead(supabase
      .from("player_results")
      .select("*")
      .eq("player_id", playerId)
      .eq("verified_by_admin", true)
      .order("event_date", { ascending: false }).abortSignal(controller.signal));
    if(!active)return;
    if(error||!Array.isArray(data)||data.some(row=>!row||row.player_id!==playerId||row.verified_by_admin!==true
      || typeof row.id!=="string" || !row.id.trim()
      || (row.tournament_name!=null&&typeof row.tournament_name!=="string")
      || (row.event_date!=null&&typeof row.event_date!=="string")))throw new Error("player_history_unverified");
    setRows(data);
    }catch{if(active)setReadError(true);}finally{controller.abort();if(active)setLoading(false);}};
    void load();
    return ()=>{active=false;controller.abort();};
  }, [open, playerId,readAttempt]);

  const validFields = rows.every(r => wholeAmount(r.prize) && wholeAmount(r.buy_in)
    && (r.position == null || Number.isSafeInteger(r.position)));
  const totalPrize = validFields ? rows.reduce((s, r) => s + Number(r.prize), 0) : NaN;
  const totalBuyIn = validFields ? rows.reduce((s, r) => s + Number(r.buy_in), 0) : NaN;
  const profit = totalPrize - totalBuyIn;
  const unavailable = readError || ![totalPrize, totalBuyIn, profit].every(Number.isSafeInteger);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={() => {
          const active = document.activeElement;
          opener.current = active instanceof HTMLButtonElement ? active : null;
        }}
        onCloseAutoFocus={event => {
          // One controlled dialog serves every row, so there is no single Radix trigger.
          if (!opener.current?.isConnected || document.activeElement?.closest('[role="dialog"]')) return;
          event.preventDefault();
          opener.current.focus({ preventScroll: true });
        }}
        closeLabel={t("playerHistory.close")}
        className="flex max-h-[90dvh] w-[calc(100vw-1rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-xl p-0 motion-reduce:!animate-none [&>button]:right-2 [&>button]:top-2 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
      >
        <DialogHeader className="max-h-[35dvh] shrink-0 overflow-y-auto border-b bg-card px-4 py-3 pr-16 text-left">
          <DialogTitle className="flex items-center gap-3 leading-tight [overflow-wrap:anywhere]">
            {avatarUrl && <img src={avatarUrl} alt="" className="size-10 shrink-0 rounded-full border object-cover" />}
            <span className="min-w-0">{playerName || t("playerHistory.playerFallback")}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">{t("playerHistory.scope")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4 [overflow-wrap:anywhere]">
          {!loading && !unavailable && rows.length > 0 && (
            <dl className="mb-4 grid grid-cols-1 gap-2 rounded-lg border bg-card/60 p-3 tabular-nums">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-sm text-muted-foreground">{t("playerHistory.prizeCount")}</dt>
                <dd className="font-medium">{rows.length}</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-sm text-muted-foreground">{t("playerHistory.totalBuyIn")}</dt>
                <dd className="font-medium">{fmt(totalBuyIn)}</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <dt className="text-sm text-muted-foreground">{t("playerHistory.totalCashout")}</dt>
                <dd className="font-medium">{fmt(totalPrize)}</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 border-t pt-2">
                <dt className="text-sm font-semibold">{t("playerHistory.profitLoss")}</dt>
                <dd className={profit >= 0 ? "font-display text-xl text-primary" : "font-display text-xl text-foreground"}>{fmt(profit)}</dd>
              </div>
            </dl>
          )}

          {loading ? (
            <div role="status" aria-label={t("playerHistory.loading")} className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
          ) : unavailable ? <div className="space-y-3 py-8 text-center"><p role="alert">{t("playerHistory.loadError")}</p><Button type="button" variant="outline" className="min-h-11" onClick={()=>setReadAttempt(value=>value+1)}>{t("playerHistory.retry")}</Button></div> : rows.length === 0 ? (
            <div className="text-center text-sm text-muted-foreground py-8">{t("playerHistory.noVerifiedResults")}</div>
          ) : (
            <>
              {/* Mobile: card list */}
              <div className="sm:hidden divide-y">
                {rows.map((r) => (
                  <div key={r.id} className="py-3 first:pt-0">
                    <div className="text-sm font-semibold leading-tight break-words">
                      {r.tournament_name || "—"}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {r.event_date} {r.position != null && <>· {t("playerHistory.rank")} <span className="text-foreground font-medium">{r.position}</span></>}
                    </div>
                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
                      <div>
                        <div className="text-muted-foreground text-xs">{t("playerHistory.buyIn")}</div>
                        <div className="tabular-nums">{fmt(Number(r.buy_in))}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-muted-foreground text-xs">{t("playerHistory.winnings")}</div>
                        <div className="tabular-nums text-gold font-semibold">{fmt(Number(r.prize))}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop: table */}
              <div className="hidden sm:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("playerHistory.date")}</TableHead>
                      <TableHead>{t("playerHistory.tournament")}</TableHead>
                      <TableHead className="text-right">{t("playerHistory.rank")}</TableHead>
                      <TableHead className="text-right">{t("playerHistory.buyIn")}</TableHead>
                      <TableHead className="text-right">{t("playerHistory.winnings")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap">{r.event_date}</TableCell>
                        <TableCell className="max-w-[220px] break-words">{r.tournament_name}</TableCell>
                        <TableCell className="text-right">{r.position ?? "-"}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">{fmt(Number(r.buy_in))}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums text-gold">{fmt(Number(r.prize))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
