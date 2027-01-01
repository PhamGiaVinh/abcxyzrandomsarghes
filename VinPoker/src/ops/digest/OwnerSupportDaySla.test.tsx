import {render,screen} from "@testing-library/react";
import {it,expect} from "vitest";
import SlaAtClose, { readSlaAtClose } from "./OwnerSupportDaySla";

const start="2026-12-01T18:00:00Z", end="2026-12-01T23:00:00Z";
const ids=[1,2,3,4].map(n=>"11111111-1111-4111-8111-00000000000"+n);
const props={tickets:ids,end,zone:"Asia/Ho_Chi_Minh"};
const row={id:ids[0],dept:"cashier",opened:start,due:"2026-12-01T22:59:59.999999Z",revision:1,reply:null,at:null};
const cases=[row,{...row,id:ids[1],due:end},{...row,id:ids[2],due:null,revision:null},
  {...row,id:ids[3],reply:ids[0],at:"2026-12-01T19:00:00Z"}];
const counts={cashier:{late:1,within:1,unrated:1,replied:1}};
it("checks the full open cohort, exact deadline, receipts and department breakdown",()=>{
  const {rerender}=render(<SlaAtClose snapshot={readSlaAtClose({...props,value:{cases,counts}})}/>);
  expect(screen.getByText("Thu ngân · 1 quá hạn · 3 chờ phản hồi")).toBeTruthy();
  expect(screen.getByText(/Chưa có hạn · 1/)).toBeTruthy();
  for (const value of [undefined,{cases,counts:{}},{cases:[row,row,...cases.slice(2)],counts},
    {cases:[{...row,due:end},...cases.slice(1)],counts},
    {cases:[...cases.slice(0,3),{...cases[3],at:end}],counts},
    {cases:[{...row,dept:"floor"},...cases.slice(1)],counts}]) {
    rerender(<SlaAtClose snapshot={readSlaAtClose({...props,value})}/>);
    expect(screen.getByText(/Chưa đủ dữ liệu hạn phản hồi/)).toBeTruthy();
    expect(screen.queryByText(/Thu ngân/)).toBeNull();
  }
  rerender(<SlaAtClose snapshot={readSlaAtClose({...props,tickets:[],value:{cases:[],counts:{}}})}/>);
  expect(screen.getByText(/Không có phiếu nhân viên còn mở/)).toBeTruthy();
});
