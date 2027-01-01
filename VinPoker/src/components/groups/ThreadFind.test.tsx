import { createRef, useRef, useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ThreadFind } from "./ThreadFind";

it("navigates only loaded text inside this thread without marking anything on typing", () => {
  const history = createRef<HTMLDivElement>();
  const rows = [{ id: "1", content: "Đổi bàn" }, { id: "2", content: "doi ban", kind: "image" }, { id: "3", content: "ĐỔI BÀN" }];
  const view = (scope: string, messages = rows) => <>
    <div data-find-id="3">Other thread</div>
    <div className="relative"><ThreadFind key={scope} history={history} messages={messages} /></div>
    <div ref={history}>{messages.map(m => <div key={m.id} data-find-id={m.id}>{m.id}</div>)}</div>
  </>;
  const { rerender } = render(view("a"));
  const jump = vi.fn();
  history.current!.querySelectorAll("div").forEach(el => { el.scrollIntoView = jump; });
  fireEvent.click(screen.getByRole("button"));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "doi ban" } });
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  expect(jump).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(jump).toHaveBeenCalledTimes(1);
  expect(screen.getByText("3")).toHaveAttribute("data-found");
  expect(screen.getByText("Other thread")).not.toHaveAttribute("data-found");
  rerender(view("a", [...rows, {id:"4", content:"Đổi bàn"}]));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByText("1")).toHaveAttribute("data-found");
  expect(screen.getByText("3")).not.toHaveAttribute("data-found");
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByText("1")).not.toHaveAttribute("data-found");
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByRole("searchbox")).toHaveValue("");
  rerender(view("b", []));
  expect(screen.queryByRole("searchbox")).toBeNull();
});

it("bounds each scan and resumes from the first unsearched page", async () => {
  const load = vi.fn();
  function LongThread() {
    const history = useRef<HTMLDivElement>(null);
    const [rows, setRows] = useState([{id:"12", content:"New"}]);
    const paging = {
      more: rows.length < 12, busy: false, failed: false,
      load: async () => {
        load();
        setRows(current => [{id:String(12-current.length),content:"Old"}, ...current]);
      },
    };
    return <ThreadFind history={history} messages={rows} paging={paging}/>;
  }
  render(<LongThread/>);
  fireEvent.click(screen.getByRole("button"));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, {target:{value:"missing"}});
  fireEvent.keyDown(input, {key:"Enter"});
  await screen.findByText(/Tìm tiếp trong tin cũ|Continue searching|threadFind.continue/);
  expect(load).toHaveBeenCalledTimes(10);
  fireEvent.keyDown(input, {key:"Enter"});
  await screen.findByText(/Đã đến đầu cuộc trò chuyện|Start of conversation reached|threadFind.end/);
  expect(load).toHaveBeenCalledTimes(11);
  expect(screen.queryByRole("button",{name:/threadFind.extend/})).toBeNull();
});

it("does not loop on a stale cursor", async () => {
  const load = vi.fn(async () => {});
  render(<ThreadFind history={createRef()} messages={[{id:"1",content:"test"}]}
    paging={{more:true,busy:false,failed:false,load}}/>);
  fireEvent.click(screen.getByRole("button"));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"no match"}});
  fireEvent.keyDown(input,{key:"Enter"});
  await waitFor(()=>expect(screen.getByRole("search").querySelector("div[role=status]")).toHaveTextContent(/Thử lại|Retry|threadFind.retry/i));
  expect(load).toHaveBeenCalledTimes(1);
});

