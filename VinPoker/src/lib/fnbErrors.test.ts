import { expect, it } from "vitest";
import { mapFnbError } from "./fnbErrors";

it("explains quote rejection without suggesting a second collection", () => {
  const notice = mapFnbError({ message: "ASSISTANT_QUOTE_CHANGED", details: "private" });
  expect(notice).toContain("Đơn chưa ghi nhận thanh toán");
  expect(notice).toContain("không thu lại");
  expect(notice).not.toContain("private");
  expect(mapFnbError("ASSISTANT_QUOTE_CHANGED")).toBe(notice);
});
