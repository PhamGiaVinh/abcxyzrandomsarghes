import { afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { mapFnbError } from "./fnbErrors";

const initial = i18n.language;
afterEach(async () => { await i18n.changeLanguage(initial); });

describe("Shared F&B error copy", () => {
  it.each([
    ["vi", "Không tìm thấy ca làm việc.", "không tạo đơn mới"],
    ["en", "Shift not found.", "Do not create a new order"],
    ["zh-CN", "未找到班次。", "不要创建新订单"],
    ["ja", "シフトが見つかりません。", "新しい注文を作成しないでください"],
    ["ko", "근무조를 찾을 수 없습니다.", "새 주문을 만들지 마세요"],
    ["th", "ไม่พบกะทำงาน", "อย่าสร้างรายการใหม่"],
  ])("%s uses the exact business code and keeps recovery guidance", async (lang, shift, warning) => {
    await i18n.changeLanguage(lang);
    expect(mapFnbError({ message: "P0001: SHIFT_NOT_FOUND" })).toBe(shift);
    expect(mapFnbError("SHIFT_NOT_FOUND")).toBe(shift);
    expect(mapFnbError("FNB_MUTATION_UNKNOWN")).toContain(warning);
    const local = i18n.getResource(lang, "translation", "fnbErrors");
    const vi = i18n.getResource("vi", "translation", "fnbErrors");
    expect(Object.keys(local).sort()).toEqual(Object.keys(vi).sort());
    for (const [code, message] of Object.entries(local)) {
      if (!/^[A-Z]/.test(code)) continue;
      expect(mapFnbError(code)).toBe(message);
      expect(mapFnbError({message: "P0001: " + code})).toBe(message);
      if (lang !== "vi") expect(message).not.toBe(vi[code]);
    }
    const stock = mapFnbError({message: "INSUFFICIENT_STOCK", details: JSON.stringify([
      { name: "TEST tea", need: 3.125, on_hand: 1 }, { name: "TEST milk", need: 2, on_hand: 0 },
    ])});
    expect(stock).toContain("TEST tea");
    expect(stock).toContain("3.13");
    expect(stock).toContain("TEST milk");
    expect(stock).not.toContain("{{");
    expect(mapFnbError({message: "RECIPE_REQUIRED", detail: '[{"name":"TEST cake"}]'})).toContain("TEST cake");
  });

  it("never displays diagnostic text, malformed details or unrelated code suffixes", () => {
    const fallback = mapFnbError(null);
    expect(fallback).toBeTruthy();
    for (const input of ["TEST_INTERNAL", "constructor", {message: "TEST_ORDER_NOT_FOUND: TEST_INTERNAL"}, undefined]) {
      expect(mapFnbError(input)).toBe(fallback);
    }
    for (const details of ["TEST_INTERNAL", "[null]", '[{"name":{},"need":"TEST_INTERNAL"}]']) {
      expect(mapFnbError({message: "INSUFFICIENT_STOCK", details})).toBe(mapFnbError("INSUFFICIENT_STOCK"));
    }
  });
});
