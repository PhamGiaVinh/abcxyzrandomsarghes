import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURES } from "@/lib/featureFlags";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const app = read("src/App.tsx");
const dashboard = read("src/pages/TrackerDashboard.tsx");
const layout = read("src/components/Layout.tsx");
const workspace = read("src/pages/TrackerHandHistory.tsx");
const panel = read("src/components/cashier/tournament-live/HandHistoryWorkspace.tsx");
const batch = read("src/components/cashier/tournament-live/HistoricalSettlementBatchControl.tsx") + read("src/components/cashier/tournament-live/HistoricalSettlementBatchWorkspace.tsx");
const historicalIntent = read("src/lib/tracker-poker/historicalCommitIntent.ts");

describe("tracker hand history workspace capability", () => {
  it("keeps one Tracker menu entry and opens hand history with the selected tournament", () => {
    expect(app).toContain('path="/tracker/history"');
    const menu = read("src/components/OperationsMenu.tsx");
    const switcher = read("src/components/tracker/TrackerSwitch.tsx");
    const vi = JSON.parse(read("src/i18n/locales/vi.json")).trackerSwitch;
    expect(layout).toContain("<OperationsMenu />");
    expect(menu.match(/to: "\/tracker"/g)).toHaveLength(1);
    expect(menu + layout).not.toContain('"/tracker/history"');
    expect(dashboard).toContain("tournament={historyTournamentId}");
    expect(switcher).toContain('to:"/tracker/history"');
    expect(switcher).toContain("new URLSearchParams({t:tournament})");
    expect(switcher).toContain("to={to+query}");
    expect(switcher).toContain('t("trackerSwitch.archive")');
    expect(workspace).toContain('t("trackerSwitch.title")');
    expect(workspace).toContain('t("trackerSwitch.locked")');
    expect(vi.title).toBe("Lịch sử & đối chiếu hand");
    expect(vi.locked).toContain("Ghi sửa hand đang tạm khóa.");
    expect(vi.locked).toContain("Chọn giải, bàn và hand");
  });

  it("keeps the hand correction draft and replay as separate 44px actions", () => {
    expect(panel).toContain("Xem bản nháp sửa hand");
    expect(panel).toContain("Xem replay");
    expect(panel).toContain("min-h-11");
    expect(panel).not.toContain("No hands recorded yet");
  });

  it("loads the complete ordered hand archive rather than the old 50-hand window", () => {
    expect(panel).toContain("pageAll<HandQueryRow>");
    expect(panel).toContain('.order("created_at", { ascending: false })');
    expect(panel).toContain('.order("id", { ascending: false })');
    expect(panel).not.toContain(".limit(50)");
  });

  it("resolves both canonical and legacy physical table IDs without guessing", () => {
    expect(panel).toContain('"list_tracker_history_tables_v1"');
    expect(panel).toContain("tournament_table_id");
    expect(panel).toContain("physical_table_id");
    expect(panel).toContain('query.in("table_id", tableIds)');
  });

  it("keeps bulk writes fail-closed while allowing server-authoritative preview", () => {
    expect(FEATURES.trackerHistoricalSettlementDisplay).toBe(true);
    expect(FEATURES.trackerHistoricalSettlementBulk).toBe(false);
    expect(batch).toContain('mode: "preview"');
    expect(batch).toContain('mode: "commit"');
    expect(batch).toContain('"get_public_tournament_settlement"');
    expect(batch).toContain("parseReplayPublicSettlement(existing)");
    expect(batch).toContain("createHistoricalCommitIntent");
    expect(batch).toContain("persistHistoricalCommitJournal");
    expect(historicalIntent).toContain("expected_source_revision: preview.sourceRevision");
    expect(batch).not.toMatch(/\bwinner_id\s*:/);
    expect(batch).not.toMatch(/\bending_stack\s*:/);
  });
});
