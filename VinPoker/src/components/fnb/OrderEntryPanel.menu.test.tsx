import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OrderEntryPanel } from "./OrderEntryPanel";

vi.mock("@/hooks/useFnbLinkTargets", () => ({ useFnbLinkTargets: () => ({ data: {tables:[], players:[]} }) }));
vi.mock("@/hooks/useFnbMenu", () => ({ useFnbMenu: () => ({ data: {
  categories: [{id:"drink", name:"Nước uống", is_active:true},{id:"food", name:"Món ăn", is_active:true}],
  items: [
    {id:"tea",name:"Trà đào",category_id:"drink",price_vnd:35000,is_active:true},
    {id:"pho",name:"Phở bò",category_id:"food",price_vnd:75000,is_active:true},
    {id:"old",name:"Trà đá",category_id:"drink",price_vnd:10000,is_active:false},
  ],
} }) }));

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
