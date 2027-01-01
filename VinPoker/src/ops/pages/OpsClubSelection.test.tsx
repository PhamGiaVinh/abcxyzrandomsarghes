import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpsWorkspaceProvider } from "@/ops/workspace/OpsWorkspaceProvider";
import { OpsModuleGate } from "./OpsEntryResolver";
import { getOpsModule } from "@/ops/registry/opsModuleRegistry";

const scope = vi.hoisted(() => ({
  ids: ["a", "b"], superAdmin: false, verify: vi.fn(), search: vi.fn(),
}));
vi.mock("@/ops/auth/OpsCapabilityProvider", () => ({
  useOpsCapabilities: () => ({
    availableModules: [getOpsModule("fnb")],
    clubs: scope.ids.map(id => ({ id, name: "TEST " + id })),
    moduleClubIds: () => scope.ids,
    isSuperAdmin: scope.superAdmin,
    verifySuperAdminClub: scope.verify,
    searchSuperAdminClubs: scope.search,
  }),
}));
vi.mock("@/ops/auth/OpsAuthProvider", () => ({ useOpsAuth: () => ({user: {id:"actor"}}) }));

const original = Object.getOwnPropertyDescriptor(window, "location");
const replace = vi.fn();
beforeEach(() => {
  scope.ids = ["a", "b"];
  scope.superAdmin = false;
  scope.verify.mockReset();
  scope.search.mockReset();
  replace.mockReset();
  Object.defineProperty(window, "location", { configurable: true, value: {
    origin: "https://vinpoker.invalid", search: "?club=a&t=stale", hash: "#old", replace,
  }});
});
afterEach(() => {
  cleanup();
  if (original) Object.defineProperty(window, "location", original);
});

function mount(path: string) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <OpsWorkspaceProvider>
          <Link to="/ops/fnb/kitchen?club=b">Switch to B</Link>
          <OpsModuleGate capability="fnb" />
        </OpsWorkspaceProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

it.each([
  ["counter", "/fnb"], ["serve", "/fnb/serve"], ["kitchen", "/fnb/kitchen"], ["admin", "/fnb/admin"],
])("retains the %s page when selecting the second club", async (area, target) => {
  const client = mount("/ops/fnb/" + area + "?t=stale&tab=old#old");
  expect(replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /TEST b/ }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("https://vinpoker.invalid" + target + "?club=b"));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(client.getMutationCache().getAll()).toEqual([]);
});

it.each(["?club=b", "?club=", "?club=b&club=a"])("requires an explicit new choice for stale or ambiguous kitchen links %s", async query => {
  scope.ids = ["a"];
  const client = mount("/ops/fnb/kitchen" + query);
  expect(replace).not.toHaveBeenCalled();
  expect(screen.queryByText("TEST b")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /TEST a/ }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("https://vinpoker.invalid/fnb/kitchen?club=a"));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(client.getMutationCache().getAll()).toEqual([]);
});

it("waits for a new club verification on same-page navigation", async () => {
  scope.superAdmin = true;
  scope.ids = [];
  let finish!: (club: null) => void;
  const pending = new Promise<null>(resolve => { finish = resolve; });
  scope.verify.mockImplementation((id: string) => id === "a"
    ? Promise.resolve({club_id:"a",club_name:"TEST a"}) : pending);
  mount("/ops/fnb/kitchen?club=a");
  await waitFor(() => expect(replace).toHaveBeenCalledWith("https://vinpoker.invalid/fnb/kitchen?club=a"));
  replace.mockClear();
  fireEvent.click(screen.getByRole("link", {name:"Switch to B"}));
  expect(scope.verify).toHaveBeenCalledWith("b");
  expect(replace).not.toHaveBeenCalled();
  await act(async () => finish(null));
  expect(replace).not.toHaveBeenCalled();
});
