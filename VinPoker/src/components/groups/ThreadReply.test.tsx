import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useThreadReply, replyFields } from "./ThreadReply";
import { FEATURES } from "@/lib/featureFlags";
import { matchDirectTextReceipt, directTextHash, readDirectTextIntent, retainDirectTextIntent } from "@/lib/directTextIntent";
import { prepareGroup, confirmGroup } from "@/lib/groupSend";

vi.mock("@/lib/featureFlags",()=>({FEATURES:{get chatReplies(){return false}}}));
const id="10000000-0000-4000-8000-000000000001";
const second="10000000-0000-4000-8000-000000000002";
const original={id,content:"Đổi bàn lúc 19h"};
const next={id:second,content:"Được",reply_to_id:id};
function Thread({ rows=[original,next] }:{rows?: Parameters<typeof useThreadReply>[0]}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  const area=useRef<HTMLDivElement>(null);
  const r=useThreadReply(rows,ref,area,false);
  return <><div ref={area}>{rows.map(m=><div data-find-id={m.id} key={m.id}>
    {r.quote(m)}{r.action(m,false)}</div>)}</div>{r.composer}<textarea ref={ref}/></>;
}
afterEach(()=>{cleanup();vi.restoreAllMocks();sessionStorage.clear()});
it("keeps the previous contract when disabled",()=>{
  render(<Thread/>);
  expect(screen.queryByRole("button")).toBeNull();
  expect(replyFields(null)).toEqual({});
  expect(()=>replyFields(id)).toThrow();
});
it("quotes loaded messages only and never shows image references",()=>{
  vi.spyOn<{ readonly chatReplies: boolean }, "chatReplies">(FEATURES,"chatReplies","get").mockReturnValue(true);
  const view=render(<Thread/>);
  fireEvent.click(screen.getAllByRole("button",{name:"Trả lời"})[0]);
  expect(screen.getByRole("textbox")).toHaveFocus();
  expect(screen.getByRole("status")).toHaveTextContent(original.content);
  fireEvent.click(screen.getByRole("button",{name:"Hủy trả lời"}));
  expect(screen.queryByRole("status")).toBeNull();
  view.rerender(<Thread rows={[{...original,kind:"image",content:"private-chat:v1:abc"},next]}/>);
  expect(screen.queryByText(/private-chat/)).toBeNull();
  view.rerender(<Thread rows={[next]}/>);
  expect(screen.getByText("Tin gốc chưa tải hoặc không còn khả dụng")).toBeVisible();
  expect(screen.queryByText(original.content)).toBeNull();
});
it("binds a pending DM and group receipt to the same parent on retry",async()=>{
  const intent={version:1 as const,messageId:second,actorId:"a",chatId:"c",contentHash:await directTextHash("ok"),replyTo:id};
  retainDirectTextIntent(sessionStorage,intent);
  expect(readDirectTextIntent(sessionStorage,"a","c")).toEqual(intent);
  const row={id:second,content:"ok",kind:"text",sender_id:"a",chat_id:"c",created_at:new Date().toISOString()};
  expect(await matchDirectTextReceipt(intent,row)).toBeNull();
  expect(await matchDirectTextReceipt(intent,{...row,reply_to_id:id})).toBeTruthy();
  const g={...row,group_id:"g",deleted_at:null,attachment_url:null,attachment_type:null,attachment_name:null,attachment_size:null};
  const receipt=await prepareGroup({...g,reply_to_id:id});
  await expect(confirmGroup(receipt,g)).rejects.toThrow();
  await expect(confirmGroup(receipt,{...g,reply_to_id:id})).resolves.toBeTruthy();
});
