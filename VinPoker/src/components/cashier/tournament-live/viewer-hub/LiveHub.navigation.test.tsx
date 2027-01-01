import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ViewerTab } from "./viewerTypes";
const mediaPhotos = vi.hoisted(() => ({ enabled: false }));
const lotusFlag=vi.hoisted(()=>({enabled:false}));
const { hubData, publicData, snapshotReads } = vi.hoisted(() => ({
  snapshotReads:vi.fn(),
  hubData: { tables: [], feed: [], storyFeed: [] },
  publicData: { snapshot: { access: "public", sections: { tables: { catalog: [{ tableId: "table-2", name: "Bàn 2", playerCount: 3, searchPlayers: [] }], items: [] } } } },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/featureFlags", () => ({ isClubMediaPublicationEnabled: () => mediaPhotos.enabled, FEATURES: { get spectatorLotusTable(){return lotusFlag.enabled;}, publicSpectatorRealtimeV2: true, publicSpectatorLastHandHistory: true, liveEventTabs: true, liveViewerRPTShell: true, liveHandFeed: true } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./useLiveTrackerData", () => ({ useLiveTrackerData: () => hubData }));
vi.mock("./usePublicSpectatorSnapshot", () => ({ usePublicSpectatorSnapshot: (...args:unknown[]) => {snapshotReads(...args);return publicData;} }));
vi.mock("@/components/tracker/useTournamentTableAppearance", () => ({ useTournamentTableAppearance: () => ({ data: undefined }) }));
vi.mock("./LiveHubHeader", () => ({ LiveHubHeader: ({ lastUpdated }: {lastUpdated?: Date | null}) => <output data-testid="table-publication">{lastUpdated?.toISOString() ?? "unverified"}</output> }));
vi.mock("./LiveStatsBar", () => ({ LiveStatsBar: () => null }));
vi.mock("./LiveStoryFeed", () => ({ LiveStoryFeed: () => null }));
vi.mock("./LiveUpdatesFeed", () => ({ LiveUpdatesFeed: () => null }));
vi.mock("./LiveHandFeed", () => ({ LiveHandFeed: ({ featuredTableId, initialTableHistory, variant }: { featuredTableId: string; initialTableHistory: boolean; variant: string }) => <output data-testid="feed">{variant}:{featuredTableId}:{String(initialTableHistory)}</output> }));
vi.mock('./PhotosPanel',()=>({PhotosPanel:()=> <output data-testid="public-photos">Public gallery</output>}));
import { LiveHub } from "./LiveHub";
afterEach(()=>{cleanup();lotusFlag.enabled=false;mediaPhotos.enabled=false;publicData.snapshot.access="public";});

  it('retains the existing revoked-view guard when Media photos are enabled',()=>{
    mediaPhotos.enabled=true;publicData.snapshot.access='revoked';render(<LiveHub tournamentId="tour" title="TEST" onShare={()=>{}} activeTab="photos"><output data-testid="private-viewer">Table viewer</output></LiveHub>);
    expect(screen.getByRole('alert')).toHaveTextContent('không còn được công khai');expect(screen.queryByTestId('public-photos')).toBeNull();expect(screen.queryByTestId('private-viewer')).toBeNull();
  });
  it('offers the approved Media gallery in the current Realtime shell without opening a table viewer',()=>{
    mediaPhotos.enabled=true;render(<LiveHub tournamentId="tour" title="TEST" onShare={()=>{}} activeTab="photos"><output data-testid="private-viewer">Table viewer</output></LiveHub>);
    expect(screen.getAllByRole('tab')).toHaveLength(6);expect(screen.getByRole('tab',{name:'Xếp hạng'})).toBeVisible();expect(screen.getByRole('tab',{name:'Hình ảnh'})).toHaveAttribute('aria-selected','true');expect(screen.getByTestId('public-photos')).toBeVisible();expect(screen.queryByTestId('private-viewer')).toBeNull();
  });


it.each([true,false])('selects the complete orientation behavior with Lotus %s',(enabled)=>{
  lotusFlag.enabled=enabled;
  function Viewer({orientationOverride}:{orientationOverride?:string}){
    return <output data-testid="viewer-direction">{orientationOverride??'auto'}</output>;
  }
  render(<LiveHub tournamentId="tour" title="TEST" onShare={()=>{}} activeTab="hands" onTabChange={()=>{}}><Viewer/></LiveHub>);
  fireEvent.click(within(screen.getByRole("article",{name:"Bàn 2"})).getByRole("button",{name:"Lịch sử"}));
  expect(screen.getByTestId('viewer-direction')).toHaveTextContent(enabled?'landscape':'auto');
  if(enabled)expect(screen.queryByRole('button',{name:'Dọc'})).not.toBeInTheDocument();
  else{
    fireEvent.click(screen.getByRole('button',{name:'Dọc'}));
    expect(screen.getByTestId('viewer-direction')).toHaveTextContent('portrait');
  }
});

describe("table history opens inside one selected table", () => {
  it("separates chip ranking from prizes and opens the table-history child panel", () => {
    function App() {
      const [activeTab, onTabChange] = useState<ViewerTab>("hands");
      return <LiveHub tournamentId="tour" title="TEST" onShare={() => {}} activeTab={activeTab} onTabChange={onTabChange}><Viewer /></LiveHub>;
    }
    function Viewer({ selectedTableIdOverride, initialTablePanel }: { selectedTableIdOverride?: string | null; initialTablePanel?: string }) {
      return <output data-testid="viewer">{selectedTableIdOverride}:{initialTablePanel}</output>;
    }
    render(<App />);
    expect(screen.getByTestId("table-publication")).toHaveTextContent("unverified");
    expect(screen.getAllByRole("tab").map(tab=>tab.textContent?.trim())).toEqual(["Cập nhật","Bàn LIVE","Xếp hạng","Giải thưởng","Cấu trúc"]);
    expect(screen.getByRole("tab", { name: "Bàn LIVE" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(within(screen.getByRole("article", { name: "Bàn 2" })).getByRole("button", { name: "Lịch sử" }));
    expect(screen.getByTestId("viewer")).toHaveTextContent("table-2:history");
    expect(snapshotReads).toHaveBeenLastCalledWith('tour',true,[],false,true);
    fireEvent.click(screen.getByRole('button',{name:'Quay lại'}));
    expect(snapshotReads.mock.calls.at(-1)![3]).toBe(true);
  });
});

it("passes the selected history hand and table to the replay URL handler", () => {
  const onReplayTargetChange = vi.fn();
  const target = { tableId: "table-2", handId: "hand-16", handNumber: 16 };
  function Viewer({ onReplayTargetChange: select }: { onReplayTargetChange?: (hand: typeof target) => void }) {
    return <button onClick={() => select?.(target)}>Xem lại hand</button>;
  }
  render(
    <LiveHub tournamentId="tour" title="TEST" onShare={() => {}} activeTab="hands"
      onTabChange={() => {}} onReplayTargetChange={onReplayTargetChange}>
      <Viewer />
    </LiveHub>,
  );
  fireEvent.click(within(screen.getByRole("article", { name: "Bàn 2" })).getByRole("button", { name: "Lịch sử" }));
  expect(onReplayTargetChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Xem lại hand" }));
  expect(onReplayTargetChange).toHaveBeenCalledTimes(1);
  expect(onReplayTargetChange).toHaveBeenCalledWith(target);
});

it("clears replay navigation and keeps the resolved table when returning live", () => {
  const close = vi.fn();
  const target = { tableId: null, handId: "hand-16", handNumber: 16 };
  function Viewer({ onReplayExit, selectedTableIdOverride }: {
    onReplayExit?: (tableId: string) => void;
    selectedTableIdOverride?: string | null;
  }) {
    return <button onClick={() => onReplayExit?.("table-2")}>{selectedTableIdOverride ?? "Xem trực tiếp"}</button>;
  }
  render(
    <LiveHub tournamentId="tour" title="TEST" onShare={() => {}} activeTab="hands"
      onTabChange={() => {}} initialReplayTarget={target} onCloseHand={close}>
      <Viewer />
    </LiveHub>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Xem trực tiếp" }));
  expect(close).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "table-2" })).toBeVisible();
});
