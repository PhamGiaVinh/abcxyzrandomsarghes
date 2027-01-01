import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

async function request(
  op: "my_staff_food" | "closed_transcripts" | "erase_transcript" | "case_followup" | "my_sharing" | "share_customer" | "share_activity" | "customer",
  args: Record<string, string | boolean>,
) {
  const { data, error } = await supabase.rpc(
    ("assistant_" + op) as never,
    args as never,
  );
  if (error) throw error;
  return data as unknown;
}

const sharing = z.object({ ticket: z.string().uuid(), shared: z.boolean(),
  revision: z.string().regex(/^\d+$/).optional(), activity: z.boolean().optional(),
});
export function TicketConsent(
  { club, binding }: { club: string; binding: string },
) {
  const [state, setState] = useState<z.infer<typeof sharing> | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function check(change: boolean, activity = false) {
    setBusy(true);
    setFailed(false);
    const args = { p_club: club, p_binding: binding };
    try {
      if (change && state) {
        const ok = activity && state.revision && !state.shared
          ? await request("share_activity", {...args,p_ticket:state.ticket,p_expected:state.revision})
          : await request("share_customer", {
          ...args,
          p_ticket: state.ticket,
          p_share: !state.shared,
        });
        if (ok !== true) throw Error();
      }
      setState(sharing.nullable().parse(await request("my_sharing", args)));
    } catch {
      setState(undefined);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-live="polite" className="space-y-2 border-t pt-3">
      {failed && (
        <p>
          Chưa xác minh được quyền chia sẻ. Vui lòng kiểm tra lại.
        </p>
      )}
      {state === null && <p>Chưa có phiếu mở sau khi liên kết.</p>}
      {state
        ? (
          <>
            <p>
              Phiếu #{state.ticket.slice(0, 8)} ·{" "}
              {state.shared ? "Đang chia sẻ" : "Chưa chia sẻ"}
            </p>
            <p>
              Chỉ nhân viên phụ trách phiếu này được xem tổng lượt đăng ký, đăng
              ký lại, đăng ký đã xác nhận và số phiếu hỗ trợ tại CLB. Quyền xem
              kết thúc khi bạn dừng chia sẻ hoặc phiếu đóng.
            </p>
            <Button disabled={busy} onClick={() => check(true)}>
              {state.shared ? "Dừng chia sẻ" : "Chia sẻ cho phiếu này"}
            </Button>
            {state.activity && <p className="font-medium">Đang chia sẻ thêm hoạt động tại CLB.</p>}
            {(!state.shared && state.revision || state.activity) && <div className="space-y-2 rounded-lg bg-muted p-3">
              <p>Hồ sơ mở rộng gồm ngôn ngữ của phiếu, ngày đầu sử dụng dịch vụ có ghi nhận,
                số ngày dự giải, số đêm phòng đã đặt có nhận phòng, số đơn ăn uống đã giao qua bot
                và lựa chọn nhận tin tiếp thị tại CLB này. Chia sẻ không thay đổi lựa chọn nhận tin.</p>
              {!state.shared && <Button type="button" variant="outline" className="h-auto whitespace-normal"
                disabled={busy} onClick={()=>check(true,true)}>Chia sẻ kèm hoạt động tại CLB</Button>}
            </div>}
            <FoodCredit key={club + binding + state.ticket} club={club} binding={binding} ticket={state.ticket}/>
            <Followup key={state.ticket} club={club} binding={binding} ticket={state.ticket}/>
          </>
        )
        : null}
      <Button variant="outline" disabled={busy} onClick={() => check(false)}>
        Kiểm tra phiếu hỗ trợ
      </Button>
    </section>
  );
}

const staffOrders = z.array(z.object({
  order: z.string().uuid(), created: z.string().datetime({ offset: true }), linked: z.boolean(),
})).max(30);

function FoodCredit({ club, binding, ticket }: { club: string; binding: string; ticket: string }) {
  const [orders, show] = useState<z.infer<typeof staffOrders>>();
  const [selected, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState("");
  const lock = useRef(false);
  async function load(order?: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    notify("");
    select("");
    try {
      const rows = staffOrders.parse(await request("my_staff_food", {
        p_club: club, p_binding: binding, p_ticket: ticket, ...(order ? { p_order: order } : {}),
      }));
      if (order) {
        if (rows.length !== 1 || rows[0].order !== order || !rows[0].linked) throw Error();
        show(previous => previous?.map(row => row.order === order ? rows[0] : row));
        notify("Đã ghi nhận nguồn hỗ trợ cho đơn #" + order.slice(0, 8) + ".");
      } else show(rows);
    } catch {
      show(undefined);
      notify("Chưa xác minh được kết quả. Kiểm tra lại phiếu và danh sách đơn.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return <details className="space-y-2 rounded-lg border p-3">
    <summary className="cursor-pointer font-medium">Đơn F&B được nhân viên hỗ trợ</summary>
    <p>Chỉ xác nhận đơn bạn đã nhờ nhân viên tạo qua phiếu này. CLB lưu liên kết giữa đơn và phiếu
      để báo cáo hiệu quả hỗ trợ của AI. Thao tác này không đặt món, thu tiền hoặc chia sẻ hồ sơ.</p>
    <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>Tra đơn của tôi</Button>
    {orders?.length === 0 && <p>Chưa có đơn phù hợp với phiếu này.</p>}
    {orders?.length === 30 && <p>Hiển thị 30 đơn gần nhất.</p>}
    {orders?.map(row => <div key={row.order} className="space-y-1 border-t pt-2">
      <p>#{row.order.slice(0, 8)} · {new Date(row.created).toLocaleString("vi-VN")}</p>
      {row.linked ? <p>Đã ghi nhận</p> : selected === row.order ? <>
        <p className="break-all">Xác nhận nguồn hỗ trợ cho đơn {row.order}?</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => void load(row.order)}>Đúng, ghi nhận</Button>
          <Button type="button" variant="outline" onClick={() => select("")}>Bỏ qua</Button>
        </div>
      </> : <Button type="button" variant="outline" disabled={busy} onClick={() => select(row.order)}>Chọn đơn #{row.order.slice(0, 8)}</Button>}
    </div>)}
    {message && <p role="status">{message}</p>}
  </details>;
}

const closedTickets = z.array(z.object({
  ticket:z.string().uuid(),closed_at:z.string().datetime({offset:true}),
})).max(20);

export function TranscriptRemoval({club,binding}:{club:string;binding:string}) {
  const [items,setItems]=useState<z.infer<typeof closedTickets>>();
  const [selected,select]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,notify]=useState("");
  async function run(ticket?:string) {
    setBusy(true);
    notify("");
    const args={p_club:club,p_binding:binding};
    try {
      if(ticket){
        if(await request("erase_transcript",{...args,p_ticket:ticket})!==true) throw Error();
        setItems(undefined);
        notify("Đã xóa nội dung phiếu #"+ticket.slice(0,8)+" khỏi VinPoker.");
      } else {
        setItems(closedTickets.parse(await request("closed_transcripts",args)));
      }
    } catch {
      setItems(undefined);
      notify("Chưa xác minh được kết quả. Hãy tải lại danh sách phiếu.");
    } finally { select(""); setBusy(false); }
  }
  return <section className="space-y-2 border-t pt-3 text-sm">
    <Button type="button" variant="outline" disabled={busy} onClick={()=>run()}>Quản lý nội dung phiếu đã đóng</Button>
    {message && <p role="status">{message}</p>}
    {items && <p>{items.length ? "Tối đa 20 phiếu gần nhất đủ điều kiện xóa." : "Chưa có phiếu đủ điều kiện xóa."}</p>}
    {items?.map(({ticket,closed_at})=><div key={ticket} className="space-y-2">
      <p>Phiếu #{ticket.slice(0,8)} · Đóng {new Date(closed_at).toLocaleString("vi-VN")}</p>
      {selected===ticket ? <>
        <p>Xóa vĩnh viễn nội dung trao đổi của bạn và nhân viên trên VinPoker. Tin trong Telegram, lịch sử xử lý và chứng từ vẫn được giữ.</p>
        <Button type="button" variant="destructive" disabled={busy} onClick={()=>run(ticket)}>Xác nhận xóa nội dung</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={()=>select("")}>Bỏ qua</Button>
      </> : <Button type="button" variant="outline" disabled={busy} onClick={()=>select(ticket)}>Xóa nội dung #{ticket.slice(0,8)}</Button>}
    </div>)}
  </section>;
}

const followup = z.object({
  ticket:z.string().uuid(), previous:z.string().uuid(),
  closedAt:z.string().datetime({offset:true}), linked:z.boolean(),
});
function Followup({club,binding,ticket}:{club:string;binding:string;ticket:string}) {
  const [item,setItem]=useState<z.infer<typeof followup>|null>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  async function load(previous?:string){
    setBusy(true);
    setFailed(false);
    try {
      const result=followup.nullable().parse(await request("case_followup",{
        p_club:club,p_binding:binding,p_ticket:ticket,...(previous?{p_previous:previous}:{}),
      }));
      if((result && result.ticket!==ticket) || (previous && (!result?.linked || result.previous!==previous))) throw Error();
      setItem(result);
    } catch { setItem(undefined); setFailed(true); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2 border-t pt-3">
    {failed && <p role="alert">Chưa xác minh được phiếu cũ. Hãy kiểm tra lại.</p>}
    {item===null && <p>Chưa có phiếu đã đóng phù hợp.</p>}
    {!item ? <Button type="button" variant="outline" disabled={busy} onClick={()=>load()}>Tìm phiếu đã đóng gần nhất</Button> :
      item.linked ? <p>Đã ghi nhận yêu cầu tiếp nối phiếu #{item.previous.slice(0,8)}.</p> : <>
        <p>Phiếu #{item.previous.slice(0,8)} đã đóng lúc {new Date(item.closedAt).toLocaleString("vi-VN")}.
          Chỉ xác nhận nếu bạn đang hỏi tiếp cùng vấn đề. Quyền chia sẻ hồ sơ giữ nguyên.</p>
        <Button type="button" disabled={busy} onClick={()=>load(item.previous)}>Xác nhận cùng vấn đề</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={()=>setItem(undefined)}>Bỏ qua</Button>
      </>}
  </div>;
}
const count = z.number().int().nonnegative();
const languages = {vi:"Tiếng Việt",en:"Tiếng Anh","zh-CN":"Tiếng Trung",ja:"Tiếng Nhật",ko:"Tiếng Hàn",th:"Tiếng Thái"};
const activitySchema = z.object({
  language:z.enum(["vi","en","zh-CN","ja","ko","th"]).nullable(),
  firstDay:z.string().date().nullable(), attendanceDays:count.nullable(),
  roomNights:count, meals:count, marketing:z.boolean(),
});
function Activity({value}:{value:z.infer<typeof activitySchema>}) {
  const rows = [
    ["Ngôn ngữ của phiếu",value.language && languages[value.language]],
    ["Ngày đầu dùng dịch vụ có ghi nhận",value.firstDay?.split("-").reverse().join("/")],
    ["Ngày dự giải có check-in",value.attendanceDays],
    ["Đêm đã đặt qua bot có nhận phòng",value.roomNights],
    ["Đơn ăn uống qua bot đã thanh toán và giao",value.meals],
    ["Nhận tin tiếp thị qua Telegram",value.marketing ? "Đã đồng ý" : "Chưa đồng ý"],
  ] as const;
  return <div className="space-y-1 rounded-lg bg-muted p-3">
    <h4 className="font-semibold">Hoạt động tại CLB</h4>
    <dl>{rows.map(([name,value])=><div key={name} className="flex flex-wrap justify-between gap-x-2 py-1">
      <dt>{name}</dt><dd className="font-semibold tabular-nums">{value ?? "Chưa có dữ liệu"}</dd>
    </div>)}</dl>
    <p className="text-xs">Ngày vận hành bắt đầu lúc 06:00 theo giờ CLB. Ngày đầu tính từ lần dự giải, nhận phòng, đi xe hoặc nhận món có xác minh.</p>
  </div>;
}
const summary = z.object({
  activity: activitySchema.optional(),
  registrations: count,
  reentries: count,
  confirmed: count,
  cases: count,
  open: count,
});
const labels = {
  registrations: "Tổng lượt đăng ký (kể cả đã hủy)",
  reentries: "Trong đó đăng ký lại",
  confirmed: "Đăng ký đã xác nhận",
  cases: "Phiếu từ khi liên kết",
  open: "Phiếu đang mở",
};
export function CustomerSummary(
  { club, ticket, category }: { club: string; ticket: string; category?: "complaint" | "support" | null },
) {
  const [data, setData] = useState<z.infer<typeof summary> | null>();
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    function clear() {
      generation.current++;
      setData(undefined);
      setBusy(false);
    }
    document.addEventListener("visibilitychange", clear);
    window.addEventListener("blur", clear);
    return () => {
      generation.current++;
      document.removeEventListener("visibilitychange", clear);
      window.removeEventListener("blur", clear);
    };
  }, []);
  useEffect(() => {
    if (data) {
      const timer = setTimeout(() => setData(undefined), 10000);
      return () => clearTimeout(timer);
    }
  }, [data]);
  async function read() {
    const id = ++generation.current;
    setBusy(true);
    setData(undefined);
    try {
      const value = summary.nullable().parse(
        await request("customer", { p_club: club, p_ticket: ticket }),
      );
      if (id === generation.current) setData(value);
    } catch {
      if (id === generation.current) setData(null);
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }
  return (
    <section className="space-y-2 text-sm" aria-live="polite">
      <Button
        variant="outline"
        disabled={busy}
        onClick={data ? () => setData(undefined) : read}
      >
        {data ? "Ẩn hồ sơ" : "Xem hồ sơ hỗ trợ"}
      </Button>
      {data === null && (
        <p>Không thể xem hồ sơ. Kiểm tra quyền và sự đồng ý của khách.</p>
      )}
      {data && (
        <>
          <dl className="rounded-lg bg-muted p-3">
            {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
              <div className="flex justify-between gap-2" key={key}>
                <dt>{labels[key]}</dt>
                <dd className="font-semibold tabular-nums">{data[key]}</dd>
              </div>
            ))}
          </dl>
          {category !== undefined && data.open === 1 && <div className="space-y-1">
            <p className="font-semibold">Khiếu nại đang mở · {category === null ? "Chưa phân loại" : category === "complaint" ? 1 : 0}</p>
            <p className="text-xs">Chỉ tính phiếu hiện tại trên liên kết Telegram này.</p>
          </div>}
          {data.activity && <Activity value={data.activity}/> }
          <p className="text-xs">
            Tự ẩn sau 10 giây. Trạng thái đăng ký không xác nhận thanh toán hoặc
            ghế.
          </p>
        </>
      )}
    </section>
  );
}
