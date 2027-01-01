import { useRef, useState } from "react";
import { act, waitFor, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
function Thread({ rows=[original,next], paging }:{rows?: Parameters<typeof useThreadReply>[0];paging?:{more:boolean;busy:boolean;failed:boolean;load:()=>Promise<void>}}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  const area=useRef<HTMLDivElement>(null);
  const r=useThreadReply(rows,ref,area,false,undefined,{paging});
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
it('reaches an unloaded original across pages and focuses the exact row',async()=>{
 enable();
 const load=vi.fn();
 function History(){
  const [rows,update]=useState<Parameters<typeof useThreadReply>[0]>([next]);
  return <Thread rows={rows} paging={{more:rows.length<3,busy:false,failed:false,load:async()=>{
    load();update(rows.length===1?[{id:'tied',content:original.content},...rows]:[original,...rows]);
  }}}/>;
 }
 render(<History/>);
 fireEvent.click(screen.getByRole('button',{name:/Tin nhắn gốc/}));
 await waitFor(()=>expect(document.activeElement?.getAttribute('data-find-id')).toBe(id));
 expect(load).toHaveBeenCalledTimes(2);
});
it('stops on unchanged cursors and allows a deliberate retry',async()=>{
 enable();
 const load=vi.fn(async()=>{});
 render(<Thread rows={[next]} paging={{more:true,busy:false,failed:false,load}}/>);
 fireEvent.click(screen.getByRole('button',{name:/Tin nhắn gốc/}));
 await screen.findByText(/Thử lại/);
 expect(load).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:/Tin nhắn gốc/}));
 expect(load).toHaveBeenCalledTimes(2);
});
it.each(['stop','hidden','removed'])('ignores delayed quote pages after %s',async change=>{
 enable();
 let finish!:()=>void;
 const load=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve}));
 const paging={more:true,failed:false,busy:false,load};
 const view=render(<Thread rows={[next]} paging={paging}/>);
 fireEvent.click(screen.getByRole('button',{name:/Tin nhắn gốc/}));
 expect(load).toHaveBeenCalledTimes(1);
 if(change==='stop')fireEvent.click(screen.getByText(/Dừng/));
 if(change==='hidden'){
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
  fireEvent(document,new Event('visibilitychange'));hidden.mockRestore();
 }
 if(change==='removed')view.rerender(<Thread rows={[]} paging={paging}/>);
 view.rerender(<Thread rows={[original,next]} paging={paging}/>);
 await act(async()=>{finish();await new Promise(r=>setTimeout(r,50))});
 expect(document.activeElement?.getAttribute('data-find-id')).not.toBe(id);
 expect(load).toHaveBeenCalledTimes(1);
});
function enable(){
 vi.spyOn<{ readonly chatReplies: boolean }, "chatReplies">(FEATURES,"chatReplies","get").mockReturnValue(true);
 Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
}

it('bounds a single jump to ten pages and resumes at the last cursor',async()=>{
 enable();
 const load=vi.fn();
 function History(){
  const [rows,update]=useState<Parameters<typeof useThreadReply>[0]>([next]);
  return <Thread rows={rows} paging={{more:true,busy:false,failed:false,load:async()=>{
    load(rows[0].id);
    update([rows.length===11?original:{id:String(rows.length),content:'Earlier'},...rows]);
  }}}/>;
 }
 render(<History/>);
 fireEvent.click(screen.getByRole('button',{name:/Tin nhắn gốc/}));
 fireEvent.click(await screen.findByText('Tìm tiếp trong tin cũ'));
 await waitFor(()=>expect(document.activeElement?.getAttribute('data-find-id')).toBe(id));
 expect(load).toHaveBeenCalledTimes(11);
 expect(new Set(load.mock.calls.map(([cursor])=>cursor)).size).toBe(11);
});
