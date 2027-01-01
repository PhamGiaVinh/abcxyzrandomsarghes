import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import SupportInbox from "./SupportInbox";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const clubs = [{ id: "a", name: "Club A" }, { id: "b", name: "Club B" }];
const ticket = {
  id: "12345678-0000-4000-8000-000000000001",
  openedAt: "2026-12-01T01:00:00Z",
  locale: "vi",
  state: "waiting",
  mine: false,
  actionRevision: "0",
  sources: [],
};
const ok = (data: unknown) => ({ data, error: null });
beforeEach(() => {
  rpc.mockReset();
});
it("only loads text after taking a ticket, reuses request on retry and clears when changing club", async () => {
  let mine = false, attempt = 0;
  rpc.mockImplementation(async (name, args) => {
    if (name === "assistant_inbox") {
      return ok(
        args.p_club === "a"
          ? [{ ...ticket, mine, actionRevision: mine ? "33" : "0", categoryRevision: mine ? "33:0" : null, state: mine ? "assigned" : "waiting" }]
          : [],
      );
    }
    if (name === "assistant_case_action") {
      mine = true;
      return ok(null);
    }
    if (name === "assistant_case_messages") {
      return ok([{
        direction: "customer",
        text: "Lịch giải?",
        state: "received",
        at: ticket.openedAt,
      }]);
    }
    if (name === "assistant_customer") {
      return ok({
        activity:{language:"ja",firstDay:"2026-10-01",attendanceDays:32,roomNights:7,meals:39,marketing:false},
        registrations: 12,
        reentries: 2,
        confirmed: 8,
        cases: 3,
        open: 1,
      });
    }
    if (name === "assistant_staff_send") {
      return ++attempt === 1 ? { error: { message: "private" } } : ok("queued");
    }
    throw Error(name);
  });
  render(<SupportInbox clubs={clubs} />);
  fireEvent.click(await screen.findByText(/12345678/));
  expect(rpc.mock.calls.some(([n]) => n === "assistant_case_messages")).toBe(
    false,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Nhận phiếu" }));
  await screen.findByText("Lịch giải?");
  expect(rpc).toHaveBeenCalledWith("assistant_case_action", {
    p_club:"a", p_case:ticket.id, p_action:"take", p_expected:"0",
  });
  fireEvent.click(screen.getByText("Xem hồ sơ hỗ trợ"));
  await screen.findByText("12");
  for(const label of ["Tiếng Nhật","01/10/2026","32","7","39","Chưa đồng ý"]) expect(screen.getByText(label)).toBeTruthy();
  expect(rpc).toHaveBeenCalledWith("assistant_customer", {
    p_club: "a",
    p_ticket: ticket.id,
  });
  const box = screen.getByRole("textbox");
  fireEvent.change(box, { target: { value: "Xin chào" } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("private")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
  await waitFor(() => expect(box).toHaveValue(""));
  const sends = rpc.mock.calls.filter(([n]) => n === "assistant_staff_send");
  expect(sends).toHaveLength(2);
  expect(sends[0][1]).toEqual({
    p_club: "a",
    p_case: ticket.id,
    p_text: "Xin chào",
    p_assignment: "33",
    p_request: expect.any(String),
  });
  expect(sends[0][1]).toEqual(sends[1][1]);
  fireEvent.change(box, { target: { value: "Bản nháp" } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "b" } });
  expect(screen.queryByText("12")).toBeNull();
  expect(screen.queryByText("Lịch giải?")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  await screen.findByText("Không có phiếu đang mở.");
});
it("removes case content on permission loss and never shows server details", async () => {
  let denied = false;
  rpc.mockImplementation(async (name) =>
    denied ? { error: { message: "private" } } : ok(
      name === "assistant_inbox"
        ? [{ ...ticket, mine: true, state: "assigned" }]
        : [{
          direction: "customer",
          text: "Sensitive",
          state: "received",
          at: ticket.openedAt,
        }],
    )
  );
  render(<SupportInbox clubs={clubs} />);
  fireEvent.click(await screen.findByText(/12345678/));
  await screen.findByText("Sensitive");
  denied = true;
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("Sensitive")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});
it("discards a delayed response after a different case opens", async () => {
  const other = { ...ticket, id: "87654321-0000-4000-8000-000000000002" };
  let resolve!: (value: unknown) => void;
  const late = new Promise((done) => {
    resolve = done;
  });
  rpc.mockImplementation(async (name, args) => {
    if (name === "assistant_inbox") {
      return ok(
        [ticket, other].map((t) => ({ ...t, mine: true, state: "assigned" })),
      );
    }
    return args.p_case === ticket.id ? late : ok([{
      direction: "customer",
      text: "Current",
      state: "received",
      at: ticket.openedAt,
    }]);
  });
  render(<SupportInbox clubs={clubs} />);
  fireEvent.click(await screen.findByText(/12345678/));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("assistant_case_messages", {
      p_club: "a",
      p_case: ticket.id,
    })
  );
  fireEvent.click(screen.getByText(/87654321/));
  await screen.findByText("Current");
  resolve(
    ok([{
      direction: "customer",
      text: "Previous",
      state: "received",
      at: ticket.openedAt,
    }]),
  );
  await late;
  expect(screen.queryByText("Previous")).toBeNull();
  expect(screen.getByText("Current")).toBeVisible();
});

it.each([
  ["vi", "Xin chào"], ["en", "Hello"], ["zh-CN", "您好"],
  ["ja", "こんにちは"], ["ko", "안녕하세요"], ["th", "สวัสดี"],
])("prepares a reviewed first reply in %s without sending or replacing text", async (locale, start) => {
  rpc.mockImplementation(async name => name === "assistant_inbox"
    ? ok([{ ...ticket, mine: true, state: "assigned", locale }])
    : ok([]));
  render(<SupportInbox clubs={clubs} />);
  fireEvent.click(await screen.findByText(/12345678/));
  const button = await screen.findByRole("button", { name: /Soạn lời chào/ });
  fireEvent.click(button);
  const box = screen.getByRole("textbox") as HTMLTextAreaElement;
  expect(box.value.startsWith(start)).toBe(true);
  fireEvent.change(box, { target: { value: "Custom" } });
  expect(screen.queryByRole("button", { name: /Soạn lời chào/ })).toBeNull();
  expect(box.value).toBe("Custom");
  expect(rpc.mock.calls.some(([name]) => name === "assistant_staff_send")).toBe(false);
});

it("keeps unclassified separate from zero and reads the current ticket after a lost receipt",async()=>{
  let category:string|null=null, revision="71:0";
  rpc.mockImplementation(async(name,args)=>{
    if(name==="assistant_inbox") return ok([{...ticket,state:"assigned",mine:true,category,categoryRevision:revision}]);
    if(name==="assistant_case_messages") return ok([]);
    if(name==="assistant_customer") return ok({registrations:2,reentries:0,confirmed:1,cases:3,open:1});
    if(name==="assistant_classify_case"){
      if(args.p_expected!==revision) throw Error("stale revision");
      category=args.p_category;
      revision="71:1";
      if(category==="complaint") throw Error("lost response");
      return ok(true);
    }
    throw Error(name);
  });
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  fireEvent.click(await screen.findByText("Xem hồ sơ hỗ trợ"));
  await screen.findByText("Khiếu nại đang mở · Chưa phân loại");
  fireEvent.click(screen.getByRole("button",{name:"Khiếu nại"}));
  await screen.findByText("Khiếu nại đang mở · 1");
  expect(rpc).toHaveBeenCalledWith("assistant_classify_case",{p_club:"a",p_case:ticket.id,p_category:"complaint",p_expected:"71:0"});
  fireEvent.click(screen.getByRole("button",{name:"Hỗ trợ thông thường"}));
  await screen.findByText("Khiếu nại đang mở · 0");
  expect(rpc.mock.calls.filter(([n])=>n==="assistant_classify_case")).toHaveLength(2);
  expect(rpc.mock.calls.some(([n])=>n==="assistant_staff_send")).toBe(false);
});

it("removes complaint and profile after losing an assignment during classification", async () => {
  let mine = true;
  rpc.mockImplementation(async name => {
    if (name === "assistant_inbox") return ok(mine
      ? [{...ticket,mine,state:"assigned",category:"complaint",categoryRevision:"101:30"}]
      : [ticket]);
    if (name === "assistant_case_messages") return ok([]);
    if (name === "assistant_customer") return ok({registrations:41,reentries:3,confirmed:10,cases:5,open:1});
    if (name === "assistant_classify_case") {
      mine = false;
      return ok(false);
    }
    throw Error(name);
  });
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  fireEvent.click(await screen.findByText("Xem hồ sơ hỗ trợ"));
  await screen.findByText("Khiếu nại đang mở · 1");
  fireEvent.click(screen.getByRole("button",{name:"Hỗ trợ thông thường"}));
  await screen.findByRole("button",{name:"Nhận phiếu"});
  expect(screen.queryByText(/Khiếu nại/)).toBeNull();
  expect(screen.queryByText("41")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("hides private replies while away and checks the assignment before restoring a draft", async () => {
  let revision = "31:0";
  rpc.mockImplementation(async name => name === "assistant_inbox"
    ? ok([{...ticket,mine:true,state:"assigned",categoryRevision:revision}])
    : ok([{direction:"customer",text:"Private message",state:"received",at:ticket.openedAt}]));
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  await screen.findByText("Private message");
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"Old draft"}});
  fireEvent.blur(window);
  expect(screen.queryByText("Private message")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  revision = "31:4";
  fireEvent.focus(window);
  expect(await screen.findByRole("textbox")).toHaveValue("Old draft");
  fireEvent.click(screen.getByText("Đóng phiếu"));
  fireEvent.blur(window);
  revision = "42:4";
  fireEvent.focus(window);
  expect(await screen.findByRole("textbox")).toHaveValue("");
  expect(screen.queryByText("Xác nhận")).toBeNull();
  expect(rpc.mock.calls.some(([n]) => n === "assistant_staff_send")).toBe(false);
});
it("cannot send a draft with no assignment evidence", async () => {
  rpc.mockImplementation(async name => name === "assistant_inbox"
    ? ok([{...ticket,mine:true,state:"assigned"}]) : ok([]));
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  fireEvent.change(await screen.findByRole("textbox"),{target:{value:"Draft"}});
  expect(screen.getByRole("button",{name:"Gửi"})).toBeDisabled();
});

it("shows a handoff warning and never resubmits across a changed assignment", async () => {
  let revision = "71:1";
  rpc.mockImplementation(async name => {
    if (name === "assistant_inbox") return ok([{...ticket,mine:true,state:"assigned",categoryRevision:revision}]);
    if (name === "assistant_staff_send") {
      revision = "75:1";
      return ok("stale");
    }
    return ok([]);
  });
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  fireEvent.change(await screen.findByRole("textbox"),{target:{value:"Old draft"}});
  fireEvent.click(screen.getByRole("button",{name:"Gửi"}));
  await screen.findByText(/Lượt nhận phiếu đã thay đổi/);
  await waitFor(() => expect(screen.getByRole("textbox")).toHaveValue(""));
  expect(rpc.mock.calls.filter(([n]) => n === "assistant_staff_send")).toEqual([
    ["assistant_staff_send",expect.objectContaining({p_assignment:"71",p_text:"Old draft"})],
  ]);
});

it("dismisses a pending return when another staff member takes over", async () => {
  let actionRevision = "91";
  rpc.mockImplementation(async () => ok([{...ticket,state:"assigned",actionRevision}]));
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  fireEvent.click(await screen.findByText("Trả về hàng chờ"));
  expect(screen.getByText("Xác nhận")).toBeVisible();
  actionRevision = "93";
  fireEvent.click(screen.getByText("Làm mới"));
  await waitFor(() => expect(screen.queryByText("Xác nhận")).toBeNull());
  expect(rpc.mock.calls.every(([n]) => n === "assistant_inbox")).toBe(true);
});

it("blocks actions until the inbox has supplied an action revision", async () => {
  rpc.mockResolvedValue(ok([{...ticket,actionRevision:undefined}]));
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  expect(await screen.findByText("Nhận phiếu")).toBeDisabled();
});

const collision = {...ticket,id:"12345678-0000-4000-8000-000000000002"};
const scopedClubs = [
  {id:"92000000-0000-4000-8000-000000000001",name:"A"},
  {id:"92000000-0000-4000-8000-000000000002",name:"B"},
];
it("filters the exact report ticket in the requested club without claiming or reading messages",async()=>{
  rpc.mockResolvedValue(ok([ticket,collision]));
  render(<SupportInbox clubs={scopedClubs} target={{club:scopedClubs[1].id,ticket:collision.id}}/>);
  const box=await screen.findByRole("searchbox");
  expect(box).toHaveValue(collision.id);
  expect(screen.getByRole("combobox")).toHaveValue(scopedClubs[1].id);
  expect(screen.getAllByRole("button",{name:/12345678/})).toHaveLength(1);
  expect(rpc.mock.calls).toEqual([["assistant_inbox",{p_club:scopedClubs[1].id}]]);
  fireEvent.click(screen.getByRole("button",{name:/12345678/}));
  expect(await screen.findByText(collision.id,{selector:"code"})).toBeTruthy();
  rpc.mockImplementation(async name=>name==="assistant_inbox"?ok([ticket,collision]):ok(null));
  fireEvent.click(screen.getByRole("button",{name:"Nhận phiếu"}));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith("assistant_case_action",{
    p_club:scopedClubs[1].id,p_case:collision.id,p_expected:"0",p_action:"take",
  }));
});
it.each([{club:crypto.randomUUID(),ticket:ticket.id},{club:scopedClubs[0].id,ticket:"12345678"},null])(
  "never defaults to a different inbox for unavailable or invalid targets %#",async target=>{
    render(<SupportInbox clubs={scopedClubs} target={target}/>);
    expect(await screen.findByText("Không thể mở phiếu từ báo cáo. Hãy kiểm tra mã phiếu và quyền tại CLB.")).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
it("keeps a stale target empty, handles collisions and clears filters on club switch",async()=>{
  rpc.mockResolvedValue(ok([ticket,collision]));
  render(<SupportInbox clubs={scopedClubs} target={{club:scopedClubs[0].id,ticket:crypto.randomUUID()}}/>);
  await screen.findByText("Không tìm thấy mã trong các phiếu đang mở mà bạn được xem.");
  expect(screen.queryByRole("button",{name:/12345678/})).toBeNull();
  const box=screen.getByRole("searchbox");
  fireEvent.change(box,{target:{value:"#12345678"}});
  expect(screen.getByText("#"+ticket.id)).toBeTruthy();
  expect(screen.getByText("#"+collision.id)).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("combobox"),{target:{value:scopedClubs[1].id}});
  expect(await screen.findByRole("searchbox")).toHaveValue("");
  expect(rpc).toHaveBeenLastCalledWith("assistant_inbox",{p_club:scopedClubs[1].id});
});

it("prevents acting on a filtered-out ticket while preserving its draft",async()=>{
  rpc.mockImplementation(async name=>name==="assistant_inbox"
    ?ok([{...ticket,mine:true,state:"assigned",actionRevision:"12",categoryRevision:"12:0"},collision])
    :ok([]));
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText("#"+ticket.id));
  const draft=await screen.findByRole("textbox");
  fireEvent.change(draft,{target:{value:"Nội dung riêng của A"}});
  fireEvent.click(screen.getByRole("button",{name:"Đóng phiếu"}));
  const search=screen.getByRole("searchbox");
  fireEvent.change(search,{target:{value:collision.id}});
  expect(screen.queryByRole("button",{name:"Xác nhận"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Gửi"})).toBeNull();
  expect(screen.queryByRole("log")).toBeNull();
  fireEvent.click(screen.getByText("Xóa lọc"));
  expect(await screen.findByRole("textbox")).toHaveValue("Nội dung riêng của A");
  expect(screen.queryByRole("button",{name:"Xác nhận"})).toBeNull();
  expect(rpc.mock.calls.every(([n])=>n==="assistant_inbox"||n==="assistant_case_messages")).toBe(true);
});

it.each(["same","changed","denied"])("recovers a lost send receipt after an offline inbox only for the original assignment (%s)",async mode=>{
  let offline=false, recovered=false;
  rpc.mockImplementation(async name=>{
    if (name==="assistant_staff_send") {
      if(recovered) return ok("accepted");
      offline=true;
      return {status:0,error:{message:"offline"}};
    }
    if(offline) return {status:0,error:{message:"offline"}};
    if(name==="assistant_inbox"){
      if(recovered && mode==="denied") return {status:403,error:{message:"private"}};
      const assignment=recovered && mode==="changed"?"34":"33";
      return ok([{...ticket,mine:true,state:"assigned",categoryRevision:assignment+":0"}]);
    }
    return ok([{direction:"customer",text:"Private message",state:"received",at:ticket.openedAt}]);
  });
  render(<SupportInbox clubs={clubs}/>);
  fireEvent.click(await screen.findByText(/12345678/));
  fireEvent.change(await screen.findByRole("textbox"),{target:{value:"Retry safely"}});
  fireEvent.click(screen.getByRole("button",{name:"Gửi"}));
  await screen.findByText(/Mất kết nối/);
  expect(screen.queryByText("Private message")).toBeNull();
  expect(screen.queryByText(/12345678/)).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  offline=false;
  recovered=true;
  fireEvent.click(screen.getByRole("button",{name:"Làm mới"}));
  const sends=()=>rpc.mock.calls.filter(([name])=>name==="assistant_staff_send");
  if(mode==="denied"){
    await screen.findByText(/Không tải được hộp thư/);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(sends()).toHaveLength(1);
    return;
  }
  const box=await screen.findByRole("textbox");
  expect(sends()).toHaveLength(1);
  expect(box).toHaveValue(mode==="same"?"Retry safely":"");
  if(mode==="same"){
    await screen.findByText(/Chưa xác định kết quả/);
    fireEvent.click(screen.getByRole("button",{name:"Gửi"}));
    await waitFor(()=>expect(box).toHaveValue(""));
    expect(sends()).toHaveLength(2);
    expect(sends()[1][1]).toEqual(sends()[0][1]);
  }
});
