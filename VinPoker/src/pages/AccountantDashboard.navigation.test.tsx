import {render,screen,fireEvent,waitFor,cleanup} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {MemoryRouter} from "react-router-dom";
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({loading:false,user:{id:"test"},isAdmin:false})}));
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
