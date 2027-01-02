import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MetricValue } from "./MetricValue";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("emphasizes only a changed reading and cancels the effect when replaced", () => {
  const { getByText, rerender, unmount } = render(<MetricValue value="100" />);
  const output = getByText("100");
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  Object.defineProperty(output, "animate", { value: animate });
  rerender(<MetricValue value="100" />);
  expect(animate).not.toHaveBeenCalled();
  rerender(<MetricValue value="102" />);
  expect(getByText("102")).toBe(output);
  expect(animate).toHaveBeenCalledOnce();
  rerender(<MetricValue value="98" />);
  expect(cancel).toHaveBeenCalledOnce();
  expect(animate).toHaveBeenCalledTimes(2);
  unmount();
  expect(cancel).toHaveBeenCalledTimes(2);
});

it("displays the actual value immediately with reduced motion", () => {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  const { getByText, rerender } = render(<MetricValue value={2} />);
  const animate = vi.fn();
  Object.defineProperty(getByText("2"), "animate", { value: animate });
  rerender(<MetricValue value={0} />);
  expect(getByText("0")).toBeInTheDocument();
  expect(animate).not.toHaveBeenCalled();
});

it("batches changes while displaying confirmed totals immediately and resets on scope change", () => {
  vi.useFakeTimers();
  const card = (amount: number, scope = "A:July") =>
    <MetricValue value={String(amount)} live={{ amount, scope }} />;
  const { getByText, queryByText, rerender } = render(card(9));
  const animate = vi.fn();
  Object.defineProperty(getByText("9"), "animate", { value: animate });
  rerender(card(10));
  rerender(card(12));
  expect(getByText("12")).toBeVisible();
  expect(animate).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(300));
  expect(getByText("+3")).toBeVisible();
  rerender(card(12));
  act(() => vi.advanceTimersByTime(500));
  expect(animate).toHaveBeenCalledOnce();
  rerender(card(20, "B:July"));
  expect(queryByText("+3")).toBeNull();
  rerender(card(30, "B:July"));
  rerender(card(1, "B:August"));
  act(() => vi.advanceTimersByTime(500));
  expect(queryByText(/^[+-]/)).toBeNull();
});

it("suppresses motion, ignores a reversed burst and expires negative deltas", () => {
  vi.useFakeTimers();
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
  const card = (amount: number) => <MetricValue value={amount} live={{ amount, scope: "A", format: n => n+" ₫" }} />;
  const { getByText, queryByText, rerender } = render(card(10));
  const animate = vi.fn();
  Object.defineProperty(getByText("10"), "animate", { value: animate });
  rerender(card(11));
  rerender(card(10));
  act(() => vi.advanceTimersByTime(300));
  expect(queryByText(/₫/)).toBeNull();
  rerender(card(5));
  act(() => vi.advanceTimersByTime(300));
  expect(getByText("-5 ₫")).toBeVisible();
  expect(animate).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(3000));
  expect(queryByText(/₫/)).toBeNull();
});
