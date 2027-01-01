import { useTranslation } from "react-i18next";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFnbMenu, type FnbMenuItem } from "@/hooks/useFnbMenu";
import { useFnbLinkTargets } from "@/hooks/useFnbLinkTargets";
import { formatVND } from "@/lib/format";
import { FEATURES } from "@/lib/featureFlags";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, ShoppingBag, Gift, Loader2, Plus, Minus, Receipt } from "lucide-react";

// A2 picker sentinels — Radix Select needs a non-empty item value, so "walk-in" / "no player" get
// their own tokens rather than "" (which Select reserves internally in some versions).
const menuText = (value: string) => value.trim().toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").normalize("NFC");
const WALKIN = "__walkin__";
const NO_PLAYER = "__none__";

export type NewOrder = {
  table_label: string | null;
  customer_name: string | null;
  note: string | null;
  client_request_id: string;
  // resolved lines: menu_item_id + qty drive the RPC; name/price drive the confirm dialog preview.
  items: { menu_item_id: string; qty: number; name_snapshot: string; unit_price_snapshot: number }[];
  subtotal_vnd: number;
  // A2 — soft links (reporting-only). Exactly one of {table_ref, table_label} is meaningful: a real
  // pick clears the free-text label; walk-in leaves table_ref null and keeps the free-text label.
  table_ref?: string | null;
  player_ref?: string | null;
};

/**
 * Counter cart builder (presentational — parent owns fnb_create_order via onSubmit). Category chips →
 * active menu tiles (tap to add) → cart with +/- steppers → optional table/customer → submit.
 * IDEMPOTENCY: one crypto.randomUUID() per cart (ref), reused on every submit attempt; parent bumps
 * `resetKey` ONLY after a successful create → the cart clears + a fresh crid is minted for the next
 * order. A failed create keeps the same crid (the retry is idempotent on fnb_orders UNIQUE).
 */
