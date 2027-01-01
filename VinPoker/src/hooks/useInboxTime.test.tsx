import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useInboxTime } from "./useInboxTime";

let language = "vi";
vi.mock("react-i18next", () => ({ useTranslation: () => ({ i18n: { resolvedLanguage: language } }) }));
function List({ values }: { values: (string | null)[] }) {
  const stamp = useInboxTime();
  return <>{values.map((value, i) => <div key={i}>{stamp(value)}</div>)}</>;
}
const at = (day: number) => new Date(2026, 11, day, 0, 5).toISOString();
beforeEach(() => {
  language = "vi";
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59));
});
afterEach(() => { vi.useRealTimers(); });

it.each(["vi", "en", "zh-CN", "ja", "ko", "th"])("uses local calendar days and full accessible dates in %s", locale => {
  language = locale;
  const { container } = render(<List values={[at(31), at(30), at(25), at(24), null, "bad"]}/>);
  const rows = container.querySelectorAll("time");
  expect(rows).toHaveLength(4);
  expect(rows[0].textContent).toBe("00:05");
  for (const [index, day] of [[1,30],[2,25]]) {
    expect(rows[index].textContent).toBe(new Intl.DateTimeFormat(locale,{weekday:"short"}).format(new Date(at(day))));
  }
  expect(rows[3].textContent).toBe(new Intl.DateTimeFormat(locale,{month:"numeric",day:"numeric"}).format(new Date(at(24))));
  expect(rows[0]).toHaveAttribute("datetime",at(31));
  expect(rows[0].getAttribute("aria-label")).toContain("00:05");
});
it("rolls the whole list over at local midnight and releases the shared timer", () => {
  const timers = vi.getTimerCount();
  const view=render(<List values={[at(31),at(24)]}/>);
  expect(vi.getTimerCount()).toBe(timers+1);
  act(()=>vi.advanceTimersByTime(1100));
  expect(screen.queryByText("00:05")).toBeNull();
  expect(view.container.querySelectorAll("time")[1].textContent).toContain("2026");
  view.unmount();
  expect(vi.getTimerCount()).toBe(timers);
});
it("resyncs after sleep and re-renders on language change",()=>{
  const view=render(<List values={[at(31)]}/>);
  vi.setSystemTime(new Date(2027,0,2,8));
  act(()=>document.dispatchEvent(new Event("visibilitychange")));
  expect(screen.queryByText("00:05")).toBeNull();
  language="en";
  view.rerender(<List values={[at(31)]}/>);
  expect(screen.getByText("Thu")).toBeTruthy();
});
