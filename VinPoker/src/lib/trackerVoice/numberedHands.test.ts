import { expect, it } from "vitest";
import { numberedHandCommand } from "./numberedHands";
it("accepts exact numbered hand boundaries", () => {
  expect(numberedHandCommand("Kết thúc ván số 6, bắt đầu hand số 7.")).toEqual({finish:6,start:7});
  expect(numberedHandCommand("kết thúc ván sáu")).toEqual({finish:6});
  expect(numberedHandCommand("bắt đầu hand số bảy")).toEqual({start:7});
  expect(numberedHandCommand("bắt đầu ván 107")).toEqual({start:107});
  for (const text of ["chưa kết thúc ván 6","kết thúc ván 6 bắt đầu hand 8","bắt đầu hand 0","bắt đầu hand 7 fold","hand 7","bắt đầu hand -7","bắt đầu hand 7.5"]) {
    expect(numberedHandCommand(text)).toBeNull();
  }
});