export function OrderEntryPanel({ clubId, submitting, resetKey, onSubmit, onSubmitComp, onInvalidateComp }: {
  clubId: string; submitting: boolean; resetKey: number;
  onSubmit: (o: NewOrder) => void;
  onInvalidateComp?: () => void;
  onSubmitComp?: (o: NewOrder) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, isLoading, isError: menuError, refetch: reloadMenu } = useFnbMenu(clubId);
  const cats = data?.categories ?? [];
  const items = useMemo(() => (data?.items ?? []).filter((m) => m.is_active), [data]);

  // A failed target read is not a verified empty list. Walk-in orders remain independent.
  const { data: linkTargets, isLoading: linksLoading, isError: linksError, refetch: reloadLinks } = useFnbLinkTargets(clubId);
  const tables = linkTargets?.tables ?? [];
  const players = linkTargets?.players ?? [];
  // A player can legitimately have multiple rows. Select a displayed location, never the first
  // player_id match. Indistinguishable/unknown locations cannot be safely auto-linked.
  const playerLocations = useMemo(() => {
    const rows = (linkTargets?.players ?? []).map(player => ({
      player, key: JSON.stringify([player.player_id, player.table_id, player.seat_number,
        player.seat_id ?? null, player.entry_id ?? null, player.table_session_id ?? null]),
    }));
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.key, (counts.get(row.key) ?? 0) + 1);
    return rows.filter(row => counts.get(row.key) === 1 && row.player.table_id
      && (linkTargets?.tables ?? []).some(table => table.id === row.player.table_id));
  }, [linkTargets?.players, linkTargets?.tables]);
  const unresolvedLocations = players.length - playerLocations.length + (linkTargets?.unavailable_player_count ?? 0);
  const unresolvedTables = linkTargets?.unavailable_table_count ?? 0;

  const [activeCat, setActiveCat] = useState<string>("all");
  const [cart, setCart] = useState<Record<string, { id: string; name: string; price_vnd: number; qty: number }>>({});
  const [table, setTable] = useState("");
  const [customer, setCustomer] = useState("");
  const [tablePick, setTablePick] = useState<string>(WALKIN);
  const [playerPick, setPlayerPick] = useState<string>(NO_PLAYER);
  const crid = useRef<string>(crypto.randomUUID());

  // parent bumps resetKey after a successful create → clear cart + mint a new idempotency key.
  useEffect(() => {
    if (resetKey === 0) return;
    setQuery(""); setActiveCat("all");
    setCart({}); setTable(""); setCustomer(""); crid.current = crypto.randomUUID();
    setTablePick(WALKIN); setPlayerPick(NO_PLAYER);
  }, [resetKey]);

  // picking a seated player auto-fills their current table (the player IS at that table already).
  const pickPlayer = (locationKey: string) => {
    setPlayerPick(locationKey);
    if (locationKey === NO_PLAYER) return;
    const p = playerLocations.find(row => row.key === locationKey)?.player;
    if (p?.table_id) setTablePick(p.table_id);
  };

  // Keep what the operator saw. A refetch must never silently drop or reprice a line.
  const active = new Map(items.map(m => [m.id, m]));
  const lines = Object.values(cart);
  const changes = lines.filter(line => {
    const latest = active.get(line.id);
    return !latest || latest.name !== line.name || latest.price_vnd !== line.price_vnd;
  });
  const stale = new Set(changes.map(line => line.id));
  const add = ({id, name, price_vnd}: FnbMenuItem) => {
    if (submitting || stale.has(id)) return;
    setCart(c => ({ ...c, [id]: { id, name, price_vnd, qty: (c[id]?.qty ?? 0) + 1 } }));
  };
  const remove = (id: string, all = false) => setCart(c => {
    if (!c[id] || submitting) return c;
    const next = { ...c };
    if (all || c[id].qty === 1) delete next[id];
    else next[id] = { ...c[id], qty: c[id].qty - 1 };
    return next;
  });
  const accept = ({id, name, price_vnd}: FnbMenuItem) => {
    setCart(c => c[id] && !submitting ? { ...c, [id]: { ...c[id], name, price_vnd } } : c);
  };
  const subtotal = lines.reduce((s, m) => s + m.price_vnd * m.qty, 0);
  const totalLabel = changes.length ? t("fnbCart.review") : formatVND(subtotal);
  const term = menuText(query);
  const shown = items.filter(m => (activeCat === "all" || m.category_id === activeCat) &&
    (!term || menuText(m.name).includes(term)));
  const count = lines.reduce((n, item) => n + item.qty, 0);

  const hasRealTable = FEATURES.fnbTableLink && tablePick !== WALKIN;
  const hasRealPlayer = FEATURES.fnbTableLink && playerPick !== NO_PLAYER;
  const selectedPlayer = playerLocations.find(row => row.key === playerPick)?.player;
  const linksUnavailable = FEATURES.fnbTableLink && (linksLoading || linksError || !linkTargets);
  const invalidSelectedLink = (hasRealTable && (linksUnavailable || !tables.some(t => t.id === tablePick)))
    || (hasRealPlayer && (linksUnavailable || !selectedPlayer || selectedPlayer.table_id !== tablePick));

  const buildOrder = (): NewOrder => ({
    table_label: hasRealTable ? null : (table.trim() || null),
    customer_name: customer.trim() || null,
    note: null,
    client_request_id: crid.current,
    items: lines.map((m) => ({
      menu_item_id: m.id, qty: m.qty, name_snapshot: m.name, unit_price_snapshot: m.price_vnd,
    })),
    subtotal_vnd: subtotal,
    table_ref: hasRealTable ? tablePick : null,
    player_ref: hasRealPlayer ? selectedPlayer?.player_id ?? null : null,
  });

  const needsReview = changes.length > 0 || isLoading || menuError || !data || invalidSelectedLink;
  const blocked = !lines.length || submitting || needsReview;
  useLayoutEffect(() => {
    if (needsReview) onInvalidateComp?.();
  }, [needsReview, onInvalidateComp]);

  const submit = () => { if (blocked) return; onSubmit(buildOrder()); };
  const submitComp = () => { if (blocked) return; onSubmitComp?.(buildOrder()); };

  if (isLoading) {
    return <Card className="p-5"><div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> {t("fnbCart.loading")}</div></Card>;
  }
  if (menuError || !data) {
    return <Card role="alert" className="space-y-3 p-5"><p>{t("fnbCart.menuError")}</p><Button variant="outline" onClick={()=>void reloadMenu()}>{t("fnbCart.menuRetry")}</Button></Card>;
  }
  if (!items.length && !lines.length) {
    return <Card className="p-5 text-sm text-muted-foreground">{t("fnbCart.empty")}</Card>;
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="min-w-0 space-y-3 p-3 sm:p-4">
        <label className="flex min-h-11 items-center gap-2 rounded-xl border bg-background px-3 focus-within:ring-2 focus-within:ring-primary">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input type="search" ref={search} value={query} onChange={e => setQuery(e.target.value)}
            placeholder={t("fnbCart.search")} aria-label={t("fnbCart.search")} autoComplete="off"
            className="min-w-0 flex-1 scroll-mt-24 bg-transparent text-base outline-none" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {[{ id: "all", name: t("common.all") }, ...cats.filter(c => c.is_active)].map(c => (
            <button key={c.id} type="button" onClick={() => setActiveCat(c.id)} aria-pressed={activeCat === c.id}
              className="min-h-11 max-w-full rounded-xl border px-3 py-1.5 text-sm [overflow-wrap:anywhere] aria-pressed:bg-[#841226] aria-pressed:text-white">
              {c.name}
            </button>
          ))}
        </div>
        {!shown.length && <p role="status" className="py-3 text-sm text-muted-foreground">{t("fnbCart.noMatch")}</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {shown.map(m => (
            <button key={m.id} type="button" disabled={submitting || stale.has(m.id)} onClick={() => add(m)}
              className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border bg-background/60 p-3 text-left transition-colors hover:border-primary/50 motion-reduce:transition-none">
              <span className="text-sm font-medium leading-snug [overflow-wrap:anywhere]">{m.name}</span>
              <span className="flex w-full flex-wrap items-center justify-between gap-1 text-sm font-medium tabular-nums">
                <span className="max-w-full [overflow-wrap:anywhere]">{formatVND(m.price_vnd)}</span>
                {cart[m.id] ? <span className="rounded-lg bg-[#841226] px-2 py-0.5 text-xs text-white">× {cart[m.id].qty}</span>
                  : <Plus aria-hidden className="size-4 text-primary" />}
              </span>
            </button>
          ))}
        </div>
        {count > 0 && <Button type="button" onClick={() => heading.current?.focus()}
          className="sticky bottom-4 z-10 h-auto min-h-12 w-full flex-wrap justify-between gap-2 whitespace-normal shadow-lg lg:hidden">
          <span className="flex items-center gap-2"><ShoppingBag aria-hidden className="size-4" />{t("fnbCart.jump", { count })}</span>
          <span className="tabular-nums">{totalLabel}</span>
        </Button>}
      </Card>

      <Card className="flex min-w-0 flex-col p-4 [overflow-wrap:anywhere]">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 tabIndex={-1} ref={heading} className="scroll-mt-24 font-semibold">{t("fnbCart.order")}</h3>
          <Button variant="ghost" type="button" className="min-h-11 lg:hidden" onClick={() => search.current?.focus()}>
            {t("fnbCart.more")}
          </Button>
        </div>
        {FEATURES.fnbTableLink && (linksError ? (
          <div role="alert" className="mb-3 text-sm text-destructive">
            {t("fnbCart.linkError")}
            <Button variant="outline" size="sm" className="mt-2 h-auto min-h-11 max-w-full whitespace-normal" onClick={() => void reloadLinks()}>{t("fnbCart.linkRetry")}</Button>
          </div>
        ) : linksUnavailable ? (
          <div role="status" className="mb-3 text-sm text-muted-foreground">{t("fnbCart.linksLoading")}</div>
        ) : invalidSelectedLink ? (
          <div role="alert" className="mb-3 text-sm text-destructive">{t("fnbCart.linkChanged")}</div>
        ) : null)}
        {FEATURES.fnbTableLink && !linksUnavailable && unresolvedLocations > 0 && (
          <div role="alert" className="mb-3 text-sm text-destructive">
            {t("fnbCart.seats", { count: unresolvedLocations })}
          </div>
        )}
        {FEATURES.fnbTableLink && !linksUnavailable && unresolvedTables > 0 && (
          <div role="alert" className="mb-3 text-sm text-destructive">
            {t("fnbCart.tables", { count: unresolvedTables })}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 mb-3">
          <div>
            <Label className="text-xs text-muted-foreground">{t("fnbWorkspace.table")}</Label>
            {FEATURES.fnbTableLink ? (
              <>
                <Select value={tablePick} onValueChange={value => { setTablePick(value); setPlayerPick(NO_PLAYER); }} disabled={linksUnavailable}>
                  <SelectTrigger aria-label={t("fnbWorkspace.table")} className="bg-card border-border text-foreground min-h-11 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card border-border text-foreground">
                    <SelectItem value={WALKIN}>{t("fnbCart.walkin")}</SelectItem>
                    {tables.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{t.table_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {tablePick === WALKIN && (
                  <Input value={table} onChange={(e) => setTable(e.target.value)} aria-label={t("fnbWorkspace.table")} placeholder={t("fnbWorkspace.table") + " 3"}
                    className="bg-card border-border text-foreground min-h-11 mt-1" />
                )}
              </>
            ) : (
              <Input value={table} onChange={(e) => setTable(e.target.value)} aria-label={t("fnbWorkspace.table")} placeholder={t("fnbWorkspace.table") + " 3"}
                className="bg-card border-border text-foreground min-h-11" />
            )}
          </div>
          <div><Label className="text-xs text-muted-foreground">{t("fnbCart.guest")}</Label>
            <Input value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label={t("fnbCart.guest")} placeholder={t("fnbCart.optional")}
              className="bg-card border-border text-foreground min-h-11" /></div>
          {FEATURES.fnbTableLink && (players.length > 0 || hasRealPlayer) && (
            <div className="col-span-2">
              <Label className="text-xs text-muted-foreground">{t("fnbCart.player")}</Label>
              <Select value={playerPick} onValueChange={pickPlayer} disabled={linksUnavailable}>
                <SelectTrigger aria-label={t("fnbCart.player")} className="bg-card border-border text-foreground min-h-11 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border text-foreground">
                  <SelectItem value={NO_PLAYER}>— {t("fnbCart.noPlayer")} —</SelectItem>
                  {playerLocations.map(({player: p, key}) => (
                    <SelectItem key={key} value={key}>
                      {p.name}{p.table_name ? ` · ${p.table_name}${p.seat_number ? ` #${p.seat_number}` : ""}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <div className="flex-1 space-y-2 min-h-[60px]">
          {lines.length === 0 ? (
            <div className="text-xs text-muted-foreground py-6 text-center">{t("fnbCart.add")}</div>
          ) : lines.map((m) => {
            const latest = active.get(m.id);
            if (stale.has(m.id)) return (
              <div key={m.id} role="alert" className="space-y-2 rounded-xl border border-primary/60 bg-primary/5 p-3 text-sm">
                <p className="font-semibold">{m.qty} × {m.name} · {formatVND(m.price_vnd)}</p>
                <p>{latest ? <>{t("fnbCart.changed")} · {latest.name} · {formatVND(latest.price_vnd)}</> : t("fnbCart.unavailable")}</p>
                <div className="flex flex-wrap gap-2">
                  {latest && <Button type="button" disabled={submitting} className="min-h-11 h-auto whitespace-normal" onClick={() => accept(latest)}>
                    {t("fnbCart.update")}
                  </Button>}
                  <Button type="button" variant="outline" disabled={submitting} className="min-h-11 h-auto whitespace-normal" onClick={() => remove(m.id, true)}>
                    {t("fnbCart.remove")}
                  </Button>
                </div>
              </div>
            );
            if (!latest) return null;
            return (
              <div key={m.id} className="flex flex-wrap items-center gap-2 border-t py-2">
                <div className="min-w-0 flex-1 basis-28">
                  <div className="text-sm font-medium">{m.name}</div>
                  <div className="text-sm text-muted-foreground tabular-nums">{formatVND(m.price_vnd)}</div>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="outline" type="button" aria-label={t("fnbCart.minus", { name: m.name })} className="size-11" disabled={submitting} onClick={() => remove(m.id)}><Minus className="w-3 h-3" /></Button>
                  <span className="min-w-6 text-center font-semibold tabular-nums">{m.qty}</span>
                  <Button size="icon" variant="outline" type="button" aria-label={t("fnbCart.plus", { name: m.name })} className="size-11" disabled={submitting} onClick={() => add(latest)}><Plus className="w-3 h-3" /></Button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="border-t border-border mt-3 pt-3 space-y-2">
          <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="text-muted-foreground">{t("fnbCart.total")}</span><span className="font-mono font-semibold">{totalLabel}</span></div>
          <Button className="h-auto min-h-12 w-full whitespace-normal" disabled={blocked} onClick={submit}>
            {submitting ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Receipt className="w-4 h-4 mr-1" />}
            {t("fnbCart.create")}
          </Button>
          {FEATURES.fnbComp && onSubmitComp && (
            <Button variant="outline" className="h-auto min-h-11 w-full whitespace-normal border-border text-muted-foreground hover:text-foreground" disabled={blocked} onClick={submitComp}>
              <Gift className="w-4 h-4 mr-1" /> {t("fnbCart.comp")}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
