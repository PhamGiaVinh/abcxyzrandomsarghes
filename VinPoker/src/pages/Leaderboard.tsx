import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Trophy, Search, ChevronLeft, ChevronRight, Download, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { exportToExcel } from "@/lib/exportExcel";
import PlayerHistoryDialog from "@/components/PlayerHistoryDialog";
import { useAuth } from "@/hooks/useAuth";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";

const PAGE_SIZE = 20;
const hasDisplayFields = (row: unknown, fields: string[]): row is Record<string, unknown> =>
  row !== null && typeof row === "object" && !Array.isArray(row) && fields.every(field => {
    const value = (row as Record<string, unknown>)[field];
    return value == null || typeof value === "string";
  });

// Numeric columns are NOT NULL; malformed responses must not become zero rankings.
const hasMoneyFields = (row: unknown, fields: string[]) =>
  row !== null && typeof row === 'object' && !Array.isArray(row) && fields.every(field => {
    const value = (row as Record<string, unknown>)[field];
    return (typeof value === 'number' || typeof value === 'string' && value.trim() !== '')
      && Number.isFinite(Number(value));
  });

function RankBadge({ rank }: { rank: number }) {
  const medal = rank === 1 ? "from-[#fff0b8] to-[#eab24e]"
    : rank === 2 ? "from-[#f7f8fb] to-[#b2bac6]"
    : rank === 3 ? "from-[#ffdab5] to-[#c7885e]" : "";
  return (
    <span className={`inline-flex min-w-8 min-h-8 shrink-0 items-center justify-center rounded-full px-1.5 text-sm font-bold tabular-nums ${medal ? "bg-gradient-to-b text-[#361511] " + medal : "text-muted-foreground"}`}>
      {rank}
    </span>
  );
}

const rankTab = "h-full min-h-11 min-w-0 whitespace-normal px-1.5 leading-tight [overflow-wrap:anywhere]";
const filterStyle = "h-auto min-h-11 gap-1 bg-card/50 text-left [&>span]:line-clamp-none [&>span]:min-w-0 [&>span]:[overflow-wrap:anywhere] [&>svg]:shrink-0";

const Leaderboard = () => {
  const { user, session } = useAuth();
  return <ScopedLeaderboard key={JSON.stringify([user?.id, sessionReadEpoch(session)])} />;
};

