import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {comparisonWindow,PeriodComparison} from "./PeriodComparison";
import type {ClubFinanceSummary} from "@/hooks/useClubFinanceSummary";
const h=vi.hoisted(()=>({read:vi.fn(),excel:vi.fn()}));
vi.mock("@/hooks/useClubFinanceSummary",()=>({useClubFinanceSummary:h.read}));
vi.mock("@/lib/exportExcel",()=>({exportToExcel:h.excel}));
afterEach(()=>{cleanup();vi.resetAllMocks()});
const report=(amount=10)=>({
  revenue:{total:amount+50},net:amount+10,fnbAvailable:true,
  perClub:[{clubId:"a",name:"A",revenue:amount,cost:20,net:amount-20},
    {clubId:"b",name:"B",revenue:50,cost:20,net:30}]
}) as ClubFinanceSummary;
const view=(clubFilter="all")=><PeriodComparison from="2024-03-01" to="2024-03-10" clubFilter={clubFilter} summary={report()} loading={false} updatedAt={Date.now()}/>;
function open(summary:ClubFinanceSummary,age=0){
  h.read.mockReturnValue({summary,updatedAt:Date.now()-age,loading:false});
  const page=render(view());
  expect(h.read).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"previous"}});
  return page;
}
it("compares inclusive dates without overlaps and handles leap months",()=>{
  expect(comparisonWindow("2024-03-01","2024-03-10","weekday")).toEqual({from:"2024-02-16",to:"2024-02-25"});
  expect(comparisonWindow("2024-03-01","2024-03-10","month")).toEqual({from:"2024-02-01",to:"2024-02-29"});
  expect(comparisonWindow("2026-01-01","2026-01-01","previous")).toEqual({from:"2025-12-31",to:"2025-12-31"});
  expect(()=>comparisonWindow("2026-02-29","2026-03-01","previous")).toThrow();
});
it("joins by club ID and exports only selected rows, including a negative net",()=>{
  const previous=report(40);previous.perClub.reverse();
  const page=open(previous);
  expect(h.read).toHaveBeenCalledWith({clubFilter:"all",from:"2024-02-20",to:"2024-02-29"});
  fireEvent.change(screen.getByLabelText("CLB đối chiếu"),{target:{value:"a"}});
  fireEvent.click(screen.getByText("Xuất so sánh"));
  const [rows,columns]=h.excel.mock.calls[0];
  expect(rows).toHaveLength(3);
  expect(rows[2]).toMatchObject({id:"a",key:"net",old:20,current:-10,change:-30});
  expect(columns[5].get(rows[2])).toBe(-30);
  page.rerender(view("b"));
  expect(screen.queryByText("Xuất so sánh")).toBeNull();
});
it.each(["membership","duplicates","missing","totals"])("withholds invalid comparison %s",reason=>{
  const previous=report();
  if(reason==="membership")previous.perClub[0].clubId="other";
  if(reason==="duplicates")previous.perClub[0].clubId="b";
  if(reason==="missing")previous.fnbAvailable=false;
  if(reason==="totals")previous.net++;
  open(previous);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByText("Xuất so sánh")).toBeNull();
});
it("does not export stale comparisons",()=>{
  open(report(),16000);
  expect(screen.getByText("Xuất so sánh")).toBeDisabled();
});

it("requires timestamps for both periods and rejects future receipts",()=>{
 for(const updatedAt of [undefined,Date.now()+60000]){
  h.read.mockReturnValue({summary:report(),updatedAt,loading:false});
  const page=render(view());
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"previous"}});
  const button=screen.getByText("Xuất so sánh");
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(h.excel).not.toHaveBeenCalled();
  page.unmount();
 }
});
