import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import OpsHubShell from "@/components/ops/OpsHubShell";
import { OPS_MODULE_REGISTRY } from "@/ops/registry/opsModuleRegistry";
import OpsSelectModule from "./OpsSelectModule";

const open = vi.hoisted(() => vi.fn());
vi.mock("@/ops/intelligence/OpsIntelligenceEntryGate", () => ({
  OpsIntelligenceEntryGate: ({ fallback }: { fallback: React.ReactNode }) => fallback,
}));
vi.mock("@/ops/workspace/OpsWorkspaceProvider", () => ({
  useOpsWorkspace: () => ({ selectWorkspace: open }),
}));
vi.mock("@/ops/auth/OpsAuthProvider", () => ({ useOpsAuth: () => ({}) }));
vi.mock("@/ops/auth/OpsCapabilityProvider", () => ({
  useOpsCapabilities: () => ({
    availableModules: OPS_MODULE_REGISTRY, hasAnyAccess: true,
    moduleClubIds: () => ["test-club"], capabilitySource: "unified",
  }),
}));

afterEach(async () => { cleanup(); open.mockClear(); await i18n.changeLanguage("vi"); });

it("shows only translated workspaces and preserves the selected tab with a club query", async () => {
  render(
    <MemoryRouter initialEntries={["/ops/select-module?club=test-club&view=spaces"]}>
      <Routes>
        <Route element={<OpsHubShell />}>
          <Route path="/ops/select-module" element={<OpsSelectModule />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  for (const lang of ["vi", "en", "zh-CN", "ko", "ja", "th"]) {
    await act(async () => { await i18n.changeLanguage(lang); });
    const tab = screen.getByRole("link", { name: i18n.getResource(lang, "translation", "opsEntry.workspaces") });
    expect(tab).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(i18n.t("opsEntry.spaces"));
    expect(screen.getAllByRole("button")).toHaveLength(OPS_MODULE_REGISTRY.length + 1);
    expect(document.body.textContent).not.toMatch(/opsEntry\.|opsMenu\.|NON_MONEY_WRITE|EXTERNAL_SIDE_EFFECT|DESTRUCTIVE/);
  }
  expect(open).not.toHaveBeenCalled();
  await act(async () => { await i18n.changeLanguage("en"); });
  fireEvent.click(screen.getByRole("button", {name:"Open F&B"}));
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith(expect.objectContaining({id:"fnb"}), "test-club");
});
