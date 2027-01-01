import {TicketConsent, TranscriptRemoval} from "./CustomerSupport";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
type Props = { clubId: string };
export default function TelegramLink({ clubId }: Props) {
  const { user, loading } = useAuth();
  if (!user || loading) return null;
  let bot;
  try {
    bot = JSON.parse(import.meta.env.VITE_ASSISTANT_BOTS || "{}")[clubId];
  } catch {
    return null;
  }
  if (typeof bot !== "string" || !/^[a-z0-9_]{2,29}bot$/i.test(bot)) {
    return null;
  }
  return (
    <Panel key={[clubId, user.id, bot].join(":")} clubId={clubId} bot={bot} />
  );
}

function Panel({ clubId, bot }: Props & { bot: string }) {
  const [binding, setBinding] = useState("");
  const [token, setToken] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [enter, setEnter] = useState(false);
  const seq = useRef(0);
  async function run(op: "my_link" | "link_start" | "link_confirm" | "unlink") {
    const id = ++seq.current;
    setBusy(true);
    setFailed(false);
    setConfirm(false);
    setCode("");
    setToken("");
    setEnter(false);
    try {
      const args = {
        p_club: clubId,
        ...(op === "unlink"
          ? { p_binding: binding }
          : op === "link_confirm"
          ? { p_code: code.trim() }
          : {}),
      };
      const { data, error } = await supabase.rpc(
        ("assistant_" + op) as never,
        args as never,
      );
      if (id !== seq.current) return;
      if (error) throw error;
      if (
        op === "unlink" && data === true || op === "my_link" && data === null
      ) setBinding("");
      else if (typeof data === "string" && uuid.test(data)) {
        if (op === "link_start") {
          setToken(data);
          setEnter(true);
        } else setBinding(data);
      } else throw Error();
    } catch {
      if (id === seq.current) setFailed(true);
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }
  useEffect(() => {
    void run("my_link");
    return () => {
      seq.current++;
    };
  }, [clubId]);
  useEffect(() => {
    if (token) {
      const timer = setTimeout(() => setToken(""), 300000);
      return () => clearTimeout(timer);
    }
  }, [token]);
  return (
    <Card className="space-y-3 p-4 text-sm" aria-live="polite">
      <h2 className="font-semibold">Telegram · @{bot}</h2>
      {busy ? <p>Đang kiểm tra…</p> : failed
        ? (
          <>
            <p>
              Chưa xác minh được liên kết. Kiểm tra lại trạng thái trước khi tạo
              mã mới.
            </p>
            <Button onClick={() => run("my_link")}>Kiểm tra lại</Button>
          </>
        )
        : binding
        ? (
          <>
            <p>
              {confirm
                ? "Hủy liên kết với bot của CLB này? VinPoker sẽ ngừng cho bot tra cứu thông tin cá nhân và gỡ thông tin chuyến bay đã chia sẻ qua liên kết này. Đơn xe vẫn giữ nguyên."
                : "Đã liên kết Telegram"}
            </p>
            {!confirm && <><TicketConsent club={clubId} binding={binding}/><TranscriptRemoval key={"erase:"+binding} club={clubId} binding={binding}/><MarketingChoice key={binding} club={clubId} binding={binding}/></>}
            {confirm
              ? (
                <div className="flex gap-2">
                  <Button
                    variant="destructive"
                    onClick={() => run("unlink")}
                  >
                    Xác nhận hủy
                  </Button>
                  <Button variant="outline" onClick={() => setConfirm(false)}>
                    Quay lại
                  </Button>
                </div>
              )
              : (
                <Button
                  variant="outline"
                  onClick={() => setConfirm(true)}
                >
                  Hủy liên kết
                </Button>
              )}
          </>
        )
        : (
          <>
            <p>
              Cho phép bot của CLB xác định tài khoản VinPoker của bạn trong tin
              nhắn riêng. Bạn có thể hủy liên kết tại đây.
            </p>
            {token
              ? (
                <>
                  <p>
                    Gửi riêng lệnh sau cho{" "}
                    <a
                      className="underline"
                      href={"https://t.me/" + bot}
                      target="_blank"
                      rel="noreferrer"
                    >
                      @{bot}
                    </a>. Hoàn tất trong 5 phút. Không chia sẻ lệnh hoặc mã với
                    người khác.
                  </p>
                  <code className="block break-all rounded bg-muted p-3 select-all">
                    {"/start vp_" + token}
                  </code>
                </>
              )
              : (
                <Button onClick={() => run("link_start")}>
                  Liên kết Telegram
                </Button>
              )}
            {enter
              ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy && uuid.test(code.trim())) {
                      void run(
                        "link_confirm",
                      );
                    }
                  }}
                >
                  <label className="block">
                    Mã từ Telegram<Input
                      autoComplete="off"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                  <Button disabled={!uuid.test(code.trim())}>Xác nhận</Button>
                </form>
              )
              : (
                <Button variant="ghost" onClick={() => setEnter(true)}>
                  Đã có mã
                </Button>
              )}
          </>
        )}
    </Card>
  );
}

function MarketingChoice({club,binding}:{club:string;binding:string}) {
  const [choice,setChoice] = useState<{revision:number;enabled:boolean}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  async function update() {
    setBusy(true);
    setError(false);
    try {
      const {data,error} = await supabase.rpc("assistant_marketing_choice" as never,{
        p_club:club,p_binding:binding,p_expected:choice?.revision ?? null,
        p_enabled:choice ? !choice.enabled : null,
      } as never);
      const result = data as unknown as {revision:number;enabled:boolean};
      if(error || !result || !Number.isSafeInteger(result.revision) || result.revision<0 ||
        typeof result.enabled!=="boolean" || (choice && result.enabled===choice.enabled)) throw Error();
      setChoice(result);
    } catch {
      setChoice(undefined);
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-2 border-t pt-3 text-sm">
    <p>Nhận tin giới thiệu giải và ưu đãi của CLB này qua tin nhắn riêng Telegram.
      Bạn có thể ngừng nhận tại đây bất cứ lúc nào. Lựa chọn này độc lập với hỗ trợ khách hàng.</p>
    {choice && <p role="status">{choice.enabled ? "Đang nhận tin tiếp thị" : "Đã tắt tin tiếp thị"}</p>}
    {error && <p role="alert">Chưa xác minh được lựa chọn. Hãy kiểm tra lại.</p>}
    <Button type="button" variant="outline" disabled={busy} onClick={update}>
      {!choice ? "Kiểm tra tin tiếp thị" : choice.enabled ? "Ngừng nhận tin tiếp thị" : "Đồng ý nhận tin tiếp thị"}
    </Button>
  </section>;
}
