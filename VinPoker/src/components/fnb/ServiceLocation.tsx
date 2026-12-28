import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type Props = { club: string; order: string; status: string };
export function ServiceLocation(props: Props) {
  return (
    <CheckLocation
      key={[props.club, props.order, props.status].join(":")}
      {...props}
    />
  );
}

function CheckLocation({ club, order, status }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 15000);
    return () => window.clearTimeout(timer);
  }, [message]);
  async function check() {
    setMessage("");
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc(
        "assistant_fnb_service_location" as never,
        { p_club: club, p_order: order } as never,
      );
      const result = data as unknown as Record<string, unknown>;
      if (
        error || result?.order !== order || result.status !== status ||
        result.destination !== "current" ||
        ![result.tableNumber, result.seatNumber].every((n) =>
          typeof n === "number" && Number.isSafeInteger(n) && n > 0
        )
      ) {
        throw Error();
      }
      setMessage(
        "Vừa kiểm tra · Bàn " + result.tableNumber + " · Ghế " +
          result.seatNumber,
      );
    } catch {
      setMessage(
        "Chưa xác minh được ghế. Không giao theo ghế cũ. Hỏi trực tiếp khách và kiểm tra mã đơn.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-sm font-normal">
      <p className="break-all">Đơn bot · {order}</p>
      <p role="status" className="text-warning">
        {busy
          ? "Đang kiểm tra…"
          : message || "Kiểm tra ghế trước khi thu tiền hoặc giao món."}
      </p>
      <button
        type="button"
        className="rounded-lg border border-border px-3 py-2"
        disabled={busy}
        onClick={check}
      >
        Kiểm tra vị trí
      </button>
    </div>
  );
}
