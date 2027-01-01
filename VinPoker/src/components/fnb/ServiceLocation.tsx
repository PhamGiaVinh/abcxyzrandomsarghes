import { useCallback, useEffect, useRef, useState } from "react";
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
  const active = useRef<number | null>(null);
  const invalidate = useCallback(() => {
    if (active.current !== null) window.clearTimeout(active.current);
    active.current = null;
  }, []);
  const clearLocation = useCallback(() => {
    invalidate();
    setBusy(false);
    setMessage("");
  }, [invalidate]);
  useEffect(() => {
    document.addEventListener("visibilitychange", clearLocation);
    window.addEventListener("pagehide", clearLocation);
    return () => {
      invalidate();
      document.removeEventListener("visibilitychange", clearLocation);
      window.removeEventListener("pagehide", clearLocation);
    };
  }, [clearLocation, invalidate]);
  async function check() {
    invalidate();
    // Count network time against the same 15-second window as the displayed seat.
    const expires = Date.now() + 15000;
    const timer = window.setTimeout(clearLocation, 15000);
    active.current = timer;
    setMessage("");
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc(
        "assistant_fnb_service_location" as never,
        { p_club: club, p_order: order } as never,
      );
      if (active.current !== timer) return;
      if (document.hidden || Date.now() >= expires) return clearLocation();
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
      if (active.current !== timer) return;
      setMessage(
        "Chưa xác minh được ghế. Không giao theo ghế cũ. Hỏi trực tiếp khách và kiểm tra mã đơn.",
      );
    } finally {
      if (active.current === timer) setBusy(false);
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
