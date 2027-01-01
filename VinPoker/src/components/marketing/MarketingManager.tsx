import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertTriangle, CalendarClock, ListChecks, PenSquare, Radio, Users } from "lucide-react";
import { PostComposer } from "./PostComposer";
import { PostList } from "./PostList";
import { ChannelSettings } from "./ChannelSettings";
import { MarketingStaffManager } from "./MarketingStaffManager";
import { MarketingAutomation } from "./MarketingAutomation";

// The marketing_* tables/RPCs ship source-only and are not yet in the generated Database types,
// so reads/writes go through this loosely-typed client (mirrors ChipOpsManager). Strictly additive.
const sb = supabase as any;

export interface ClubOption { id: string; name: string | null }

interface Props {
  hasFacet: (facet: "can_owner" | "can_marketer", club: string) => boolean;
}

export const MarketingManager = ({ hasFacet }: Props) => {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [clubs, setClubs] = useState<ClubOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Load the clubs the current user may post for.
  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const { data, error } = await sb.rpc("marketing_my_clubs");
        if (!active) return;
        if (error) { setLoadError(true); setClubs([]); }
        else {
          if (!Array.isArray(data) || !data.every(c => c && typeof c.id === "string" && c.id &&
              (c.name === null || typeof c.name === "string"))) throw new Error("marketing_clubs");
          const list = data as ClubOption[];
          setClubs(list);
        }
      } catch {
        if (active) { setLoadError(true); setClubs([]); }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full max-w-sm" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (loadError) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          {t("marketing.notReady")}
        </CardContent>
      </Card>
    );
  }

  const available = clubs.filter(c => hasFacet("can_marketer", c.id));
  if (available.length === 0) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">{t("marketing.noClubs")}</CardContent>
      </Card>
    );
  }

  // An explicit but stale club must never fall through to the first available club.
  const requested = params.getAll("club");
  const selected = requested.length === 0 && available.length === 1 ? available[0]
    : requested.length === 1 ? available.find(c => c.id === requested[0]) : undefined;
  const canManage = !!selected && hasFacet("can_owner", selected.id);
  return (
    <div className="min-w-0 space-y-4">
      <div className="max-w-sm">
        <Label htmlFor="marketing-club" className="mb-1 block text-xs text-muted-foreground">{t("marketing.club")}</Label>
        <Select value={selected?.id ?? ""} onValueChange={club => {
          if (available.some(c => c.id === club)) setParams({ club }, { replace: true });
        }}>
          <SelectTrigger id="marketing-club" className="min-h-11"><SelectValue placeholder={t("marketing.selectClub")} /></SelectTrigger>
          <SelectContent>
            {available.map(c => <SelectItem key={c.id} value={c.id}>{c.name ?? c.id}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {selected ? <ClubMarketing key={selected.id + ":" + canManage} club={selected} canManageChannels={canManage} />
        : <p role="status" className="text-sm text-muted-foreground">{t("marketing.chooseBeforeEditing")}</p>}
    </div>
  );
};

function ClubMarketing({ club, canManageChannels }: { club: ClubOption; canManageChannels: boolean }) {
  const { t } = useTranslation();
  const clubId = club.id;
  const [enabledChannels, setEnabledChannels] = useState<string[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelError, setChannelError] = useState(false);
  const bumpRefresh = useCallback(() => setRefreshKey(k => k + 1), []);

  useEffect(() => {
    let active = true;
    setEnabledChannels([]);
    setChannelsLoading(true);
    setChannelError(false);
    void (async () => {
      try {
        const { data, error } = await sb.rpc("marketing_list_enabled_channels", { p_club_id: clubId });
        if (!active) return;
        if (error || data?.error || !Array.isArray(data?.channels) ||
          !data.channels.every((channel: unknown) => typeof channel === "string")) throw new Error("marketing_channels");
        setEnabledChannels(data.channels);
      } catch {
        if (active) setChannelError(true);
      } finally {
        if (active) setChannelsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [clubId, refreshKey]);

  const tabs = [
    { key: "compose", icon: PenSquare }, { key: "posts", icon: ListChecks },
    ...(canManageChannels ? [
      { key: "auto", icon: CalendarClock }, { key: "channels", icon: Radio }, { key: "staff", icon: Users },
    ] : []),
  ];
  return (
    <Tabs defaultValue="compose" className="min-w-0">
      <TabsList className={"grid h-auto w-full gap-1 " + (canManageChannels ? "grid-cols-6 sm:grid-cols-5" : "grid-cols-2")}>
        {tabs.map(({ key, icon: Icon }) =>
          <TabsTrigger key={key} value={key}
            className={"h-full min-h-14 min-w-0 flex-col gap-1 whitespace-normal px-1 text-xs [overflow-wrap:anywhere] data-[state=active]:bg-[#841226] data-[state=active]:text-white " +
              (canManageChannels ? (key === "compose" || key === "posts" ? "col-span-3 sm:col-span-1" : "col-span-2 sm:col-span-1") : "")}>
            <Icon className="size-4" aria-hidden />{t("marketing.tabs." + key)}
          </TabsTrigger>)}
      </TabsList>
      <TabsContent value="compose" className="mt-4">
        {channelError && <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
          {t("marketing.channelError")}
          <button type="button" className="min-h-11 px-2 underline" onClick={bumpRefresh}>{t("common.retry")}</button>
        </div>}
        <PostComposer
          clubId={clubId}
          enabledChannels={enabledChannels}
          channelsReady={!channelsLoading && !channelError}
          onPosted={bumpRefresh}
        />
      </TabsContent>

      <TabsContent value="posts" className="mt-4">
        <PostList clubId={clubId} refreshKey={refreshKey} onChanged={bumpRefresh} />
      </TabsContent>

      {canManageChannels && (
        <TabsContent value="auto" className="mt-4">
          <MarketingAutomation clubId={clubId} onChanged={bumpRefresh} />
        </TabsContent>
      )}

      {canManageChannels && (
        <TabsContent value="channels" className="mt-4">
          <ChannelSettings clubId={clubId} clubName={club.name ?? ""} onChanged={bumpRefresh} />
        </TabsContent>
      )}

      {canManageChannels && (
        <TabsContent value="staff" className="mt-4">
          <MarketingStaffManager clubId={clubId} onChanged={bumpRefresh} />
        </TabsContent>
      )}
    </Tabs>
  );
}
