import { describe, expect, it } from "vitest";
import { isTourCashierBuildEnabled,isCashierCashExpensePreviewEnabled } from "./featureFlags";

describe("Tour Cashier build gate", () => {
  it("opens only for the exact Cashier production value, independent of global preview", () => {
    expect(isTourCashierBuildEnabled("production")).toBe(true);
    for (const value of [undefined, null, true, "true", "preview", "enabled", "PRODUCTION", ""]) {
      expect(isTourCashierBuildEnabled(value)).toBe(false);
    }
  });
});

it('keeps cash expense writes dark unless all three explicit preview gates match',()=>{
  expect(isCashierCashExpensePreviewEnabled('preview','preview','preview')).toBe(true);
  for(const value of [undefined,null,true,'true','production','PREVIEW','']){
    expect(isCashierCashExpensePreviewEnabled(value,'preview','preview')).toBe(false);
    expect(isCashierCashExpensePreviewEnabled('preview',value,'preview')).toBe(false);
    expect(isCashierCashExpensePreviewEnabled('preview','preview',value)).toBe(false);
  }
});
