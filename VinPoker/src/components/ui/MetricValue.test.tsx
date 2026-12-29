import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MetricValue } from "./MetricValue";

afterEach(() => {
  cleanup();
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
