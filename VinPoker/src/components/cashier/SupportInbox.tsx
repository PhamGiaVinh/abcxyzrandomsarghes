import {CustomerSummary} from "../CustomerSupport";
import { useCallback, useEffect, useRef, useState } from "react";
import { Inbox, MessageSquare, RefreshCw, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { z } from "zod";

type Club = { id: string; name: string };
const ticketSchema = z.object({
  id: z.string().uuid(),
  openedAt: z.string().datetime({ offset: true }),
  locale: z.string(),
  state: z.enum(["waiting", "assigned"]),
  mine: z.boolean(),
  actionRevision: z.string().regex(/^(0|[1-9]\d*)$/).optional(),
  category: z.enum(["support","complaint"]).nullable().optional(),
  categoryRevision: z.string().regex(/^[1-9]\d*:\d+$/).nullable().optional(),
});
type Ticket = z.infer<typeof ticketSchema>;
const labels = {
  received: "Đã nhận",
  queued: "Chờ gửi",
  sending: "Đang gửi",
  accepted: "Telegram đã nhận",
  unknown: "Chưa rõ kết quả · cần kiểm tra",
  suppressed: "Đã chặn gửi",
};
const messageSchema = z.object({
  at: z.string().datetime({ offset: true }),
  direction: z.enum(["staff", "customer"]),
  state: z.enum([
    "received",
    "queued",
    "sending",
    "accepted",
    "unknown",
    "suppressed",
  ]),
  text: z.string(),
});
type Message = z.infer<typeof messageSchema>;
type Operation = "classify_case" | "inbox" | "case_action" | "case_messages" | "staff_send";
class Offline extends Error {}
async function call(op: Operation, args: Record<string, string>) {
  const client = supabase as unknown as {
    rpc: (
      name: string,
      args: Record<string, string>,
    ) => PromiseLike<{ data: unknown; error: unknown; status?: number }>;
  };
  const { data, error, status } = await client.rpc("assistant_" + op, args);
  if (error && status === 0) throw new Offline();
  if (error) throw Error("support unavailable");
  return data;
}
const date = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const targetSchema = z.object({club:z.string().uuid(),ticket:z.string().uuid()}).strict();
export default function SupportInbox({ clubs,target }: { clubs: Club[]; target?:unknown }) {
  const parsed=targetSchema.safeParse(target);
  const requested=parsed.success ? parsed.data : undefined;
  const [chosen, setChosen] = useState("");
  const clubId=chosen || requested?.club;
  const club = clubId ? clubs.find(c=>c.id===clubId) : clubs[0];
  if ((target!==undefined && !requested) || (clubId && !club)) {
    return <p role="alert">Không thể mở phiếu từ báo cáo. Hãy kiểm tra mã phiếu và quyền tại CLB.</p>;
  }
  if (!club) return null;
  return (
    <section
      className="min-w-0 space-y-4 [font-family:Inter,system-ui,sans-serif]"
      aria-label="Hộp thư CSKH"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Inbox className="text-primary" size={22} />Hộp thư CSKH
        </h2>
        <select
          aria-label="Câu lạc bộ"
          value={club.id}
          onChange={(e) => setChosen(e.target.value)}
          className="h-11 max-w-full rounded-md border border-input bg-card px-3 text-sm"
        >
          {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </header>
      <Queue key={club.id+":"+(requested?.ticket ?? "")} club={club.id} initialFilter={chosen ? "" : requested?.ticket} />
    </section>
  );
}

function Queue({ club,initialFilter="" }: { club: string;initialFilter?:string }) {
  const [filter,setFilter]=useState(initialFilter);
  const prefix=filter.trim().replace(/^#/,"").toLowerCase();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [selected, setSelected] = useState("");
  const away = useRef(false);
  const [masked, setMasked] = useState(false);
  const [offline, setOffline] = useState(false);
  const [staleReply, setStaleReply] = useState(false);
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState("");
  const [updating, setBusy] = useState(false);
  const [classifying,setClassifying] = useState(false);
  const [categoryWarning,warn] = useState("");
  const busy = updating || classifying;
  const [confirmation, setConfirm] = useState<{
    action: "return" | "close";
    ticket: string;
    revision: string;
  } | null>(null);
  const seq = useRef(0);
  const acting = useRef(false);
  const matches=tickets?.filter(t=>t.id.toLowerCase().startsWith(prefix)) ?? [];
  const shortIds=new Set<string>(), repeated=new Set<string>();
  for (const row of tickets ?? []) {
    const key=row.id.slice(0,8);
    if (shortIds.has(key)) repeated.add(key);
    shortIds.add(key);
  }
  const ticket = tickets?.find((t) => t.id === selected);
  const outsideFilter=!!ticket && !matches.includes(ticket);
  const assignment = ticket?.categoryRevision?.split(":")[0];
  const confirm = confirmation && confirmation.ticket === ticket?.id &&
    confirmation.revision === ticket?.actionRevision ? confirmation.action : null;
  function review(action: "return" | "close") {
    if (ticket?.actionRevision) setConfirm({ action, ticket: ticket.id, revision: ticket.actionRevision });
  }
  useEffect(() => {
    setConfirm(null);
    warn("");
  }, [selected, assignment, ticket?.actionRevision]);
  const refresh = useCallback(async () => {
    if (away.current || document.hidden) return;
    const version = ++seq.current;
    try {
      const list = ticketSchema.array().parse(
        await call("inbox", { p_club: club }),
      );
      if (version !== seq.current) return;
      const current = list.find((t) => t.id === selected);
      const thread = current?.mine && current.state === "assigned"
        ? messageSchema.array().parse(
          await call("case_messages", { p_club: club, p_case: selected }),
        )
        : null;
      if (version !== seq.current) return;
      setMasked(false);
      setOffline(false);
      setTickets(list);
      setMessages(thread);
      setError("");
      if (!current) setSelected("");
    } catch (failure) {
      if (version !== seq.current) return;
      setOffline(failure instanceof Offline);
      if (failure instanceof Offline) {
        // Keep the keyed composer in memory until both reads confirm the same assignment.
        setTickets(rows => rows?.filter(row => row.id === selected && row.mine) ?? null);
        setMessages(previous => previous ? [] : null);
        setConfirm(null);
        setError("Mất kết nối. Làm mới để kiểm tra quyền và lịch sử trước khi gửi lại.");
        return;
      }
      setTickets(null);
      setMessages(null);
      setSelected("");
      setConfirm(null);
      setError(
        "Không tải được hộp thư. Kiểm tra kết nối và quyền CSKH rồi thử lại.",
      );
    }
  }, [club, selected]);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!acting.current && !document.hidden) void refresh();
    }, 10000);
    const hide = () => {
      away.current = true;
      ++seq.current;
      setMasked(true);
      setConfirm(null);
    };
    const focus = () => {
      away.current = false;
      if (!acting.current) void refresh();
    };
    const visibility = () => document.hidden ? hide() : focus();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("blur", hide);
    window.addEventListener("focus", focus);
    return () => {
      seq.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("blur", hide);
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  async function classify(category: "support" | "complaint") {
    if (acting.current || !ticket?.mine || !ticket.categoryRevision || ticket.category === category) return;
    acting.current = true;
    seq.current++;
    setClassifying(true);
    warn("");
    try {
      const ok = await call("classify_case", {
        p_club: club, p_case: ticket.id, p_category: category, p_expected: ticket.categoryRevision,
      });
      if (ok !== true) warn("Phiếu đã thay đổi. Kiểm tra lại phân loại hiện tại.");
    } catch {
      warn("Chưa nhận được xác nhận lưu. Kiểm tra lại phân loại hiện tại.");
    } finally {
      await refresh();
      setClassifying(false);
      acting.current = false;
    }
  }
  async function act(action: "take" | "return" | "close") {
    if (acting.current || !ticket?.actionRevision) return;
    warn("");
    acting.current = true;
    setBusy(true);
    seq.current++;
    try {
      await call("case_action", {
        p_club: club,
        p_case: ticket.id,
        p_action: action,
        p_expected: ticket.actionRevision,
      });
      setMessages(null);
      if (action !== "take") setSelected("");
      await refresh();
    } catch {
      setMessages(null);
      setTickets(null);
      setSelected("");
      setError(
        "Không thể cập nhật phiếu. Hãy làm mới để kiểm tra người phụ trách và trạng thái gửi.",
      );
    } finally {
      setBusy(false);
      acting.current = false;
      setConfirm(null);
    }
  }
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {tickets && !offline
            ? (
              <>
                <span>
                  Chờ nhận{" "}
                  <b className="ml-1 text-primary">
                    {tickets.filter((t) => t.state === "waiting").length}
                  </b>
                </span>
                <span className="text-muted-foreground">
                  Của tôi{" "}
                  <b className="ml-1 text-foreground">
                    {tickets.filter((t) => t.mine).length}
                  </b>
                </span>
              </>
            )
            : !error && "Đang tải…"}
        </div>
        <Button
          disabled={busy}
          variant="outline"
          onClick={() => void refresh()}
        >
          <RefreshCw size={15} />Làm mới
        </Button>
      </div>
      {error && <p role="alert" className="p-4 text-sm">{error}</p>}
      {tickets && !offline && <div className="space-y-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <input type="search" aria-label="Tìm theo mã phiếu" placeholder="Tìm theo mã phiếu"
            autoComplete="off" spellCheck={false} disabled={busy} value={filter}
            onChange={e=>{setFilter(e.target.value);setConfirm(null);}}
            className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"/>
          {filter && <Button type="button" variant="outline" disabled={busy} onClick={()=>{setFilter("");setConfirm(null);}}>Xóa lọc</Button>}
        </div>
        {prefix && <p className="text-sm text-muted-foreground">
          {matches.length ? matches.length+" / "+tickets.length+" phiếu khớp mã" : "Không tìm thấy mã trong các phiếu đang mở mà bạn được xem."}
        </p>}
        {outsideFilter && <p className="text-sm text-amber-500">Đã ẩn phiếu đang xem. Xóa lọc để quay lại.</p>}
      </div>}
      {tickets && (
        <div className="grid min-w-0 lg:grid-cols-[16rem_minmax(0,1fr)]">
          {!offline && <div className="max-h-52 overflow-auto border-b p-2 lg:max-h-[65vh] lg:border-b-0 lg:border-r">
            {!tickets.length && !prefix && (
              <p className="p-3 text-sm text-muted-foreground">
                Không có phiếu đang mở.
              </p>
            )}
            {matches.map((t) => (
              <button
                key={t.id}
                disabled={busy}
                aria-pressed={selected === t.id}
                onClick={() => {
                  if (selected !== t.id) {
                    seq.current++;
                    warn("");
                    setStaleReply(false);
                    setSelected(t.id);
                    setMessages(null);
                    setConfirm(null);
                  }
                }}
                className="block w-full rounded-lg border border-transparent p-3 text-left text-sm hover:bg-muted aria-pressed:border-primary/40 aria-pressed:bg-primary/10"
              >
                <span className="flex justify-between gap-2">
                  <b className="break-all">#{repeated.has(t.id.slice(0,8)) ? t.id : t.id.slice(0,8)}</b>
                  <span className="text-xs uppercase text-muted-foreground">
                    {t.locale}
                  </span>
                </span>
                <span className="mt-1 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground">
                  <span>
                    {t.mine
                      ? "Của tôi"
                      : t.state === "waiting"
                      ? "Chờ nhận"
                      : "Đã phân công"}
                  </span>
                  {t.mine && t.category === "complaint" && <b className="text-amber-500">Khiếu nại</b>}
                  {date.format(new Date(t.openedAt))}
                </span>
              </button>
            ))}
          </div>}
          {!ticket
            ? !offline && (
              <div className="grid min-h-44 place-content-center justify-items-center gap-3 p-5 text-center text-sm text-muted-foreground">
                <MessageSquare size={26} />Chọn một phiếu để xem chi tiết.
              </div>
            )
            : (
              <div hidden={offline || outsideFilter} className="min-w-0 space-y-4 p-4">
                {!offline && <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b>Phiếu #{ticket.id.slice(0, 8)}</b>
                  {ticket.state === "waiting"
                    ? (
                      <Button
                        disabled={busy || !ticket.actionRevision}
                        onClick={() => void act("take")}
                      >
                        Nhận phiếu
                      </Button>
                    )
                    : (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          disabled={busy || !ticket.actionRevision}
                          onClick={() => review("return")}
                        >
                          Trả về hàng chờ
                        </Button>
                        {ticket.mine && (
                          <Button
                            disabled={busy || !ticket.actionRevision}
                            variant="secondary"
                            onClick={() => review("close")}
                          >
                            Đóng phiếu
                          </Button>
                        )}
                      </div>
                    )}
                </div>
                <p className="break-all text-xs text-muted-foreground">Mã phiếu <code className="block select-all">{ticket.id}</code></p>
                {!ticket.actionRevision && <p role="status">Hãy làm mới để kiểm tra phiên bản phiếu trước khi thao tác.</p>}
                {confirm && (
                  <div className="space-y-2 rounded-md bg-muted p-3 text-sm">
                    <p>
                      {confirm === "close"
                        ? "Đóng phiếu và cho phép bot trả lời lại?"
                        : "Trả phiếu về hàng chờ?"}{" "}
                      Tin chưa gửi và bản nháp sẽ bị hủy.
                    </p>
                    <div className="flex gap-2">
                      <Button disabled={busy} onClick={() => void act(confirm)}>
                        Xác nhận
                      </Button>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => setConfirm(null)}
                      >
                        Hủy
                      </Button>
                    </div>
                  </div>
                )}
                {staleReply && <p role="status">Lượt nhận phiếu đã thay đổi. Kiểm tra lịch sử trước khi gửi lại.</p>}
                </>}
                {!ticket.mine
                  ? (
                    <p className="text-sm text-muted-foreground">
                      {ticket.state === "waiting"
                        ? "Khách đã yêu cầu gặp lễ tân. Nhận phiếu để trả lời khách."
                        : "Nhân viên khác đang xử lý phiếu này."}
                    </p>
                  )
                  : messages
                  ? (
                    <Thread
                      key={ticket.id + ":" + assignment}
                      assignment={assignment}
                      masked={masked || offline || outsideFilter}
                      onStale={setStaleReply}
                      club={club}
                      ticket={ticket.id}
                      locale={ticket.locale}
                      messages={messages}
                      category={ticket.category}
                      classify={ticket.categoryRevision ? classify : undefined}
                      categoryWarning={categoryWarning}
                      disabled={updating || !!confirm}
                      classifying={classifying}
                      refresh={refresh}
                    />
                  )
                  : <p>Đang tải tin nhắn…</p>}
              </div>
            )}
        </div>
      )}
    </Card>
  );
}

