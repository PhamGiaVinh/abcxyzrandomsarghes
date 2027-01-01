import { useTranslation } from "react-i18next";
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { startLiveReportRefresh } from '@/lib/liveReportRefresh';
import { observeTrackerContextRead } from '@/lib/tournament/observeTrackerContextRead';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { sessionReadEpoch } from '@/lib/sessionReadEpoch';
import { formatVND } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ptStatementReceiptSchema as Receipt, loadPtStatementPayment, retainPtStatementPayment,
  clearPtStatementPayment, submitPtStatementPayment, type PtStatementReceipt as Statement,
  type PtStatementPaymentIntent } from '@/lib/ptStatementPayment';

type Props = { clubId: string; dealerId: string; dealerName: string; onFinalized: () => void; canFinalize?: boolean; canPay: boolean; showSource?: boolean };
type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;

export function PtStatementControl(props: Props) {
  const { user, session } = useAuth();
  if (!user) return null;
  return <ScopedControl key={JSON.stringify([user.id, sessionReadEpoch(session), props.clubId, props.dealerId, props.canPay, props.canFinalize])} {...props} actorId={user.id} />;
}

function ScopedControl({ clubId, dealerId, dealerName, actorId, onFinalized, canFinalize = true, canPay, showSource }: Props & { actorId: string }) {
  const {t} = useTranslation();
  const storageKey = `vinpoker:pt-statement:v1:${actorId}:${clubId}:${dealerId}`;
  const alive = useRef(true);
  const inFlight = useRef(false);
  const readGeneration = useRef(0);
  useLayoutEffect(() => {
    readGeneration.current++;
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const [statement, setStatement] = useState<Statement | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [nextPeriod, setNextPeriod] = useState(false);
  const [paymentPending, setPaymentPending] = useState<PtStatementPaymentIntent | null>(null);
  const [reviewed, setReviewed] = useState<Statement | null>(null);
  const payConfirm = !!reviewed && !!statement && !statement.payment_id
    && statement.statement_id === reviewed.statement_id && statement.request_id === reviewed.request_id
    && statement.statement_hash === reviewed.statement_hash && statement.net_amount_vnd === reviewed.net_amount_vnd
    && !['voided','replaced'].includes(statement.state);
  const [method, setMethod] = useState<'cash' | 'bank'>('cash');
  const [reference, setReference] = useState('');

  async function read(requestId: string | null) {
    const result = await observeTrackerContextRead((supabase.rpc as unknown as Rpc)('get_part_time_payroll_statement_status_v1', {
      p_club_id: clubId, p_dealer_id: dealerId, p_request_id: requestId,
    }));
    if (result.error) throw result.error;
    if (result.data === null) return null;
    const row = Receipt.parse(result.data);
    if (row.club_id !== clubId || row.dealer_id !== dealerId || (requestId && row.request_id !== requestId)) throw new Error('PT_STATEMENT_SCOPE_INVALID');
    return row;
  }

  async function refresh() {
    if (!alive.current || inFlight.current) return;
    // A manual retry may finish before the original poll.
    const generation = ++readGeneration.current;
    setReady(false);
    try {
      const payment = loadPtStatementPayment(sessionStorage, actorId, clubId, dealerId);
      setPaymentPending(payment);
      if (payment) { setMethod(payment.method); setReference(payment.reference ?? ""); }
      const pending = sessionStorage.getItem(storageKey);
      if (pending) z.string().uuid().parse(pending);
      const row = await read(payment?.statement.request_id ?? pending);
      if (payment && (!row || row.statement_id !== payment.statement.statement_id
        || row.statement_hash !== payment.statement.statement_hash)) throw Error('PT_PAYMENT_STATEMENT_CHANGED');
      if (!alive.current || generation !== readGeneration.current) return;
      setStatement(row); setReady(true); setError(null);
    } catch {
      if (!alive.current || generation !== readGeneration.current) return;
      setStatement(null);
      setConfirm(false);
      setNextPeriod(false);
      setReviewed(null);
      setError('ptStatement.readFailed');
    }
  }

  useEffect(() => {
    const stop = startLiveReportRefresh(async () => {
      if (!inFlight.current) await refresh();
    });
    return stop;
    // The parent keys this entire scope by actor, session, club and dealer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finalize() {
    if (inFlight.current || !ready || !canFinalize || paymentPending) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      let request = sessionStorage.getItem(storageKey);
      if (request) z.string().uuid().parse(request);
      if (nextPeriod) {
        const current = await read(null);
        if (!alive.current) return;
        if (!statement?.payment_id || !current?.payment_id || current.statement_id !== statement.statement_id
          || current.payment_id !== statement.payment_id || current.statement_hash !== statement.statement_hash) {
          throw new Error('PT_PREVIOUS_PAYMENT_NOT_VERIFIED');
        }
        request = crypto.randomUUID();
        sessionStorage.setItem(storageKey, request);
        if (sessionStorage.getItem(storageKey) !== request) throw new Error('PT_INTENT_NOT_PERSISTED');
        // Further retries must retain this new request, even if its write response is lost.
        setNextPeriod(false);
      }
      if (!request) {
        request = crypto.randomUUID(); sessionStorage.setItem(storageKey, request);
        if (sessionStorage.getItem(storageKey) !== request) throw new Error('PT_INTENT_NOT_PERSISTED');
      }
      let row = await read(request);
      let writeFailure: unknown = null;
      if (!alive.current) return;
      if (!row) {
        // A missing response is unresolved. Always read the same durable request afterwards.
        try {
          const result = await (supabase.rpc as unknown as Rpc)('finalize_part_time_payroll_statement', {
            p_request_id: request, p_club_id: clubId, p_dealer_id: dealerId,
            p_reason: 'Chốt phiếu PT theo giờ thực tế từ Dealer Swing', p_replaces_statement_id: null,
          });
          writeFailure = result.error;
        } catch (cause) { writeFailure = cause; /* Readback decides whether the server committed. */ }
        if (!alive.current) return;
        row = await read(request);
      }
      if (!alive.current) return;
      if (!row) throw writeFailure ?? new Error('PT_FINALIZATION_UNRESOLVED');
      setStatement(row); setConfirm(false); onFinalized();
    } catch (cause) {
      const code = typeof cause === 'object' && cause !== null && 'message' in cause ? cause.message : null;
      if (alive.current) setError(code === 'PT_LEGACY_MONTHLY_OVERLAP_REQUIRES_REVIEW'
        ? 'ptStatement.overlap'
        : code === 'PT_FINALIZED_STATEMENT_PENDING_PAYMENT'
          ? 'ptStatement.existing'
          : 'ptStatement.unconfirmed');
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function checkPayment() {
    if (!paymentPending || inFlight.current || !ready) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const expected = paymentPending.statement;
      const row = await read(expected.request_id);
      if (!alive.current) return;
      if (!row || row.statement_id !== expected.statement_id || row.statement_hash !== expected.statement_hash
        || row.net_amount_vnd !== expected.net_amount_vnd || ['voided','replaced'].includes(row.state)) throw Error('PT_CHANGED');
      setStatement(row);
      if (!row.payment_id) {
        if (canPay) setReviewed(row);
        else setError('ptReview.noPay');
        return;
      }
      clearPtStatementPayment(sessionStorage, paymentPending);
      setPaymentPending(null); setReviewed(null); onFinalized();
    } catch { if (alive.current) setError('ptReview.unknown'); }
    finally { inFlight.current = false; if (alive.current) setBusy(false); }
  }

  async function pay() {
    if (!canPay || !payConfirm || inFlight.current || !ready || !statement || statement.payment_id) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const intent = retainPtStatementPayment(sessionStorage, paymentPending ?? {
        actorId, statement, method, reference: reference.trim() || null, key: crypto.randomUUID(),
      });
      setPaymentPending(intent);
      const paid = await submitPtStatementPayment((name, args) => (supabase.rpc as unknown as Rpc)(name, args), intent, () => alive.current);
      if (!alive.current) return;
      clearPtStatementPayment(sessionStorage, intent);
      setStatement(paid); setPaymentPending(null); setReviewed(null); onFinalized();
    } catch {
      if (alive.current) { setReviewed(null); setError('ptStatement.paymentUnknown'); }
    } finally {
      inFlight.current = false; if (alive.current) setBusy(false);
    }
  }

  const active = statement && !['voided', 'replaced'].includes(statement.state);
  return <div className="mt-3 min-w-0 space-y-2 border-t border-border pt-3 [overflow-wrap:anywhere] [&>button]:h-auto [&>button]:min-h-11 [&>button]:max-w-full [&>button]:whitespace-normal">
    {active && <div role="status" className="space-y-1 rounded-xl border border-border bg-background/60 p-3 text-sm tabular-nums">
      <p className="font-semibold">{t('ptStatement.finalized')} {formatVND(statement.net_amount_vnd)} · {statement.payment_id ? t('ptStatement.recorded') : t('ptStatement.unpaid')}</p>
      <p>{t('ptStatement.paid')} {formatVND(statement.payment_id ? statement.net_amount_vnd : 0)}</p>
      <p>{t('ptStatement.due')} {formatVND(statement.payment_id ? 0 : statement.net_amount_vnd)}</p>
      {statement.payment_id && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{t('ptStatement.receipt')} {statement.payment_id}</p>}
    </div>}
    {active && statement.payment_id && canFinalize && !paymentPending && <Button size="sm" variant="outline" disabled={busy || !ready} onClick={() => { setNextPeriod(true); setConfirm(true); }}>{t('ptStatement.next')}</Button>}
    {active && canPay && !statement.payment_id && statement.net_amount_vnd > 0 && !paymentPending && <Button size="sm" disabled={busy || !ready} onClick={() => { setReference(""); setMethod("cash"); setReviewed(statement); }}>{t('ptReview.pay')}</Button>}
    {paymentPending && <Button size="sm" variant="outline" disabled={busy || !ready} onClick={() => void checkPayment()}>{t('ptReview.check')}</Button>}
    {error && !confirm && !payConfirm && <p role="alert" className="text-xs text-destructive">{t(error)}</p>}
    {!ready && <Button size="sm" variant="outline" disabled={busy} onClick={() => void refresh()}>{t('ptStatement.reload')}</Button>}
    {statement && !active && <p role="status" className="text-xs">{t('ptStatement.inactive')}</p>}
    {ready && !statement && canFinalize && !paymentPending && <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(true)}>{t('ptStatement.finalize')}</Button>}
    {ready && !statement && !canFinalize && <p className="text-xs text-muted-foreground">{t('ptStatement.owner')}</p>}
    <Dialog open={confirm} onOpenChange={open => { if (!busy) setConfirm(open); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl p-4 [overflow-wrap:anywhere] sm:p-5">
        <DialogHeader className="text-left"><DialogTitle className="pr-6 leading-snug">{t('ptStatement.title', {name: dealerName})}</DialogTitle>
          <DialogDescription>{t('ptStatement.description')}</DialogDescription></DialogHeader>
        {error && <p role="alert" className="text-xs text-destructive">{t(error)}</p>}
        <DialogFooter className="gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal"><Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>{t('ptReview.cancel')}</Button>
          <Button disabled={busy || !ready} onClick={() => void finalize()}>{busy ? t('ptReview.checking') : t('ptStatement.confirm')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={canPay && payConfirm} onOpenChange={open => { if (!busy) setReviewed(open ? statement : null); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-md grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-2xl p-4 sm:p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="pr-6">{t("ptReview.title")}</DialogTitle>
          <DialogDescription className="break-words text-base">{dealerName}</DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-[#e4bb78]/50 bg-gradient-to-br from-[#911229] to-[#420914] px-4 py-3 text-[#fff2dc]">
          <div className="text-sm text-[#f2d399]">{t("ptReview.total")}</div>
          <strong className="text-2xl tabular-nums [overflow-wrap:anywhere]">{statement && formatVND(statement.net_amount_vnd)}</strong>
        </div>
        <label className="space-y-1 text-sm">{t("ptReview.method")}<select aria-label={t("ptReview.method")} value={method} disabled={busy || !!paymentPending}
          onChange={event => setMethod(event.target.value as 'cash' | 'bank')} className="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base">
          <option value="cash">{t("ptReview.cash")}</option><option value="bank">{t("ptReview.bank")}</option>
        </select></label>
        {showSource && <div role="note" className="rounded-xl border border-[#ad8052]/50 bg-[#831223]/10 p-3 text-sm">
          <p className="font-semibold">{t(method === "cash" ? "ptReview.vault" : "ptReview.bank")}</p>
          <p className="mt-1">{t(method === "cash" ? "ptReview.match" : "ptReview.transfer")}</p>
        </div>}
        <label className="space-y-1 text-sm">{t("ptReview.reference")}<input aria-label={t("ptReview.reference")} value={reference} maxLength={200} disabled={busy || !!paymentPending}
          onChange={event => setReference(event.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base" /></label>
        {error && <p role="alert" className="text-xs text-destructive">{t(error)}</p>}
        <DialogFooter className="gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal"><Button variant="outline" disabled={busy} onClick={() => setReviewed(null)}>{t("ptReview.cancel")}</Button>
          <Button disabled={busy || !ready} onClick={() => void pay()}>{busy ? t('ptReview.checking') : paymentPending ? t('ptReview.retry') : t('ptReview.confirm')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