it("centers the matched line of a tall message, not its quote, without scrolling for new arrivals", () => {
  const history = createRef<HTMLDivElement>();
  const original = "Đổi bàn";
  const body = "🪷 " + "Dòng cũ\n".repeat(90) + original;
  const view = (extra = false) => <>
    <ThreadFind history={history} messages={[{ id: "1", content: body }, ...(extra ? [{id:"2",content:"Đổi bàn"}] : [])]} />
    <div ref={history}><div data-find-id="1"><span>Đổi bàn</span><p data-find-text>{body}</p></div></div>
  </>;
  const { rerender } = render(view());
  const area = history.current!;
  const row = area.querySelector("div")!;
  row.scrollIntoView = vi.fn();
  area.getBoundingClientRect = () => ({top:100,height:400} as DOMRect);
  Object.defineProperty(area,"clientHeight",{value:400});
  const previous = Range.prototype.getClientRects;
  const ranges: string[] = [];
  Range.prototype.getClientRects = function () {
    ranges.push(this.toString());
    return [{top:1100,height:20}] as unknown as DOMRectList;
  };
  try {
    fireEvent.click(screen.getByRole("button"));
    const input=screen.getByRole("searchbox");
    fireEvent.change(input,{target:{value:"doi ban"}});
    fireEvent.keyDown(input,{key:"Enter"});
    expect(ranges).toContain(original);
    expect(area.scrollTop).toBe(810);
    area.scrollTop=50;
    rerender(view(true));
    expect(area.scrollTop).toBe(50);
    fireEvent.keyDown(input,{key:"Escape"});
    expect(row).not.toHaveAttribute("data-found");
  } finally {
    if(previous) Range.prototype.getClientRects=previous;
    else Reflect.deleteProperty(Range.prototype,"getClientRects");
  }
});

it("returns to the original reading position after loading older rows, new arrivals and query edits", () => {
  const history = createRef<HTMLDivElement>();
  const view = (ids: string[]) => <>
    <ThreadFind history={history} messages={ids.map(id => ({id, content: id === "first" ? "Bàn" : "new"}))}/>
    <div ref={history}>{ids.map(id => <div key={id} data-find-id={id}>{id}</div>)}</div>
  </>;
  const {rerender} = render(view(["first", "reading"]));
  const area = history.current!;
  Object.defineProperty(area, "clientHeight", {value: 300});
  area.getBoundingClientRect = () => ({top: 90, bottom:390} as DOMRect);
  area.scrollTop = 500;
  const first = screen.getByText("first");
  first.getBoundingClientRect = () => ({top:-410,bottom:-350} as DOMRect);
  first.scrollIntoView = () => {area.scrollTop = 0};
  const row = screen.getByText("reading");
  let offset = 475;
  row.getBoundingClientRect = () => ({top:90+offset-area.scrollTop,bottom:180+offset-area.scrollTop} as DOMRect);
  fireEvent.click(screen.getByRole("button"));
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, {target:{value:"ban"}});
  expect(screen.queryByLabelText(/Quay lại vị trí đang đọc|Return to reading position|threadFind.returnToReading/)).toBeNull();
  fireEvent.keyDown(input, {key:"Enter"});
  expect(area.scrollTop).toBe(0);
  offset += 150;
  rerender(view(["older", "first", "reading", "incoming"]));
  fireEvent.change(input, {target:{value:"another"}});
  expect(area.scrollTop).toBe(0);
  fireEvent.click(screen.getByLabelText(/Quay lại vị trí đang đọc|Return to reading position|threadFind.returnToReading/));
  expect(area.scrollTop).toBe(650);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(first).not.toHaveAttribute("data-found");
});

it("forgets the reading position when the anchored message leaves this history", () => {
  const history = createRef<HTMLDivElement>();
  const view = (ids:string[]) => <>
    <ThreadFind history={history} messages={ids.map(id=>({id,content:id}))}/>
    <div ref={history}>{ids.map(id=><div key={id} data-find-id={id}>{id}</div>)}</div>
  </>;
  const {rerender}=render(view(["reading","target"]));
  Object.defineProperty(history.current!,"clientHeight",{value:200});
  history.current!.getBoundingClientRect=()=>({top:0,bottom:200} as DOMRect);
  screen.getByText("reading").getBoundingClientRect=()=>({top:10,bottom:60} as DOMRect);
  screen.getByText("target").scrollIntoView=vi.fn();
  fireEvent.click(screen.getByRole("button"));
  const input=screen.getByRole("searchbox");
  fireEvent.change(input,{target:{value:"target"}});
  fireEvent.keyDown(input,{key:"Enter"});
  expect(screen.getByLabelText(/Quay lại vị trí đang đọc|Return to reading position|threadFind.returnToReading/)).toBeVisible();
  rerender(view(["target"]));
  expect(screen.queryByLabelText(/Quay lại vị trí đang đọc|Return to reading position|threadFind.returnToReading/)).toBeNull();
  rerender(view(["reading","target"]));
  expect(screen.queryByLabelText(/Quay lại vị trí đang đọc|Return to reading position|threadFind.returnToReading/)).toBeNull();
});