const greetings = new Map([
  ["vi", "Xin chào, mình là nhân viên lễ tân. Bạn cần mình hỗ trợ việc gì?"],
  ["en", "Hello, this is the front desk. How can I help you?"],
  ["zh-CN", "您好，我是前台工作人员。请问有什么可以帮您？"],
  ["ja", "こんにちは。フロントのスタッフです。ご用件をお聞かせください。"],
  ["ko", "안녕하세요. 프런트 직원입니다. 무엇을 도와드릴까요?"],
  ["th", "สวัสดีค่ะ ทีมงานต้อนรับยินดีให้บริการ ต้องการให้ช่วยเรื่องอะไรคะ"],
]);

function Thread(
  { club, ticket, locale, messages, disabled, refresh, category, classify, categoryWarning, classifying, assignment, masked, onStale }: {
    onStale: (stale: boolean) => void;
    assignment?: string;
    masked: boolean;
    category: Ticket["category"];
    classify?: (category:"complaint"|"support") => Promise<void>;
    categoryWarning: string;
    classifying: boolean;
    locale: string;
    club: string;
    ticket: string;
    messages: Message[];
    disabled: boolean;
    refresh: () => Promise<void>;
  },
) {
  const greeting = greetings.get(locale);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef<{ id: string; text: string } | null>(null);
  const lock = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages.length, masked]);
  if (masked) return <p>Đang kiểm tra quyền xem hội thoại…</p>;
  async function send() {
    const text = draft.trim();
    if (!assignment || disabled || classifying || !text || lock.current) return;
    lock.current = true;
    onStale(false);
    setSending(true);
    setNotice("");
    setError("");
    try {
      if (pending.current?.text !== text) {
        pending.current = { id: crypto.randomUUID(), text };
      }
      const result = await call("staff_send", {
        p_club: club,
        p_case: ticket,
        p_assignment: assignment,
        p_request: pending.current.id,
        p_text: text,
      });
      if (result === "stale") {
        if (active.current) onStale(true);
        setDraft("");
        pending.current = null;
        if (active.current) await refresh();
        return;
      }
      const state = messageSchema.shape.state.exclude(["received"]).parse(
        result,
      );
      pending.current = null;
      setNotice(state === "queued" ? "Đã xếp vào hàng gửi" : labels[state]);
      setDraft("");
      if (active.current) {
        await refresh();
        setNotice("");
      }
    } catch {
      setError(
        "Chưa xác định kết quả. Kiểm tra lịch sử hoặc thử lại với nội dung cũ.",
      );
      if (active.current) await refresh();
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  return (
    <>
      <p className="text-xs text-muted-foreground">
        Bạn đang phụ trách · Bot tạm dừng
      </p>
      {classify && <fieldset className="space-y-1" disabled={disabled || sending || classifying}>
        <legend className="text-sm font-medium">
          {classifying ? "Đang đối chiếu phân loại…" : category ? "Phân loại phiếu" : "Chưa phân loại"}
        </legend>
        <div className="flex flex-wrap gap-2">
          {(["support","complaint"] as const).map(kind =>
            <Button key={kind} type="button" aria-pressed={category===kind}
              variant={category===kind ? "default" : "outline"}
              onClick={()=>void classify(kind)}>
              {kind==="complaint" ? "Khiếu nại" : "Hỗ trợ thông thường"}
            </Button>)}
        </div>
        {categoryWarning && <p role="status" className="text-sm">{categoryWarning}</p>}
      </fieldset>}
      {!disabled && <CustomerSummary key={club+ticket} club={club} ticket={ticket} category={category}/>}
      <div
        role="log"
        ref={log}
        className="max-h-[42vh] min-h-32 space-y-3 overflow-y-auto rounded-lg bg-background/60 p-3"
      >
        {!messages.length && (
          <p className="text-sm text-muted-foreground">
            Chưa có tin nhắn mới từ khi nhận phiếu.
          </p>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={"w-fit max-w-[90%] rounded-xl px-3 py-2 text-sm " +
              (m.direction === "staff"
                ? "ml-auto bg-primary/10"
                : "bg-secondary")}
          >
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {m.text}
            </p>
            <div className="mt-1 text-xs text-muted-foreground">
              {m.direction === "staff" ? "Nhân viên" : "Khách"} ·{" "}
              {date.format(new Date(m.at))} · {labels[m.state]}
            </div>
          </div>
        ))}
      </div>
      {greeting && !messages.length && !draft && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 self-start"
          disabled={sending || disabled}
          onClick={() => {
            setDraft(greeting);
            setNotice("");
          }}
        >
          Soạn lời chào · {locale}
        </Button>
      )}
      <Textarea
        aria-label="Tin nhắn trả lời"
        value={draft}
        maxLength={4096}
        disabled={sending || disabled}
        placeholder="Nhập tin nhắn cho khách…"
        onChange={(e) => {
          setDraft(e.target.value);
          setNotice("");
        }}
      />
      {!assignment && <p role="status">Chưa xác minh được lượt nhận phiếu. Hãy làm mới trước khi gửi.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}
      </p>}
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-xs text-muted-foreground">
          {notice}
        </span>
        <Button
          disabled={!assignment || disabled || sending || classifying || !draft.trim()}
          onClick={() => void send()}
        >
          <Send size={16} />
          {sending ? "Đang lưu…" : "Gửi"}
        </Button>
      </div>
    </>
  );
}
