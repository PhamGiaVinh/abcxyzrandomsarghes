import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "@/i18n";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import FnbAdmin from "./FnbAdmin";
import FnbCounter from "./FnbCounter";
import FnbKitchenDisplay from "./FnbKitchenDisplay";
import FnbServe from "./FnbServe";
import FnbHub from "./FnbHub";

const h = vi.hoisted(() => ({
  clubs: [{id:"a",name:"Lotus Club"},{id:"b",name:"River Club"}],
  role: "can_fnb_server", rpc: vi.fn(), kitchen: vi.fn(), serve: vi.fn(),
}));
vi.mock("@/hooks/useOperationalCapabilities",()=>({useOperationalCapabilities:()=>({
  loading:false,error:false,allows:()=>true,
  hasFacet:(field:string,id?:string)=>id==="a"||!id||(id==="b"&&(h.role==="can_owner"||field===h.role)),
})}));
vi.mock("@/hooks/useFnbClubs",()=>({useFnbClubs:()=>({clubs:h.clubs,loading:false,user:{id:"staff"}})}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:"staff"},loading:false,isClubOwner:true})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:h.rpc,from:vi.fn(),channel:vi.fn()}}));
vi.mock("@/hooks/useFnbKitchen",()=>({useFnbKitchen:(id:string)=>{h.kitchen(id);return {data:[]}}}));
vi.mock("@/hooks/useFnbServe",()=>({useFnbServeQueue:(id:string)=>{h.serve(id);return {data:[]}}}));
vi.mock("@/hooks/useFnbLinkTargets",()=>({useFnbLinkTargets:()=>({})}));
vi.mock("@/hooks/useFnbCreateIntent",()=>({useFnbCreateIntent:()=>({})}));
vi.mock("@/components/fnb/OrderEntryPanel",()=>({OrderEntryPanel:({clubId}:{clubId:string})=><p>order-{clubId}</p>}));
vi.mock("@/components/fnb/admin/MenuManager",()=>({MenuManager:({clubId}:{clubId:string})=><p>menu-{clubId}</p>}));
function Path(){const {pathname,search}=useLocation();return <output>{pathname+search}</output>}
function mount(Page:typeof FnbHub,search="?club=b"){
  const client=new QueryClient();
  const view=()=> <MemoryRouter initialEntries={["/fnb/hub"+search]}><QueryClientProvider client={client}>
    <Page/><Path/>
  </QueryClientProvider></MemoryRouter>;
  const r=render(view());
  return ()=>r.rerender(view());
}
beforeEach(()=>{
  h.clubs=[{id:"a",name:"Lotus Club"},{id:"b",name:"River Club"}];h.role="can_fnb_server";
  h.serve.mockReset();h.kitchen.mockReset();h.rpc.mockReset();
});
it("shows only the selected club's service role and passes its id without write actions",()=>{
  mount(FnbHub,"?club=b&t=stale");
  expect(screen.queryByText("Quản trị")).toBeNull();
  expect(screen.queryByText("Bếp")).toBeNull();
  expect(screen.queryByText("Quầy")).toBeNull();
  fireEvent.click(screen.getByText("Phục vụ"));
  expect(screen.getByText("/fnb/serve?club=b")).toBeVisible();
  expect(h.rpc).not.toHaveBeenCalled();
});
it("never inherits admin rights from the other club",()=>{
  mount(FnbAdmin);
  expect(screen.queryByText(/menu-/)).toBeNull();
  expect(screen.getByRole("combobox")).toBeVisible();
});
it("loads the chosen owner's menu only while owner access remains valid",()=>{
  h.role="can_owner";
  const refresh=mount(FnbAdmin);
  expect(screen.getByText("menu-b")).toBeVisible();
  h.role="can_fnb_server";refresh();
  expect(screen.queryByText(/menu-/)).toBeNull();
});
it("keeps the counter and order recovery on B and never falls through to A",()=>{
  h.role="can_fnb_cashier";
  const refresh=mount(FnbCounter);
  expect(screen.getByText("order-b")).toBeVisible();
  h.clubs=h.clubs.slice(0,1);refresh();
  expect(screen.queryByText(/order-/)).toBeNull();
  expect(h.rpc).not.toHaveBeenCalled();
});
it("mounts service queue for B only, and stops reading when service access is removed",()=>{
  const refresh=mount(FnbServe);
  expect(h.serve).toHaveBeenCalledWith("b");
  h.serve.mockClear();h.role="can_fnb_kitchen";refresh();
  expect(h.serve).not.toHaveBeenCalled();
});
it("keeps kitchen data disabled until the selected club grants kitchen access",()=>{
  const refresh=mount(FnbKitchenDisplay);
  expect(h.kitchen).toHaveBeenLastCalledWith(undefined);
  h.role="can_fnb_kitchen";refresh();
  expect(h.kitchen).toHaveBeenLastCalledWith("b");
});
it.each(["","?club=gone","?club=a&club=b","?club="])("requires explicit selection on ambiguous or stale club %s",query=>{
  mount(FnbCounter,query);
  expect(screen.queryByText(/order-/)).toBeNull();
  expect(screen.getByRole("combobox")).toBeVisible();
  expect(h.rpc).not.toHaveBeenCalled();
});

it.each([
  ["en", "Menu", "New order", "No cash orders waiting."],
  ["zh-CN", "菜单", "新建订单", "没有待收现金的订单。"],
  ["ja", "メニュー", "新規注文", "現金回収待ちの注文はありません。"],
  ["ko", "메뉴", "새 주문", "현금 수금 대기 주문이 없습니다."],
  ["th", "เมนู", "สร้างออเดอร์", "ไม่มีออเดอร์รอเก็บเงินสด"],
])("localizes the current club without mutating orders (%s)", async (locale, menu, create, empty) => {
  h.role="can_owner";
  try {
    await act(async () => { await i18n.changeLanguage(locale); });
    mount(FnbAdmin);
    mount(FnbCounter);
    mount(FnbServe);
    expect(screen.getByRole("tab", { name: menu })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: create })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(empty)).toBeVisible();
    expect(h.rpc).not.toHaveBeenCalled();
  } finally {
    await act(async () => { await i18n.changeLanguage("vi"); });
  }
});
