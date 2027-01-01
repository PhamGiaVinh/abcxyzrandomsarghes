import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import i18n from "@/i18n";
import { EconomicsTable } from "../EconomicsTable";

const row = {
  event_id: "B", event_name: "Sunday Main Event – Flight B", event_date: "2026-12-30",
  buy_in: 900000, fee: 100000, serviceFeeAmount: null, total_entries: 2, unique_entries: 1,
  reentries: 1, prize_pool_actual: 500000, gtd: 123456789, rakeYieldPct: 100 / 9, missingFields: [],
};

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("vi");
});

it.each(["vi", "en", "zh-CN", "ja", "ko", "th"])("renders exact guarantees separately from entered pools in %s", async lang => {
  await i18n.changeLanguage(lang);
  const money = new Intl.NumberFormat(lang, { style: "currency", currency: "VND" });
  const { container } = render(<EconomicsTable rows={[
    row, { ...row, event_id: "C", event_name: "Flight C", gtd: null },
    { ...row, event_id: "D", event_name: "Flight D", gtd: 0 },
  ]} />);
  const [, b, c, d] = screen.getAllByRole("row");
  const guarantee = (r: HTMLElement) => within(r).getAllByRole("cell")[8].textContent;
  expect(guarantee(b)).toContain(money.format(row.gtd));
  expect(guarantee(c)).toContain(i18n.t("seriesTable.noGuarantee"));
  expect(guarantee(c)).not.toContain(money.format(row.prize_pool_actual));
  expect(guarantee(d)).toContain(money.format(0));
  expect(container.textContent).not.toMatch(/seriesTable\.|GTD missing/);
  if (lang !== "vi") expect(container.textContent).not.toMatch(/Kinh tế từng giải|đã nhập/);
});
