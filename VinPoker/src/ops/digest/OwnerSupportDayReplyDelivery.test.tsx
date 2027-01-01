import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import ReplyDelivery from "./OwnerSupportDayReplyDelivery";

const ids = ["987:2", "987:3", "987:4", "987:5"];
const sources = {"987:2":"queued","987:3":"suppressed","987:4":"unknown","987:5":"pending"};
const counts = {queued:1,suppressed:1,unknown:1,pending:1,total:4};

it("matches each group to the frozen list and clears old references on revision change", () => {
  const {rerender} = render(<ReplyDelivery value={{sources,counts}} unconfirmed={ids}/>);
  expect(screen.getByText("Chưa rõ kết quả · 1").parentElement?.textContent).toContain("987:4");
  for (const id of ids) expect(screen.getAllByText(id)).toHaveLength(1);
  for (const value of [undefined, {sources,counts:{...counts,queued:0,unknown:2}},
    {sources:{...sources,"987:2":"invalid"},counts},{sources:{...sources,"987:6":"queued"},counts}]) {
    rerender(<ReplyDelivery value={value} unconfirmed={ids}/>);
    expect(screen.getByText(/Chưa đủ dữ liệu/)).toBeTruthy();
    expect(screen.queryByText("987:4")).toBeNull();
  }
  for(const list of [undefined, [...ids.slice(1),"987:6"], [...ids.slice(1),"987:4"]]){
    rerender(<ReplyDelivery value={{sources,counts}} unconfirmed={list}/>);
    expect(screen.getByText(/Chưa đủ dữ liệu/)).toBeTruthy();
  }
  rerender(<ReplyDelivery value={{sources:{},counts:{queued:0,suppressed:0,unknown:0,pending:0,total:0}}} unconfirmed={[]}/>);
  expect(screen.getByText("Tin bot chưa xác nhận lúc 06:00 · 0")).toBeTruthy();
});
