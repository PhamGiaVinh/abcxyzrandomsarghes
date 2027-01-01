import { cleanup, render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import viMessages from "@/i18n/locales/vi.json";
import type { DealerShiftView } from "@/types/dealerApp";
import { CheckInTimeline } from "./CheckInTimeline";

vi.mock("../ShiftActionButton", () => ({ ShiftActionButton: () => null }));
const i18n = createInstance();
void i18n.init({ lng: "vi", resources: { vi: { translation: viMessages } } });
afterEach(cleanup);

function timeline(checkedInAt: string | null, scheduledStartAt = "2026-12-30T08:00:00+07:00") {
  const shift = {
    scheduledStartAt, checkedInAt, status: checkedInAt ? "checked_in" : "confirmed",
  } as DealerShiftView;
  return render(
    <I18nextProvider i18n={i18n}><CheckInTimeline shift={shift} /></I18nextProvider>
  ).container.textContent;
}

it("shows elapsed minutes from scheduled start even at the ten-minute grace boundary", () => {
  const text = timeline("2026-12-30T01:10:00Z");
  expect(text).toContain("Bắt đầu ca08:00");
  expect(text).toContain("Check-in theo lịch 08:10");
  expect(text).toContain("Muộn 10 phút");
});

it("keeps schedule check-in pending until the assignment has a timestamp", () => {
  expect(timeline(null)).toContain("Chưa check-in theo lịch");
});

it.each(["2026-12-30T00:55:00Z", "2026-12-30T01:00:00Z", "invalid"])(
  "does not show delay or invalid clock for %s", (time) => {
    expect(timeline(time)).not.toMatch(/Muộn|NaN/);
  },
);

it("uses elapsed time across midnight", () => {
  expect(timeline("2026-12-31T00:02:00+07:00", "2026-12-30T23:55:00+07:00")).toContain("Muộn 7 phút");
});

it("does not round up partial minutes", () => {
  expect(timeline("2026-12-30T01:00:59Z")).toContain("Muộn dưới 1 phút");
});

it("dates a check-in after local midnight even on the same UTC date", () => {
  const text = timeline("2026-12-31T17:05:00Z", "2026-12-31T16:55:00Z");
  expect(text).toContain("00:05 (01/01/2027)");
  expect(text).toContain("Muộn 10 phút");
});

it("dates an early arrival on the previous club day", () => {
  const text = timeline("2026-12-31T16:58:00Z", "2026-12-31T17:02:00Z");
  expect(text).toContain("23:58 (31/12/2026)");
  expect(text).not.toContain("Muộn");
});

it("keeps the short time when only the UTC date changes", () => {
  const text = timeline("2027-01-01T00:05:00Z", "2026-12-31T23:55:00Z");
  expect(text).toContain("07:05");
  expect(text).not.toContain("07:05 (");
});

it("shows seconds when comparing a scheduled start with a later check-in", () => {
  const text = timeline("2027-01-01T11:13:05.014Z", "2027-01-01T18:02:59.302+07:00");
  expect(text).toContain("Bắt đầu ca18:02:59");
  expect(text).toContain("Check-in theo lịch 18:13:05");
  expect(text).toContain("Muộn 10 phút");
});

it("shows seconds together with the club date across New Year", () => {
  const text = timeline("2026-12-31T17:05:04Z", "2026-12-31T16:54:59Z");
  expect(text).toContain("23:54:59");
  expect(text).toContain("00:05:04 (01/01/2027)");
  expect(text).toContain("Muộn 10 phút");
});
