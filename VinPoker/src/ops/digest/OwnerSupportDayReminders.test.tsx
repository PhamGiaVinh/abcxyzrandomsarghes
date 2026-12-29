import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import Reminders from "./OwnerSupportDayReminders";

const period = { zone:"Asia/Ho_Chi_Minh", start:"2026-11-01T06:00:00+07:00", end:"2026-11-02T06:00:00+07:00" };
const row = { id:"97fe45ca-314f-4623-b25d-3531c41abeab", state:"accepted", at:period.start };
it("distinguishes receipts, open claims, empty and unavailable evidence", () => {
  const {rerender} = render(<Reminders {...period} value={[row]} />);
  expect(screen.getByText(/Telegram đã nhận · 1/)).toBeTruthy();
  expect(screen.getByText(row.id)).toBeTruthy();
  const old = {...row, at:"2026-10-30T06:00:00+07:00"};
  rerender(<Reminders {...period} value={[{...old,state:"pending"}]} />);
  expect(screen.getByText(/Đang xử lý lúc chốt · 1/)).toBeTruthy();
  rerender(<Reminders {...period} value={[]} />);
  expect(screen.getByText(/Telegram đã nhận · 0/)).toBeTruthy();
  for (const value of [undefined,[old],[row,row],[{...row,state:"queued"}],[{...row,at:period.end}]]) {
    rerender(<Reminders {...period} value={value} />);
    expect(screen.getByText(/Chưa đủ dữ liệu lời nhắc/)).toBeTruthy();
    expect(screen.queryByText(row.id)).toBeNull();
  }
});
