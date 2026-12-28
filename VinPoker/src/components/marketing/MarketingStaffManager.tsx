import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { Loader2, UserPlus, UserMinus, Search } from "lucide-react";

// Club owner/admin grants/revokes the club-scoped `marketing` role to staff/accounts.
// Backend: marketing_list_club_members (owner read) + marketing_grant_marketer / _revoke_marketer
// (owner-gated). Loosely-typed client (marketing_* not in generated types).
const sb = supabase as any;

interface Member { user_id: string; name: string | null; phone: string | null; is_marketer: boolean }
interface Props { clubId: string; onChanged?: () => void }

const grants = z.record(z.string().uuid(), z.string().uuid());
export const MarketingStaffManager = (props: Props) => <ClubStaff key={props.clubId} {...props} />;

const ClubStaff = ({ clubId, onChanged }: Props) => {
  const [delegates, setDelegates] = useState<Record<string,string>>();
  const [unavailable, setUnavailable] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const { data, error } = await sb.rpc("assistant_campaign_delegates", { p_club: clubId });
        if (error) throw Error();
        if (active) setDelegates(grants.parse(data));
      } catch {
        if (active) setUnavailable(true);
      }
    }
    if (clubId) void read();
    return () => { active = false; };
  }, [clubId, revision]);

  function reloadGrants() {
    setDelegates(undefined);
    setUnavailable(false);
    setConfirm(null);
    setRevision((v) => v + 1);
  }

  async function delegate(user: string) {
    if (!delegates || busyId || confirm !== user) return;
    const current = delegates[user] ?? null;
    setBusyId(user);
    try {
      const { data, error } = await sb.rpc("assistant_campaign_delegate", {
        p_club: clubId, p_user: user, p_grant: !current, p_expected: current,
      });
      const next = grants.parse(data);
      if (error || !!current === !!next[user]) throw Error();
      setDelegates(next);
      setConfirm(null);
      toast.success(current ? "Đã thu hồi quyền duyệt." : "Đã cấp quyền duyệt.");
    } catch {
      toast.error("Chưa xác nhận được thay đổi. Kiểm tra lại quyền hiện tại.");
      reloadGrants();
    } finally { setBusyId(null); }
  }
  const { t } = useTranslation();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (query: string) => {
    if (!clubId) return;
    setLoading(true);
    setLoadError(false);
    try {
      const { data, error } = await sb.rpc("marketing_list_club_members", { p_club_id: clubId, p_query: query });
      if (error || data?.error) { setLoadError(true); setMembers([]); }
      else setMembers((data?.members ?? []) as Member[]);
    } catch {
      setLoadError(true); setMembers([]);
    } finally {
      setLoading(false);
    }
  }, [clubId]);

  // Server-side search (debounced) — searches ALL registered accounts, not just this club's members.
  useEffect(() => {
    const id = setTimeout(() => { load(q); }, 300);
    return () => clearTimeout(id);
  }, [q, load]);

  const toggle = async (m: Member) => {
    setBusyId(m.user_id);
    try {
      const fn = m.is_marketer ? "marketing_revoke_marketer" : "marketing_grant_marketer";
      const { data, error } = await sb.rpc(fn, { p_club_id: clubId, p_user_id: m.user_id });
      if (error || data?.error) { toast.error(error?.message ?? data?.error ?? "error"); return; }
      toast.success(m.is_marketer ? t("marketing.staff.revoked") : t("marketing.staff.granted"));
      setMembers((arr) => arr.map((x) => (x.user_id === m.user_id ? { ...x, is_marketer: !x.is_marketer } : x)));
      reloadGrants();
      onChanged?.();
    } finally { setBusyId(null); }
  };

  if (loading) return <div className="space-y-2"><Skeleton className="h-9 w-full" /><Skeleton className="h-24 w-full" /></div>;

  if (loadError) {
    return <Card><CardContent className="py-6 text-sm text-muted-foreground">{t("marketing.staff.loadError")}</CardContent></Card>;
  }

  const assignedCount = members.filter((m) => m.is_marketer).length;

  return (
    <div className="space-y-3">
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" value={q} onChange={(e) => {setConfirm(null); setQ(e.target.value);}} placeholder={t("marketing.staff.search")} />
      </div>

      <p className="text-xs text-muted-foreground">{t("marketing.staff.assignedCount", { count: assignedCount })}</p>

      {unavailable && <p role="alert" className="text-sm">
        Không tải được quyền duyệt. Chỉ chủ CLB được thay đổi quyền này.
        <Button size="sm" variant="ghost" onClick={reloadGrants}>Thử lại</Button>
      </p>}
      {members.length === 0 ? (
        <Card><CardContent className="py-6 text-sm text-muted-foreground">{t("marketing.staff.empty")}</CardContent></Card>
      ) : (
        <div className="space-y-1.5">
          {members.map((m) => (
            <div key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-sm text-foreground">{m.name ?? m.user_id.slice(0, 8)}</div>
                <div className="truncate text-xs text-muted-foreground">{m.phone ?? "—"}</div>
              </div>
              {m.is_marketer && delegates && <div className="flex flex-wrap items-center gap-2">
                {confirm === m.user_id ? <>
                  <p className="basis-full text-sm">{delegates[m.user_id]
                    ? "Thu hồi quyền duyệt? Bài chưa gửi do người này duyệt sẽ cần được duyệt lại."
                    : "Cho phép người này duyệt và xếp lịch bài tự động của CLB?"}</p>
                  <Button size="sm" disabled={!!busyId} onClick={() => delegate(m.user_id)}>Xác nhận</Button>
                  <Button size="sm" variant="ghost" disabled={!!busyId} onClick={() => setConfirm(null)}>Hủy</Button>
                </> : <Button size="sm" variant="outline" disabled={!!busyId} onClick={() => setConfirm(m.user_id)}>
                  {delegates[m.user_id] ? "Thu hồi quyền duyệt" : "Cấp quyền duyệt"}
                </Button>}
              </div>}
              <Button
                size="sm"
                variant={m.is_marketer ? "outline" : "default"}
                onClick={() => toggle(m)}
                disabled={!!busyId || !!confirm}
                className={m.is_marketer ? "border-destructive/40 text-destructive" : ""}
              >
                {busyId === m.user_id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  : m.is_marketer ? <UserMinus className="mr-1.5 h-4 w-4" /> : <UserPlus className="mr-1.5 h-4 w-4" />}
                {m.is_marketer ? t("marketing.staff.revoke") : t("marketing.staff.grant")}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
