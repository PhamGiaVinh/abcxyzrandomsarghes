import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OrderEntryPanel } from "./OrderEntryPanel";

vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({ data: {tables:[], players:[]} }) }));
vi.mock("@/lib/featureFlags", () => ({ FEATURES: { fnbComp:true, fnbTableLink:false } }));
const menu = () => ({
  categories: [{id:"drink", name:"Nước uống", is_active:true},{id:"food", name:"Món ăn", is_active:true}],
  items: [
    {id:"tea",name:"Trà đào",category_id:"drink",price_vnd:35000,is_active:true},
    {id:"pho",name:"Phở bò",category_id:"food",price_vnd:75000,is_active:true},
    {id:"old",name:"Trà đá",category_id:"drink",price_vnd:10000,is_active:false},
  ],
});
let current = menu();
vi.mock("@/hooks/useFnbMenu", () => ({ useFnbMenu: () => ({data:current}) }));

it("filters the local catalogue only and preserves the full order and retry ID", () => {
  const send=vi.fn();
  const view=(resetKey=0)=><OrderEntryPanel clubId="b" resetKey={resetKey} submitting={false} onSubmit={send}/>;
  const r=render(view());
  const search=screen.getByRole("searchbox");
  fireEvent.change(screen.getByLabelText("Khách"),{target:{value:"Test A"}});
  fireEvent.change(screen.getByPlaceholderText("Bàn 3"),{target:{value:"Bàn 12"}});
  fireEvent.change(search,{target:{value:"tra dao"}});
  expect(screen.queryByText("Trà đá")).toBeNull();
  expect(screen.queryByText("Phở bò")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/Trà đào/}));
  fireEvent.click(screen.getByRole("button",{name:"Tăng Trà đào"}));
  fireEvent.click(screen.getByRole("button",{name:"Món ăn"}));
  expect(screen.getByText("Không có món phù hợp.")).toBeVisible();
  fireEvent.change(search,{target:{value:"pho bo"}});
  fireEvent.click(screen.getByRole("button",{name:/Phở bò/}));
  fireEvent.click(screen.getByRole("button",{name:/Xem đơn.*3/}));
  expect(screen.getByRole("heading",{name:"Đơn hàng"})).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Tạo đơn & thu tiền"}));
  const first=send.mock.calls[0][0];
  expect(first).toMatchObject({table_label:"Bàn 12",customer_name:"Test A"});
  expect(first.subtotal_vnd).toBe(145000);
  expect(first.items.map((x:{qty:number})=>x.qty)).toEqual([2,1]);
  fireEvent.click(screen.getByRole("button",{name:"Thêm món"}));
  expect(search).toHaveFocus();
  fireEvent.change(search,{target:{value:"absent"}});
  fireEvent.click(screen.getByRole("button",{name:"Tạo đơn & thu tiền"}));
  expect(send.mock.calls[1][0]).toEqual(first);
  r.rerender(view(1));
  expect(search).toHaveValue("");
  expect(screen.getByRole("button",{name:"Tất cả"})).toHaveAttribute("aria-pressed","true");
  expect(screen.queryByRole("button",{name:/Xem đơn/})).toBeNull();
  expect(screen.getByRole("button",{name:"Tạo đơn & thu tiền"})).toBeDisabled();
});
it("lets staff remove a line by its full accessible name without submitting",()=>{
  const send=vi.fn();
  render(<OrderEntryPanel clubId="a" submitting={false} resetKey={0} onSubmit={send}/>);
  fireEvent.click(screen.getByRole("button",{name:/Trà đào/}));
  fireEvent.click(screen.getByRole("button",{name:"Giảm Trà đào"}));
  expect(screen.queryByRole("button",{name:"Giảm Trà đào"})).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

it.each(["hidden","deleted","empty","price","name"])("blocks a stale %s line for both order and COMP", kind => {
  current=menu();
  const send=vi.fn(), comp=vi.fn(), invalidate=vi.fn();
  const view=(open=false)=><OrderEntryPanel clubId="a" submitting={false} resetKey={0} onSubmit={send}
    onSubmitComp={comp} onInvalidateComp={open ? invalidate : undefined}/>;
  const r=render(view());
  fireEvent.click(screen.getByRole("button",{name:/Trà đào/}));
  fireEvent.click(screen.getByRole("button",{name:/Phở bò/}));
  fireEvent.click(screen.getByRole("button",{name:/COMP/}));
  const initial=comp.mock.calls[0][0];
  current=menu();
  if(kind==="empty") current.items=[];
  if(kind==="deleted") current.items.shift();
  if(kind==="hidden") current.items[0].is_active=false;
  if(kind==="price") current.items[0].price_vnd=45000;
  if(kind==="name") current.items[0].name="Trà sen";
  r.rerender(view(true));
  expect(invalidate).toHaveBeenCalled();
  const warnings=screen.getAllByRole("alert");
  expect(warnings).toHaveLength(kind==="empty"?2:1);
  expect(warnings[0]).toHaveTextContent("Trà đào");
  const order=screen.getByRole("button",{name:"Tạo đơn & thu tiền"});
  expect(order).toBeDisabled();
  expect(screen.getByRole("button",{name:/COMP/})).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
  if(kind==="empty") {
    fireEvent.click(screen.getAllByRole("button",{name:"Bỏ món"})[0]);
    expect(screen.getByRole("alert")).toHaveTextContent("Phở bò");
    expect(order).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"Bỏ món"}));
    expect(screen.getByText("Chưa có món nào đang bán.")).toBeVisible();
    expect(send).not.toHaveBeenCalled();
    return;
  }
  const changed=kind==="name" || kind==="price";
  fireEvent.click(screen.getByRole("button",{name:changed?"Cập nhật món":"Bỏ món"}));
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(order);
  const draft=send.mock.calls[0][0];
  expect(draft.client_request_id).toBe(initial.client_request_id);
  expect(draft.subtotal_vnd).toBe(kind==="price"?120000:changed?110000:75000);
  expect(draft.items.map((i:{name_snapshot:string})=>i.name_snapshot)).toEqual(changed?[kind==="name"?"Trà sen":"Trà đào","Phở bò"]:["Phở bò"]);
});