const ScopedLeaderboard = () => {
  const { t } = useTranslation();
  const { isAdmin } = useAuth();
  const [entries, setEntries] = useState<any[]>([]);
  const [allTime, setAllTime] = useState<any[]>([]);
  const [clubMoney, setClubMoney] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<Record<string, any>>({});
  const [clubs, setClubs] = useState<any[]>([]);
  const [clubFilter, setClubFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"overall" | "club" | "trusted">("overall");

  // Trusted tab
  const [trustedResults, setTrustedResults] = useState<any[]>([]);
  const [timeFilter, setTimeFilter] = useState<"week" | "month" | "all">("all");
  const [sortBy, setSortBy] = useState<"total" | "played" | "avg">("total");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPlayer, setHistoryPlayer] = useState<{ id: string; name: string; avatar: string | null } | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date>(new Date());
  const [readError, setReadError] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    let inFlight: Promise<void> | null = null;
    let queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const canRead = () => document.visibilityState !== 'hidden' && navigator.onLine !== false;
    const readSnapshot = async (signal: AbortSignal) => {
      const cutoff = (() => {
        const d = new Date();
        if (timeFilter === "week") d.setDate(d.getDate() - 7);
        else if (timeFilter === "month") d.setMonth(d.getMonth() - 1);
        else return null;
        return d.toISOString().slice(0, 10);
      })();

      let trustedQuery = supabase.from("player_results").select("*").eq("verified_by_admin", true);
      if (cutoff) trustedQuery = trustedQuery.gte("event_date", cutoff);

      const replies = await Promise.all([
        supabase.from("leaderboard_entries").select("*").abortSignal(signal),
        supabase.from("clubs").select("id,name").eq("status", "approved").abortSignal(signal),
        supabase.from("all_time_money_list").select("*").order("total_winnings", { ascending: false }).abortSignal(signal),
        supabase.from("club_money_list").select("*").order("total_winnings", { ascending: false }).abortSignal(signal),
        trustedQuery.abortSignal(signal),
      ]);
      if (signal.aborted) throw new Error('Leaderboard read cancelled');
      if (replies.some(reply => reply.error || !Array.isArray(reply.data))) throw new Error('Leaderboard read unavailable');
      const [{ data: e }, { data: c }, { data: at }, { data: cm }, { data: tr }] = replies;
      if ([e, at, cm, tr].some(rows => (rows ?? []).some(row => !hasDisplayFields(row, ['player_id', 'display_name', 'club_id'])))
        || (c ?? []).some(row => !hasDisplayFields(row, ['id', 'name']) || typeof row.id !== 'string' || !row.id.trim() || typeof row.name !== 'string')) {
        throw new Error('Leaderboard display rows unavailable');
      }
      if ((e ?? []).some(row => !hasMoneyFields(row, ['winnings', 'cashout']))
        || [...(at ?? []), ...(cm ?? [])].some(row => !hasMoneyFields(row, ['total_winnings']))
        || (tr ?? []).some(row => !hasMoneyFields(row, ['prize']))) {
        throw new Error('Leaderboard monetary rows unavailable');
      }
      const ids = Array.from(new Set([
        ...((e ?? []).map((x: any) => x.player_id)),
        ...((at ?? []).map((x: any) => x.player_id).filter(Boolean)),
        ...((cm ?? []).map((x: any) => x.player_id).filter(Boolean)),
        ...((tr ?? []).map((x: any) => x.player_id).filter(Boolean)),
      ]));
      const profileReply = ids.length
        ? await supabase.from("profiles").select("user_id, display_name, avatar_url").in("user_id", ids).abortSignal(signal)
        : { data: [], error: null };
      if (profileReply.error || !Array.isArray(profileReply.data)) throw new Error('Leaderboard profiles unavailable');
      if (profileReply.data.some(row => !hasDisplayFields(row, ['user_id', 'display_name', 'avatar_url']) || typeof row.user_id !== 'string' || !row.user_id.trim())) {
        throw new Error('Leaderboard profile rows unavailable');
      }
      return {e, c, at, cm, tr, profs: profileReply.data};
    };

    const schedule = () => {
      if (alive && !timer) timer = setTimeout(() => {timer = undefined; void load();}, 200);
    };
    const load = (): Promise<void> => {
      if (!alive) return Promise.resolve();
      if (inFlight) {queued = true; return inFlight;}
      if (!canRead()) {queued = true; setReadError(true); setLoading(false); return Promise.resolve();}
      queued = false;
      const requestController = new AbortController();
      controller = requestController;
      setLoading(true);
      setReadError(false);
      inFlight = Promise.resolve().then(async () => {
        let deadline: ReturnType<typeof setTimeout> | undefined;
        let cancel: (() => void) | undefined;
        try {
          const interrupted = new Promise<never>((_, reject) => {
            cancel = () => reject(new Error('Leaderboard read cancelled'));
            requestController.signal.addEventListener('abort', cancel, {once: true});
            deadline = setTimeout(() => requestController.abort(), 15_000);
          });
          if (!alive || requestController.signal.aborted) return;
          const snapshot = await Promise.race([readSnapshot(requestController.signal), interrupted]);
          if (!alive || requestController.signal.aborted) return;
          setEntries(snapshot.e ?? []);
          setClubs(snapshot.c ?? []);
          setAllTime(snapshot.at ?? []);
          setClubMoney(snapshot.cm ?? []);
          setTrustedResults(snapshot.tr ?? []);
          setProfiles(Object.fromEntries(snapshot.profs.map(p => [p.user_id, p])));
          setLoadedAt(new Date());
        } catch {
          if (alive) setReadError(true);
        } finally {
          clearTimeout(deadline);
          if (cancel) requestController.signal.removeEventListener('abort', cancel);
          requestController.abort();
          inFlight = null;
          if (alive) {setLoading(false); if (queued && canRead()) schedule();}
        }
      });
      return inFlight;
    };
    const refresh = () => {queued = true; if (!inFlight && canRead()) schedule();};
    void load();
    const ch = supabase.channel("lb").on("postgres_changes",
      { event: "*", schema: "public", table: "leaderboard_entries" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "all_time_money_list" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "club_money_list" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "player_results" }, refresh)
      .subscribe();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      alive = false; clearTimeout(timer); controller?.abort();
      void supabase.removeChannel(ch);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [timeFilter, readAttempt]);

  const aggregate = useMemo(() => {
    const filtered = clubFilter === "all" ? entries : entries.filter(e => e.club_id === clubFilter);
    const map: Record<string, { player_id: string; winnings: number; cashout: number }> = {};
    for (const e of filtered) {
      if (!map[e.player_id]) map[e.player_id] = { player_id: e.player_id, winnings: 0, cashout: 0 };
      map[e.player_id].winnings += Number(e.winnings) || 0;
      map[e.player_id].cashout += Number(e.cashout) || 0;
    }
    return Object.values(map).sort((a, b) => b.winnings - a.winnings);
  }, [entries, clubFilter]);

  const trustedAgg = useMemo(() => {
    const map: Record<string, {
      player_id: string;
      played: number;
      cashed: number;
      total: number;
      biggest: number;
    }> = {};
    for (const r of trustedResults) {
      const id = r.player_id;
      if (!id) continue;
      if (!map[id]) map[id] = { player_id: id, played: 0, cashed: 0, total: 0, biggest: 0 };
      map[id].played += 1;
      const prize = Number(r.prize || 0);
      if (prize > 0) {
        map[id].cashed += 1;
        map[id].total += prize;
        if (prize > map[id].biggest) map[id].biggest = prize;
      }
    }
    const arr = Object.values(map);
    arr.sort((a, b) => {
      if (sortBy === "played") return b.played - a.played;
      if (sortBy === "avg") {
        const av = a.cashed ? a.total / a.cashed : 0;
        const bv = b.cashed ? b.total / b.cashed : 0;
        return bv - av;
      }
      return b.total - a.total;
    });
    return arr;
  }, [trustedResults, sortBy]);

  if (loading) return <div role="status" aria-label={t('leaderboardPage.loading')} className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (readError) return <div role="alert" className="py-12 text-center space-y-3">
    <p>{t('leaderboardPage.loadError')}</p>
    <Button variant="outline" onClick={() => setReadAttempt(n => n + 1)}>{t('leaderboardPage.retry')}</Button>
  </div>;

  const fmt = (n: number) => "$" + n.toLocaleString("en-US");
  const fmtVnd = (n: number) => "₫" + Math.round(n).toLocaleString("vi-VN");

  const isOverall = tab === "overall";
  const isTrusted = tab === "trusted";
  const stripVN = (s: string) => (s ?? "").replace(/vietnam/gi, "").replace(/\s+/g, " ").trim();
  const overallList = allTime.map((a, i) => ({
    key: a.id ?? `at-${i}`,
    rank: i + 1,
    name: stripVN((a.player_id && profiles[a.player_id]?.display_name) || a.display_name || ""),
    avatar_url: a.player_id ? profiles[a.player_id]?.avatar_url ?? null : null,
    winnings: Number(a.total_winnings) || 0,
    cashout: null as number | null,
    linked: !!a.player_id,
  }));
  const clubMoneyForSelected = (clubFilter !== "all")
    ? clubMoney.filter((m) => m.club_id === clubFilter)
    : [];
  const clubList = clubMoneyForSelected.length > 0
    ? clubMoneyForSelected.map((a, i) => ({
        key: a.id ?? `cm-${i}`,
        rank: i + 1,
        name: stripVN((a.player_id && profiles[a.player_id]?.display_name) || a.display_name || ""),
        avatar_url: a.player_id ? profiles[a.player_id]?.avatar_url ?? null : null,
        winnings: Number(a.total_winnings) || 0,
        cashout: null as number | null,
        linked: !!a.player_id,
      }))
    : aggregate.map((p, i) => ({
        key: p.player_id ?? `cl-${i}`,
        rank: i + 1,
        name: profiles[p.player_id]?.display_name ?? t("leaderboardPage.fallbackPlayerName"),
        avatar_url: profiles[p.player_id]?.avatar_url ?? null,
        winnings: p.winnings,
        cashout: p.cashout as number | null,
        linked: true,
      }));

  // Trusted list
  const q = search.trim().toLowerCase();
  const trustedList = trustedAgg.map((p, i) => {
    const prof = profiles[p.player_id];
    return {
      key: p.player_id,
      rank: i + 1,
      player_id: p.player_id,
      name: prof?.display_name ?? t("leaderboardPage.fallbackPlayerName"),
      avatar_url: prof?.avatar_url ?? null,
      played: p.played,
      cashed: p.cashed,
      total: p.total,
      avg: p.cashed ? p.total / p.cashed : 0,
      biggest: p.biggest,
    };
  });
  const filteredTrusted = q ? trustedList.filter((p) => p.name.toLowerCase().includes(q)) : trustedList;
  const trustedPages = Math.max(1, Math.ceil(filteredTrusted.length / PAGE_SIZE));
  const trustedSafePage = Math.min(page, trustedPages);
  const trustedPageItems = filteredTrusted.slice((trustedSafePage - 1) * PAGE_SIZE, trustedSafePage * PAGE_SIZE);

  const fullList = isOverall ? overallList : clubList;
  const filteredList = q ? fullList.filter((p) => p.name.toLowerCase().includes(q)) : fullList;
  const totalPages = Math.max(1, Math.ceil(filteredList.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageItems = filteredList.slice(pageStart, pageStart + PAGE_SIZE);

  const handleExportTrusted = () => {
    exportToExcel(
      filteredTrusted,
      [
        { header: t("leaderboardPage.exportColRank"), get: (r) => r.rank, width: 6 },
        { header: t("leaderboardPage.exportColPlayer"), get: (r) => r.name },
        { header: t("leaderboardPage.exportColTournaments"), get: (r) => r.played },
        { header: t("leaderboardPage.exportColCashed"), get: (r) => r.cashed },
        { header: t("leaderboardPage.exportColTotal"), get: (r) => Math.round(r.total) },
        { header: t("leaderboardPage.exportColAvg"), get: (r) => Math.round(r.avg) },
        { header: t("leaderboardPage.exportColBiggest"), get: (r) => Math.round(r.biggest) },
      ],
      "nguoi-choi-uy-tin",
      t("leaderboardPage.exportSheetName"),
    );
  };

  const openHistory = (p: { player_id: string; name: string; avatar_url: string | null }) => {
    setHistoryPlayer({ id: p.player_id, name: p.name, avatar: p.avatar_url });
    setHistoryOpen(true);
  };

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <div className="vb-masthead">
        <div className="space-y-2">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 text-primary">
            <Trophy className="w-3.5 h-3.5 text-primary" />
            <span className="text-xs font-semibold">{t("leaderboardPage.heroBadge")}</span>
          </div>

          {/* Title */}
          <h1>
            {t("leaderboardPage.title")}
          </h1>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as any);
          setPage(1);
          setSearch("");
          if (v === "overall") setClubFilter("all");
          else if (v === "club" && clubFilter === "all" && clubs[0]) setClubFilter(clubs[0].id);
        }}
      >
        <TabsList aria-label={t("leaderboardPage.title")} className="grid h-auto w-full grid-cols-[1fr_1fr_1.35fr] items-stretch sm:grid-cols-3">
          <TabsTrigger value="overall" className={rankTab}>{t("leaderboardPage.overall")}</TabsTrigger>
          <TabsTrigger value="club" className={rankTab}>{t("leaderboardPage.byClub")}</TabsTrigger>
          <TabsTrigger value="trusted" className={rankTab+" gap-1"}>
            <ShieldCheck aria-hidden className="hidden size-4 shrink-0 sm:block" /> {t("leaderboardPage.trustedTab")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overall" className="mt-3">
          <div className="text-xs text-muted-foreground">{t("leaderboardPage.allTimeSubtitle", { n: overallList.length })}</div>
        </TabsContent>

        <TabsContent value="club" className="mt-3">
          <Select value={clubFilter !== "all" ? clubFilter : ""} onValueChange={(v) => { setClubFilter(v); setPage(1); }}>
            <SelectTrigger aria-label={t("leaderboardPage.selectClub")} className={filterStyle}><SelectValue placeholder={t("leaderboardPage.selectClub")} /></SelectTrigger>
            <SelectContent>
              {clubs.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {clubFilter !== "all" && (
            <div className="text-xs text-muted-foreground mt-2">
              {t("leaderboardPage.club")}: <span className="text-gold">{clubs.find(c => c.id === clubFilter)?.name}</span>
            </div>
          )}
        </TabsContent>

        <TabsContent value="trusted" className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Select value={timeFilter} onValueChange={(v: any) => { setTimeFilter(v); setPage(1); }}>
              <SelectTrigger aria-label={t("leaderboardPage.period")} className={filterStyle+" flex-[1_1_7rem]"}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="week">{t("leaderboardPage.timeWeek")}</SelectItem>
                <SelectItem value="month">{t("leaderboardPage.timeMonth")}</SelectItem>
                <SelectItem value="all">{t("leaderboardPage.timeAll")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sortBy} onValueChange={(v: any) => { setSortBy(v); setPage(1); }}>
              <SelectTrigger aria-label={t("leaderboardPage.order")} className={filterStyle+" flex-[2_1_12rem]"}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="total">{t("leaderboardPage.sortByTotal")}</SelectItem>
                <SelectItem value="played">{t("leaderboardPage.sortByPlayed")}</SelectItem>
                <SelectItem value="avg">{t("leaderboardPage.sortByAvg")}</SelectItem>
              </SelectContent>
            </Select>
            {isAdmin && (
              <Button variant="outline" size="sm" onClick={handleExportTrusted} className="gap-1">
                <Download className="w-4 h-4" /> {t("leaderboardPage.exportExcel")}
              </Button>
            )}
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-primary" />
            {t("leaderboardPage.trustedNote")}
          </div>
        </TabsContent>
      </Tabs>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder={t("leaderboardPage.searchPlaceholder")}
          aria-label={t("leaderboardPage.searchPlaceholder")}
          className="h-11 pl-9 bg-card/50"
        />
      </div>

      {isTrusted ? (
        <>
          {filteredTrusted.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground border-border/40 bg-card/40">
              {q ? t("leaderboardPage.noPlayers") : t("leaderboardPage.trustedEmpty")}
            </Card>
          ) : (
            <>
              {/* Desktop table */}
              <Card className="hidden md:block overflow-hidden border-border/40 bg-gradient-to-br from-card/60 to-card/40 backdrop-blur-sm">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">#</TableHead>
                      <TableHead>{t("leaderboardPage.colPlayer")}</TableHead>
                      <TableHead className="text-right">{t("leaderboardPage.colTournaments")}</TableHead>
                      <TableHead className="text-right">{t("leaderboardPage.colTotal")}</TableHead>
                      <TableHead className="text-right">{t("leaderboardPage.colAvg")}</TableHead>
                      <TableHead className="text-right">{t("leaderboardPage.colBiggest")}</TableHead>
                      <TableHead className="text-right">{t("leaderboardPage.colDetail")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trustedPageItems.map((p) => {
                      return (
                        <TableRow key={p.key} className="even:bg-muted/30">
                          <TableCell>
                            <RankBadge rank={p.rank} />
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              {p.avatar_url && <img src={p.avatar_url} alt={p.name} className="w-7 h-7 rounded-full object-cover border border-border" />}
                              <span className="font-medium">{p.name}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">{p.played}</TableCell>
                          <TableCell className="whitespace-nowrap text-right tabular-nums text-gold font-display">{fmtVnd(p.total)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtVnd(p.avg)}</TableCell>
                          <TableCell className="whitespace-nowrap text-right tabular-nums">{fmtVnd(p.biggest)}</TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" onClick={() => openHistory(p)}>{t("leaderboardPage.view")}</Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </Card>

              {/* Mobile cards */}
              <div className="md:hidden space-y-2">
                {trustedPageItems.map((p) => {
                  return (
                    <Card key={p.key} className="space-y-3 p-3">
                      <div className="flex items-center gap-2">
                        <RankBadge rank={p.rank} />
                        {p.avatar_url && <img src={p.avatar_url} alt="" className="size-8 shrink-0 rounded-full object-cover" />}
                        <span className="min-w-0 flex-1 font-semibold">{p.name}</span>
                        <Button size="sm" variant="ghost" className="h-auto min-h-11 max-w-[40%] whitespace-normal px-2 text-primary"
                          aria-label={t("leaderboardPage.viewDetail")+" · "+p.name} onClick={() => openHistory(p)}>
                          {t("leaderboardPage.view")} <ChevronRight aria-hidden className="size-4 shrink-0" />
                        </Button>
                      </div>
                      <dl className="grid grid-cols-2 gap-3 tabular-nums">
                        <div className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-2 border-b pb-2">
                          <dt className="text-sm text-muted-foreground">{t("leaderboardPage.colTotal")}</dt>
                          <dd className="font-display text-xl text-gold">{fmtVnd(p.total)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">{t("leaderboardPage.colAvg")}</dt>
                          <dd className="font-semibold">{fmtVnd(p.avg)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">{t("leaderboardPage.colBiggest")}</dt>
                          <dd className="font-semibold">{fmtVnd(p.biggest)}</dd>
                        </div>
                      </dl>
                      <div className="text-xs text-muted-foreground">{t("leaderboardPage.playedCount", { n: p.played })}</div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}

          {trustedPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-center [&>button]:min-h-11">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={trustedSafePage <= 1}>
                <ChevronLeft className="w-4 h-4" /> {t("leaderboardPage.prev")}
              </Button>
              <div className="text-xs text-muted-foreground">
                {t("leaderboardPage.page")} {trustedSafePage} / {trustedPages} · {filteredTrusted.length}
              </div>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(trustedPages, p + 1))} disabled={trustedSafePage >= trustedPages}>
                {t("leaderboardPage.next")} <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}

          <div className="text-[11px] text-muted-foreground text-center">
            {t("leaderboardPage.updatedAt", { t: loadedAt.toLocaleTimeString() })}
          </div>
        </>
      ) : (
        <>
          <Card className="divide-y divide-border/50 overflow-hidden">
            {filteredList.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                {q ? t("leaderboardPage.noPlayers") : isOverall ? t("leaderboardPage.emptyOverall") : t("leaderboardPage.emptyClub")}
              </div>
            ) : (
              <>
                <div className="flex justify-between gap-3 bg-primary/5 px-3 py-2 text-xs font-semibold text-muted-foreground">
                  <span><span className="mr-2 inline-block w-8 text-center">#</span>{t("leaderboardPage.colPlayer")}</span>
                  <span className="text-right">{t("leaderboardPage.winnings")}</span>
                </div>
                {pageItems.map(p => (
                  <div key={p.key} className="flex items-center gap-2 px-3 py-3 sm:gap-3">
                    <RankBadge rank={p.rank} />
                    {p.avatar_url && <img src={p.avatar_url} alt="" className="size-8 shrink-0 rounded-full object-cover" />}
                    <div className="min-w-0 flex-1 font-medium">{p.name}</div>
                    <div className="max-w-[45%] text-right font-display font-semibold tabular-nums text-primary">{fmt(p.winnings)}</div>
                  </div>
                ))}
              </>
            )}
          </Card>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-center [&>button]:min-h-11">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}>
                <ChevronLeft className="w-4 h-4" /> {t("leaderboardPage.prev")}
              </Button>
              <div className="text-xs text-muted-foreground">
                {t("leaderboardPage.page")} {safePage} / {totalPages} · {filteredList.length} {t("leaderboardPage.playersCount")}
              </div>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>
                {t("leaderboardPage.next")} <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </>
      )}

      <PlayerHistoryDialog
        playerId={historyPlayer?.id ?? null}
        playerName={historyPlayer?.name}
        avatarUrl={historyPlayer?.avatar ?? null}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />
    </div>
  );
};

export default Leaderboard;
