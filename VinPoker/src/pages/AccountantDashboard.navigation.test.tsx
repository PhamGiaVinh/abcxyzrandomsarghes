import i18n from "@/i18n";
import {act,render,screen,fireEvent,waitFor,cleanup} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {MemoryRouter} from "react-router-dom";
const auth=vi.hoisted(()=>({loading:false,user:{id:"test"},isAdmin:false,session:{}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>auth}));
vi.mock("@/hooks/useOperationalCapabilities",()=>({useOperationalCapabilities:()=>({loading:false,allows:()=>true})}));
vi.mock("@/lib/featureFlags",()=>({FEATURES:{accountantWorkspace:true,salaryTabV2:true}}));
vi.mock("@/lib/staffSalary/dataSource",()=>({staffSalarySource:()=>"live"}));
const { clubs, capabilities } = vi.hoisted(() => ({ clubs: vi.fn(), capabilities: vi.fn() }));
vi.mock("@/hooks/staffSalary/useStaffSalary",()=>({useSalaryClubs:clubs}));
vi.mock("@/hooks/accountant/useAccountantCapabilities",()=>({useAccountantCapabilities:capabilities}));
vi.mock("./StaffSalaryChot",()=>({default:()=> <p>Salary fixture</p>}));
vi.mock("./ClubExpenses",()=>({default:()=> <p>Expense fixture</p>}));
vi.mock("@/components/cashier/DealerPayrollTab",()=>({default:()=> <p>Dealer fixture</p>}));
vi.mock("@/components/accountant/StaffDirectoryManager",()=>({StaffDirectoryManager:({clubId}:{clubId:string})=><p>Directory {clubId}</p>}));
vi.mock("@/components/accountant/AccountantFnbTab",()=>({AccountantFnbTab:()=> <p>FNB fixture</p>}));
vi.mock("@/components/accountant/AccountantFinanceTab",()=>({AccountantFinanceTab:()=> <p>Report fixture</p>}));
import AccountantDashboard from "./AccountantDashboard";
vi.mock("@/components/cashier/DealerPtWageTab",()=>({default:({clubIds, readOnly, finalizeStatements}:{clubIds:string[];readOnly:boolean;finalizeStatements:boolean})=>
  <p>PT {clubIds.join(",")} {readOnly ? "read" : finalizeStatements ? "statement" : "pay"}</p>}));
const owner = { id: "test-club", name: "TEST", role: "owner" };
beforeEach(() => {
  clubs.mockReturnValue({ data: [owner] });
  capabilities.mockReturnValue({ caps: { state: "ok" } });
});
afterEach(cleanup);
it("keeps three work tabs and loads personnel settings only on demand",async()=>{
 render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
 expect(screen.getAllByRole("tab")).toHaveLength(3);
 expect(screen.queryByText("Directory test-club")).toBeNull();
 fireEvent.click(screen.getByText("Danh sách nhân viên và mức lương"));
 await waitFor(()=>expect(screen.getByText("Directory test-club")).toBeVisible());
 expect(screen.queryByText("FNB fixture")).toBeNull();
});

it.each([
  [{ isLoading: true }, "Đang tải danh sách CLB…"],
  [{ data: [] }, "Chưa có CLB nào trong danh sách kế toán."],
  [{ data: [owner], isError: true }, "Không tải được danh sách CLB. Vui lòng thử lại."],
  [{ isPaused: true }, "Đang chờ kết nối để tải danh sách CLB."],
] as const)("shows one club status without an invented role for %j", (query, message) => {
  clubs.mockReturnValue(query);
  capabilities.mockReturnValue({ caps: { state: "loading" } });
  render(<MemoryRouter><AccountantDashboard /></MemoryRouter>);
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByText("ADMIN")).toBeNull();
  expect(screen.queryByText(/lỗi mạng/)).toBeNull();
  expect(screen.queryByText("Salary fixture")).toBeNull();
});

it("keeps a remaining club selectable when the selected club disappears", () => {
  const view = <MemoryRouter><AccountantDashboard /></MemoryRouter>;
  const { rerender } = render(view);
  expect(screen.getByText("Salary fixture")).toBeVisible();
  clubs.mockReturnValue({ data: [{ ...owner, id: "other", name: "TEST Y" }] });
  rerender(<MemoryRouter><AccountantDashboard /></MemoryRouter>);
  expect(screen.getByText("CLB đã chọn không còn trong danh sách. Vui lòng chọn CLB khác.")).toBeVisible();
  expect(screen.getByRole("combobox")).toBeVisible();
  expect(screen.queryByText("Salary fixture")).toBeNull();
  expect(capabilities).toHaveBeenLastCalledWith(null);
});

it("distinguishes a pending permission check from a failed one", () => {
  clubs.mockReturnValue({ data: [{ ...owner, role: "accountant" }] });
  capabilities.mockReturnValue({ caps: { state: "loading" } });
  const { rerender } = render(<MemoryRouter><AccountantDashboard /></MemoryRouter>);
  expect(screen.getByText("Đang kiểm tra quyền kế toán…")).toBeVisible();
  expect(screen.queryByText(/lỗi mạng/)).toBeNull();
  capabilities.mockReturnValue({ caps: { state: "network_error" } });
  rerender(<MemoryRouter><AccountantDashboard /></MemoryRouter>);
  expect(screen.getByText(/lỗi mạng/)).toBeVisible();
  expect(screen.queryByText("Salary fixture")).toBeNull();
});

