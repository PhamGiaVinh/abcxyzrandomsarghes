import { expect, it } from "vitest";
import { cashierWorklistDelay } from "./cashierWorklistDelay";

it("counts the previous read toward the manual bank refresh interval", () => {
  expect(cashierWorklistDelay(true, 0)).toBe(2000);
  expect(cashierWorklistDelay(true, 189)).toBe(1811);
});

it("allows recovery time after slow responses and keeps the standard delay", () => {
  expect(cashierWorklistDelay(true, 1900)).toBe(1000);
  expect(cashierWorklistDelay(true, 9500)).toBe(1000);
  expect(cashierWorklistDelay(false, 700)).toBe(10000);
});

it("refreshes an open unpaid buy-in faster while retaining slow-read recovery", () => {
  const due = { status: "pending", total_pay: 500, received: 100 };
  expect(cashierWorklistDelay(true, 180, due)).toBe(1120);
  expect(cashierWorklistDelay(true, 900, due)).toBe(1000);
  expect(cashierWorklistDelay(true, 180, { ...due, received: 500 })).toBe(1820);
  expect(cashierWorklistDelay(true, 180, { ...due, status: "confirmed" })).toBe(1820);
  expect(cashierWorklistDelay(false, 180, due)).toBe(10000);
});
