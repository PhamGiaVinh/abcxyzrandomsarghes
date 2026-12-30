import { useEffect, useId, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { issuanceArgs, readIssuanceIntent, readIssuanceState, settleIssuanceIntent, validIssuanceCount, validateIssuanceReceipt, type IssuanceIntent, type IssuanceScope } from "@/lib/chipIssuanceIntent";
import { waitForManualPlayerResponse } from "@/lib/floorManualPlayerIntent";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type {AcquireChipSetupWrite} from '@/lib/chipSetupWriteGate';
type Props = { actorId: string | null; clubId: string | null; tournamentId: string;
  templates: { id: string; name: string; issued_count: number }[]; coupling: boolean; opsStarted: boolean;
  busy: boolean; setBusy: (value: boolean) => void; reload: () => void;acquireWrite?:AcquireChipSetupWrite };
async function request(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await waitForManualPlayerResponse<{ data: unknown; error: unknown }>((supabase as any).rpc(name, args));
  if (error) throw Error("ISSUANCE_TRANSPORT_UNVERIFIED");
  return data;
}
export function IssuanceCard(props: Props) {
  const { t } = useTranslation();
  if (!props.actorId || !props.clubId) return <p role="alert">{t("chipIssue.scope")}</p>;
  return <ScopedIssuanceCard key={JSON.stringify([props.actorId, props.clubId, props.tournamentId])} {...props} actorId={props.actorId} clubId={props.clubId} />;
}
function ScopedIssuanceCard({ actorId, clubId, tournamentId, templates, coupling, opsStarted, busy, setBusy, reload,acquireWrite }: Props & { actorId: string; clubId: string }) {
  const { t, i18n } = useTranslation();
  const prefix = useId();
  const format = (value: number) => value.toLocaleString(i18n.resolvedLanguage || i18n.language);
  const [states, setStates] = useState<Record<string, { count: number; revision: number }>>({});
  const [intents, setIntents] = useState<Record<string, IssuanceIntent>>({});
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [generation, setGeneration] = useState(0);
  const active = useRef(false), alive = useRef(false);
  const activeRelease=useRef<(()=>void)|null>(null);
  const templateIds = JSON.stringify(templates.map(t => t.id));
  const scope = (templateId: string): IssuanceScope => ({ actorId, clubId, tournamentId, templateId });
  const journalKey = (id: string) => `vinpoker:issuance-pending:${JSON.stringify([actorId, clubId, tournamentId, id])}`;
  useEffect(() => { alive.current = true; return () => { alive.current = false; activeRelease.current?.();activeRelease.current=null; }; }, [setBusy]);
  useEffect(() => {
    let disposed = false;
    setStates({}); setLoadError(null);
    const ids = JSON.parse(templateIds) as string[];
    try {
      const saved: Record<string, IssuanceIntent> = {};
      for (const id of ids) {
        const raw = sessionStorage.getItem(journalKey(id));
        if (raw !== null) { const i = readIssuanceIntent(raw, scope(id)); if (!i.resolved) saved[id] = i; }
      }
      setIntents(saved); setBlocked(false);
    } catch { setBlocked(true); setError("chipIssue.journal"); return; }
    void Promise.all(ids.map(async id => {
      const data = await request("get_chip_issuance_state_v1", { p_stack_template_id: id, p_expected_actor: actorId });
      return [id, readIssuanceState(data, scope(id))] as const;
    })).then(rows => { if (!disposed) setStates(Object.fromEntries(rows)); })
      .catch(() => { if (!disposed) setLoadError("chipIssue.load"); });
    return () => { disposed = true; };
  }, [actorId, clubId, tournamentId, templateIds, generation]);
  function finish(i: IssuanceIntent, receipt: unknown) {
    const proof = validateIssuanceReceipt(i, receipt);
    if (proof.status === "unknown") { setError("chipIssue.unknown"); return; }
    settleIssuanceIntent(sessionStorage, journalKey(i.templateId), i);
    setIntents(old => { const next = { ...old }; delete next[i.templateId]; return next; });
    setValues(old => { const next = { ...old }; delete next[i.templateId]; return next; });
    if (proof.status === "rejected") setError(({ STALE_STATE: "chipIssue.stale", INVENTORY_NEGATIVE: "chipIssue.negative", IDEMPOTENCY_CONFLICT: "chipIssue.conflict" } as Record<string, string>)[proof.error] ?? "chipIssue.rejected");
    else toast.success(t(proof.coupled ? "chipIssue.coupled" : "chipIssue.saved"));
    setGeneration(g => g + 1); reload(); // Always read current state; old receipt is not current inventory.
  }
  async function run(templateId: string, reconcile: boolean) {
    if (active.current || busy || blocked) return;
    const prior = intents[templateId], state = states[templateId];
    if (reconcile && !prior) return;
    const count = Number(values[templateId] ?? state?.count);
    if (!prior && (!state || values[templateId]?.trim() === "" || !validIssuanceCount(count))) { setError("chipIssue.invalid"); return; }
    const i = prior ?? { ...scope(templateId), count, revision: state.revision, requestId: crypto.randomUUID() };
    const acquired=acquireWrite?.();if(acquireWrite&&!acquired)return;
    const release=acquired??(()=>setBusy(false));
    try {
      const raw = sessionStorage.getItem(journalKey(templateId));
      if (raw !== null) {
        const current = readIssuanceIntent(raw, scope(templateId));
        if (prior ? current.resolved || JSON.stringify(current) !== JSON.stringify(i)
          : !current.resolved) throw Error("ISSUANCE_JOURNAL_CHANGED");
      }
      const serialized = JSON.stringify(i);
      sessionStorage.setItem(journalKey(templateId), serialized);
      if (sessionStorage.getItem(journalKey(templateId)) !== serialized) throw Error("ISSUANCE_JOURNAL_WRITE_FAILED");
    } catch { release();setBlocked(true); setError("chipIssue.storage"); return; }
    setIntents(old => ({ ...old, [templateId]: i }));
    active.current = true;activeRelease.current=release;if(!acquireWrite)setBusy(true); setError(null);
    try {
      const result = await request(reconcile ? "get_chip_issuance_receipt_v1" : "chip_ops_set_issuance_v2", issuanceArgs(i));
      if (!alive.current) return;
      if (reconcile) {
        const envelope = result as { status?: string; result?: unknown } | null;
        if (envelope?.status !== "committed") { setError("chipIssue.missing"); return; }
        finish(i, envelope.result);
      } else finish(i, result);
    } catch { if (alive.current) setError("chipIssue.network"); }
    finally { active.current = false;if(activeRelease.current===release)activeRelease.current=null;release(); }
  }
  return <Card className="min-w-0 border-border [overflow-wrap:anywhere]">
    <CardHeader className="gap-2 pb-3">
      <CardTitle className="text-base text-foreground">{t(coupling ? "chipIssue.title" : "chipIssue.simple")}</CardTitle>
      <p className="text-sm text-muted-foreground">{t("chipIssue.note")}</p>
      {opsStarted && <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
        <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <div>{t("chipIssue.started")}</div>
      </div>}
      {(error || loadError) && <p role="alert" className="text-sm font-medium text-destructive">{t(error || loadError!)}</p>}
      <Button className="h-auto min-h-11 max-w-full self-start whitespace-normal" variant="outline" disabled={busy}
        onClick={() => { setError(null); setGeneration(g => g + 1); }}>{t("chipIssue.reload")}</Button>
    </CardHeader>
    <CardContent className="space-y-4">
      {templates.map(template => {
        const { id, name } = template;
        const pending = intents[id], state = states[id];
        const raw = pending ? String(pending.count) : values[id] ?? String(state?.count ?? template.issued_count);
        const valid = raw.trim() !== "" && validIssuanceCount(Number(raw));
        const delta = coupling && state && !pending && valid ? Number(raw) - state.count : 0;
        const description = prefix + "-" + id;
        return <section key={id} className="grid min-w-0 gap-3 border-t border-border pt-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-end">
          <div className="min-w-0">
            <h4 className="mb-2 font-semibold">{name}</h4>
            <label className="block text-sm text-muted-foreground">
              {t("chipIssue.target")}
              <Input aria-label={t("chipIssue.label", {name})} aria-describedby={description}
                aria-invalid={!!state && !pending && !valid} type="number" inputMode="numeric" min={0} step={1}
                value={raw} className="mt-1 min-h-11 min-w-0 text-base font-semibold tabular-nums text-foreground"
                disabled={busy || blocked || !!pending || !state}
                onChange={e => setValues(old => ({ ...old, [id]: e.target.value }))} />
            </label>
            <div id={description} className="mt-2 space-y-1 text-sm tabular-nums" aria-live="polite">
              <p className="text-muted-foreground">{state
                ? t("chipIssue.current", {value: format(state.count)})
                : t("chipIssue.unverified")}</p>
              {pending ? <p className="font-medium">{t("chipIssue.pending")}</p>
                : state && !valid ? <p className="text-destructive">{t("chipIssue.invalid")}</p>
                : delta !== 0 ? <p className="font-semibold">{t(delta > 0 ? "chipIssue.issue" : "chipIssue.collect", {value: format(Math.abs(delta))})}</p>
                : null}
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-2 md:self-center">
            {pending && <Button className="h-auto min-h-11 whitespace-normal" disabled={busy || blocked}
              onClick={() => void run(id, true)}>{t("chipIssue.check", {name})}</Button>}
            <Button className="h-auto min-h-11 whitespace-normal" variant={pending ? "outline" : "default"}
              disabled={busy || blocked || (!pending && !state)}
              onClick={() => void run(id, false)}>{t(pending ? "chipIssue.resend" : "chipIssue.save", {name})}</Button>
          </div>
        </section>;
      })}
    </CardContent>
  </Card>;
}
