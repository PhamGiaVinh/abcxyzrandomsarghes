import {render, screen, cleanup} from "@testing-library/react";
import {it, expect, afterEach} from "vitest";
import i18n from "@/i18n";
import {computeEconomicsSummary} from "@/lib/series-intelligence/commandCenter";
import type {SeriesEvent} from "@/lib/series-intelligence/nativeData";
import {OverviewCards} from "../OverviewCards";

const flight = (id: string, entries: number | null, repeats: number | null): SeriesEvent => ({
  event_id:id, event_name:id, event_date:null, buy_in:null, fee:null, serviceFeeAmount:null,
  gtd:null, prize_pool_actual:null, total_entries:entries, unique_entries:1, reentries:repeats,
  source:"csv", clubId:"club", missingFields:[],
});

afterEach(async () => { cleanup(); await i18n.changeLanguage("vi"); });

it.each(["vi","en","zh-CN","ko","ja","th"])("describes the flight sample and missing amounts in %s", async lang => {
  await i18n.changeLanguage(lang);
  const economics=computeEconomicsSummary([flight("B",2,1),flight("C",1,0),flight("D",10,null)]);
  const {container}=render(<OverviewCards economics={economics}/>);
  expect(container.textContent).toContain("1 / 3");
  expect(container.textContent).toContain("2/3");
  expect(container.textContent).toContain(i18n.t("seriesMetrics.playersNote"));
  expect(screen.getAllByText(i18n.t("liveFinance.unknown"))).toHaveLength(3);
  expect(container.textContent).not.toMatch(/Doanh thu thật|seriesMetrics\./);
  if(lang!=="vi")expect(container.textContent).not.toMatch(/[ăâđêôơư\u1ea0-\u1ef9]/i);
});

it("distinguishes reported zero re-entries from unavailable figures", () => {
  render(<OverviewCards economics={computeEconomicsSummary([flight("C",1,0)])}/>);
  expect(screen.getByText("0")).toBeInTheDocument();
  expect(screen.getByText(/0 \/ 1/)).toBeInTheDocument();
});
