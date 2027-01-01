import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "../..");
const source = (path: string) => readFileSync(resolve(repo, path), "utf8");

describe("legacy player-shell operator entry routing", () => {
  it("renders the existing Floor and Cashier dashboards inside the player app", () => {
    const app = source("src/App.tsx");

    expect(app).toContain('const FloorDashboard = lazy(() => import("./pages/FloorDashboard"));');
    expect(app).toContain('const CashierDashboard = lazy(() => import("./pages/CashierDashboard"));');
    expect(app).toContain('<Route path="/floor" element={<FloorDashboard />} />');
    expect(app).toContain('<Route path="/cashier" element={<CashierDashboard />} />');
    expect(app).not.toContain('<DocumentRedirect to="/ops/floor" />');
    expect(app).not.toContain('<DocumentRedirect to="/ops/cashier" />');
  });

  it("keeps the player operations menu on player routes", () => {
    const layout = source("src/components/Layout.tsx");

    const menu = source("src/components/OperationsMenu.tsx");
    expect(layout).toContain("<OperationsMenu />");
    expect(menu).toContain('to: "/floor"');
    expect(menu).toContain('to: "/cashier"');
    expect(menu).toContain('<Link to={to}');
    for (const file of [layout, menu]) {
      expect(file).not.toContain('"/ops/floor"');
      expect(file).not.toContain('"/ops/cashier"');
    }
  });

  it("preserves the separate Ops application for direct access", () => {
    const opsApp = source("src/OpsApp.tsx");

    expect(opsApp).toContain('path="/ops/floor"');
    expect(opsApp).toContain('path="/ops/cashier"');
  });
});