it.each([["owner", "statement"], ["accountant", "read"]])("binds PT to one %s club", (role, mode) => {
  clubs.mockReturnValue({data:[{...owner,role}]});
  capabilities.mockReturnValue({caps:{state:"ok",payroll:true}});
  render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Dealer PT"}));
  expect(screen.getByText("PT test-club " + mode)).toBeVisible();
});
it("never mounts a PT reader for an accountant without payroll permission", () => {
  clubs.mockReturnValue({data:[{...owner,role:"accountant"}]});
  capabilities.mockReturnValue({caps:{state:"ok",payroll:false}});
  render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  const pt = screen.queryByRole("button",{name:"Dealer PT"});
  if (pt) fireEvent.click(pt);
  expect(screen.queryByText(/PT test-club/)).toBeNull();
});

it("does not load a closed directory after returning to payroll",async()=>{
  render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  fireEvent.click(screen.getByText("Danh sách nhân viên và mức lương"));
  expect(await screen.findByText("Directory test-club")).toBeVisible();
  const select=(name:string)=>fireEvent.mouseDown(screen.getByRole("tab",{name}),{button:0});
  select("Sổ chi phí");
  expect(screen.getByText("Expense fixture")).toBeVisible();
  select("Bảng lương");
  expect(screen.getByText("Salary fixture")).toBeVisible();
  expect(screen.queryByText("Directory test-club")).toBeNull();
});
it("resets the PT view and expanded salary controls on a new session for the same actor",async()=>{
  const view=render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  fireEvent.click(screen.getByText("Danh sách nhân viên và mức lương"));
  await screen.findByText("Directory test-club");
  fireEvent.click(screen.getByRole("button",{name:"Dealer PT"}));
  expect(screen.getByText("PT test-club statement")).toBeVisible();
  auth.session={};
  view.rerender(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  expect(screen.queryByText("Directory test-club")).toBeNull();
  expect(screen.queryByText("PT test-club statement")).toBeNull();
  expect(screen.getByText("Salary fixture")).toBeVisible();
});
it("retains the selected scope and view on locale changes and identifies the single club",async()=>{
  render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Dealer PT"}));
  try{
    for(const language of ["en","zh-CN","th","ko","ja","vi"]){
      await act(async()=>{await i18n.changeLanguage(language)});
      expect(screen.getByRole("heading",{name:i18n.t("accountDesk.title")})).toBeVisible();
      expect(screen.getByText("TEST")).toBeVisible();
      expect(screen.getByRole("tab",{name:i18n.t("accountDesk.payroll")})).toBeVisible();
      expect(screen.getByText("PT test-club statement")).toBeVisible();
      expect(capabilities).toHaveBeenLastCalledWith(owner.id);
    }
  }finally{await act(async()=>{await i18n.changeLanguage("vi")})}
});

it("does not reload closed F&B details when the report tab reopens",async()=>{
  render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  const select=(name:string)=>fireEvent.mouseDown(screen.getByRole("tab",{name}),{button:0});
  select("Báo cáo");
  fireEvent.click(screen.getByText("Chi tiết bán hàng F&B"));
  expect(await screen.findByText("FNB fixture")).toBeVisible();
  select("Sổ chi phí");
  select("Báo cáo");
  expect(screen.getByText("Report fixture")).toBeVisible();
  expect(screen.queryByText("FNB fixture")).toBeNull();
});

it("discards the owner directory and PT context immediately after a role change",async()=>{
  const view=render(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  fireEvent.click(screen.getByText("Danh sách nhân viên và mức lương"));
  await screen.findByText("Directory test-club");
  fireEvent.click(screen.getByRole("button",{name:"Dealer PT"}));
  clubs.mockReturnValue({data:[{...owner,role:"accountant"}]});
  capabilities.mockReturnValue({caps:{state:"ok",staff:true,payroll:false}});
  view.rerender(<MemoryRouter><AccountantDashboard/></MemoryRouter>);
  expect(screen.getByText("Salary fixture")).toBeVisible();
  expect(screen.queryByText("Directory test-club")).toBeNull();
  expect(screen.queryByText(/PT test-club/)).toBeNull();
});

it('requires an explicit accounting club per session and does not resurrect a removed selection',async()=>{
 const other={...owner,id:'other',name:'TEST Y'};
 clubs.mockReturnValue({data:[owner,other]});
 const renderDesk=()=> <MemoryRouter><AccountantDashboard/></MemoryRouter>;
 const view=render(renderDesk());
 expect(capabilities).toHaveBeenLastCalledWith(null);
 expect(screen.queryByText('Salary fixture')).toBeNull();
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
 const choose=async()=>{
   fireEvent.keyDown(screen.getByRole('combobox'),{key:'ArrowDown'});
   fireEvent.click(await screen.findByRole('option',{name:'TEST Y'}));
   expect(capabilities).toHaveBeenLastCalledWith('other');
 };
 try{
   await choose();
   clubs.mockReturnValue({data:[owner]});view.rerender(renderDesk());
   clubs.mockReturnValue({data:[other,owner]});view.rerender(renderDesk());
   expect(screen.queryByText('Salary fixture')).toBeNull();
   await choose();
   auth.session={};view.rerender(renderDesk());
   expect(capabilities).toHaveBeenLastCalledWith(null);
   expect(screen.queryByText('Salary fixture')).toBeNull();
 }finally{Reflect.deleteProperty(HTMLElement.prototype,'scrollIntoView')}
});
