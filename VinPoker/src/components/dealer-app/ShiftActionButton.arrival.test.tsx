import { cleanup, render } from "@testing-library/react";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import viMessages from "@/i18n/locales/vi.json";
import type { DealerShiftView } from "@/types/dealerApp";
import { ShiftActionButton } from "./ShiftActionButton";

vi.mock("@/hooks/dealer/useShiftActions", () => ({ useShiftActions: () => ({ isPending: false }) }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { dealerPoolBridge: true } }));
const i18n = createInstance();
void i18n.init({ lng: "vi", resources: { vi: { translation: viMessages } } });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it.each(["07:50", "08:10", "08:11"])("does not infer rotation from the device clock at %s", time => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-30T" + time + ":00+07:00"));
  const shift = {
    scheduledStartAt: "2026-12-30T08:00:00+07:00",
    checkedInAt: time === "07:50" ? "2026-12-30T07:49:00+07:00" : "2026-12-30T08:10:02+07:00",
    status: "checked_in",
  } as DealerShiftView;
  const view = render(
    <I18nextProvider i18n={i18n}><ShiftActionButton shift={shift} /></I18nextProvider>
  );
  expect(view.container.textContent).not.toMatch(/pool/i);
  expect(view.container.textContent).toContain("Giờ check-in theo lịch và giờ chấm công được ghi riêng.");
  expect(view.getByRole("button")).toBeDisabled();
});
