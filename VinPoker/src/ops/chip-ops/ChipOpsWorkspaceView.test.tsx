import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { ChipOpsWorkspaceView } from "./ChipOpsWorkspaceView";

const props = {
  clubName: "CLB TEST", loading: false, errorCode: null, selectedTournamentId: "a",
  tournaments: [{ id: "a", name: "Sunday Main", status: "live", startTime: null, phase: "flight" }],
  inventory: {
    tournamentId: "a", totalIssuedChips: 21400, totalValue: 123456789012,
    reconciliationValue: 123456789013, reconciled: false,
    denominations: [{ denominationId: "x", value: 5000, color: null, issuedCount: 21400 }],
  },
  stacks: { totalIssuedStacks: 60, templates: [{id: "s", name: "Main Event", stackValue: 20000, issuedCount: 60}] },
  onRefresh: vi.fn(), onSelectTournament: vi.fn(),
};
afterEach(async () => { await i18n.changeLanguage("vi"); vi.clearAllMocks(); });

it.each(["vi", "en", "zh-CN", "ko", "ja", "th"])("shows exact inventory and localized exceptions in %s", async lang => {
  await i18n.changeLanguage(lang);
  const {container} = render(<ChipOpsWorkspaceView {...props} />);
  expect(i18n.getResource(lang,"translation","chipInventory.mismatch")).toBeTruthy();
  expect(screen.getByRole("status")).toHaveTextContent(i18n.t("chipInventory.mismatch"));
  for (const n of [123456789012,123456789013]) {
    expect(screen.getByText(n.toLocaleString(lang))).not.toHaveClass("truncate");
  }
  expect(container.textContent).not.toMatch(/READ_ONLY|RPCs|chipInventory\./);
  expect(screen.getByRole("combobox")).toHaveAccessibleName(i18n.t("chipInventory.event"));
  expect(props.onRefresh).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:i18n.t("chipInventory.refresh")}));
  expect(props.onRefresh).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox"), {target:{value:""}});
  expect(props.onSelectTournament).toHaveBeenCalledWith("");
});
it("keeps missing stack data distinct from a verified zero and hides stale totals on failure",()=>{
  const {rerender}=render(<ChipOpsWorkspaceView {...props} stacks={null}/>);
  expect(screen.getByText(i18n.t("chipInventory.unknown"))).toBeInTheDocument();
  rerender(<ChipOpsWorkspaceView {...props} stacks={{totalIssuedStacks:0,templates:[]}}/>);
  expect(screen.getByText("0")).toBeInTheDocument();
  rerender(<ChipOpsWorkspaceView {...props} errorCode="CHIP_OPS_READ_FAILED"/>);
  expect(screen.getByRole("alert")).toHaveTextContent("CHIP_OPS_READ_FAILED");
  expect(screen.queryByText("123.456.789.012")).toBeNull();
});
