import {planActionRepair} from "../../../../../supabase/functions/_shared/trackerEngine/planActionRepair";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef, useState } from "react";
import {
  previewRepair,
  type RepairEdit,
  type RepairInput,
} from "../../../../../supabase/functions/_shared/trackerEngine/repairPreview";
import type { StandaloneHandInput } from "./useStandaloneHandInput";
import { displayCard, RANKS, SUITS } from "@/components/shared/CardSlotPicker";

const moves = ["fold", "check", "call", "bet", "raise", "all_in"];
const inputClass = "min-h-12 min-w-0 rounded-lg border bg-background px-2";
export function RepairDraft({ hook }: { hook: StandaloneHandInput }) {
  const [receipt, record] = useState<{ edit: RepairEdit; message: string;revision?:number } | null>(null);
  const request = useRef(0);
  const firstConflict = useRef<HTMLButtonElement>(null);
  const [edit, set] = useState<RepairEdit>({});
  const [active, select] = useState<number | null>(null);
  const input: RepairInput = {
    button: hook.buttonSeat,
    sb: hook.deadSb ? null : hook.blindSbSeat,
    bb: hook.blindBbSeat,
    smallBlind:hook.sbAmount,bigBlind:hook.bbAmount,
    bigBlindAnte: hook.blindLevelSnapshot?.big_blind_ante_only,
    seeds: hook.players.map(({ player_id, seat_number, starting_stack }) => ({
      player_id,
      seat_number,
      starting_stack,
    })),
    actions: hook.actions.map((a) => ({
      ...a,
      action_amount: a.amount,
      action_type: a.action_type as RepairInput["actions"][number]["action_type"],
    })),
    board: hook.communityCards.filter(Boolean),
    shown: Object.values(hook.playerHoleCards).flat().filter(Boolean),
  };
  const result = previewRepair(input, edit);
  const conflict = result.conflict;
  const board = edit.board ?? input.board;
  const plan=planActionRepair(input,edit);
  const table=hook.availableTables.find(t=>t.id===hook.tableId);
  const sending=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[]);
  async function save(){
    if(!plan||!receipt?.revision||receipt.edit!==edit||sending.current||!table?.controlEpoch||!table.tableSessionId)return;
    sending.current=true;
    const key=JSON.stringify(["edit",hook.recountScope,hook.handId,receipt.revision]);
    try{
      const prior=sessionStorage.getItem(key);
      const confirm=prior?JSON.parse(prior):{request:crypto.randomUUID(),epoch:table.controlEpoch,session:table.tableSessionId,revision:receipt.revision,plan};
      if(JSON.stringify(confirm.plan)!==JSON.stringify(plan))throw new Error();
      sessionStorage.setItem(key,JSON.stringify(confirm));
      record({edit,message:"Đang xác nhận…"});
      const {data,error}=await supabase.functions.invoke("tracker-repair-preview",{body:{
        hand:hook.handId,table:hook.tournamentTableId,tournament:hook.tournamentId,edit,confirm}});
      if(!mounted.current)return;
      if(error||data?.receipt?.request!==confirm.request)throw new Error();
      sessionStorage.removeItem(key);
      await hook.handleTableChange(hook.tableId);
    }catch{if(mounted.current)record({edit,message:"Chưa xác minh. Tải lại bàn để đối chiếu trước khi nhập tiếp."})}
    finally{sending.current=false}
  }
  async function compare() {
    const id = ++request.current;
    record({ edit, message: "Đang kiểm tra…" });
    let message = "Chưa xác minh được. Kiểm tra kết nối và quyền giữ bàn.";
    try {
      const { data, error } = await supabase.functions.invoke("tracker-repair-preview", {
        body: {
          hand: hook.handId,
          table: hook.tournamentTableId,
          tournament: hook.tournamentId,
          edit,
        },
      });
      if (!error && data?.ok) {
        if(plan && data.count===input.actions.length && JSON.stringify(plan)===JSON.stringify(data.plan) && id===request.current){
          record({edit,revision:data.revision,message:"Đã đối chiếu · Tổng cược "+plan.total.toLocaleString("vi")+
            (plan.cut?" · Nhập lại từ #"+plan.cut+" · Bỏ "+plan.dropped+" bước":" · Giữ các bước sau")+
            (plan.next?" · Tới lượt "+hook.playerName(plan.next):"")});
          return;
        }
        message = data.count !== input.actions.length
          ? "Số hành động đã đổi. Tải lại ván."
          : data.conflict
          ? data.conflict.message
          : "pots" in result && data.accepted === result.accepted && data.total === result.pots?.totalPot &&
              data.next === (result.next ?? null)
          ? "Máy chủ · bản " + data.revision + " · Khớp số bước, pot và lượt tiếp theo. Chưa lưu."
          : "Kết quả khác máy chủ. Tải lại ván.";
      }
    } catch { /* Keep the draft available offline. */ }
    if (id === request.current) record({ edit, message });
  }
  return (
    <section className="space-y-3">
      <h3 className="font-bold">Xem trước bản sửa</h3>
      <p className="text-sm text-amber-200">
        Đối chiếu trên máy chủ trước khi xác nhận. Chỉ xác nhận khi thông tin khớp thực tế.
      </p>
      <div className="sticky top-0 z-10 rounded-lg border bg-card p-3 text-sm" role="status">
        {plan?.setup ? <b>BU {plan.setup.button} · SB {plan.setup.sb ?? "—"} · BB {plan.setup.bb} · Giữ {input.actions.length-plan.dropped} bước</b> : <>
        <b>SB {result.sb ?? "—"} · BB {result.bb} · {result.accepted}/{input.actions.length} bước hợp lệ</b>
        {conflict
          ? (
            <p className="text-red-300">
              {conflict.order != null ? "#" + conflict.order + " · " : ""}
              {conflict.message} {conflict.delta ?? conflict.expected ?? ""}
            </p>
          )
          : "pots" in result && (
            <p>
              Pot {result.pots.totalPot} · Pot phụ {result.pots.sidePots.length} · Tiếp theo{" "}
              {result.next ? hook.playerName(result.next) : "—"}
            </p>
          )}
        </>}
        {!plan?.setup && conflict?.order != null && (
          <button
            type="button"
            className="min-h-12 underline"
            onClick={() => {
              select(conflict.order!);
              firstConflict.current?.focus({ preventScroll: true });
              firstConflict.current?.scrollIntoView({ block: "center" });
            }}
          >
            Kiểm tra bước #{conflict.order}
          </button>
        )}
      </div>
      {hook.actions.map((a) => {
        const n = a.action_order;
        return (
          <div key={n} className="rounded-lg border p-2">
            <button
              type="button"
              ref={n === conflict?.order ? firstConflict : null}
              aria-expanded={active === n}
              className="w-full min-h-12 text-left"
              onClick={() => select(active === n ? null : n)}
            >
              #{n} · {a.street} · G{a.seat_number} · {edit.types?.[n] ?? a.action_type}{" "}
              {edit.amounts?.[n] ?? a.amount}
            </button>
            {active === n && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  className={inputClass}
                  aria-label="Hành động"
                  disabled={a.action_type.startsWith("post_")}
                  value={edit.types?.[n] ?? a.action_type}
                  onChange={(e) =>
                    set({
                      ...edit,
                      types: {
                        ...edit.types,
                        [n]: e.target.value as RepairInput["actions"][number]["action_type"],
                      },
                    })}
                >
                  {(a.action_type.startsWith("post_") ? [a.action_type] : moves).map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  disabled={a.action_type.startsWith("post_")}
                  aria-label="Chip thêm"
                  className={inputClass}
                  value={edit.amounts?.[n] ?? a.amount}
                  onChange={(e) =>
                    set({ ...edit, amounts: { ...edit.amounts, [n]: Number(e.target.value) } })}
                />
                <small className="col-span-2">
                  Nhập số chip thêm vào pot. Ban đầu · {a.action_type} {a.amount}
                </small>
                {conflict?.order === n && conflict.expected != null && (
                  <button
                    type="button"
                    className="col-span-2 rounded-lg border min-h-12"
                    onClick={() => {
                      set({ ...edit, amounts: { ...edit.amounts, [n]: conflict.expected! } });
                    }}
                  >
                    Dùng {conflict.expected.toLocaleString("vi")} chip trong bản nháp
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap gap-1">
        {board.map((card, i) => (
          <select
            className={inputClass}
            aria-label={"Board " + (i + 1)}
            key={i}
            value={card}
            onChange={(e) => set({ ...edit, board: board.map((c, j) => i === j ? e.target.value : c) })}
          >
            {RANKS.flatMap((r) =>
              SUITS.map((s) => <option key={r + s} value={r + s}>{displayCard(r + s)}</option>)
            )}
          </select>
        ))}
      </div>
      <h4>Chọn BU</h4>
      <div className="grid grid-cols-5 gap-1">
        {Array.from({ length: hook.maxSeats }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            className="min-h-12 rounded-lg border aria-pressed:bg-amber-800"
            aria-pressed={(edit.button ?? input.button) === n}
            onClick={() => set({ ...edit, button: n })}
          >
            {n}
          </button>
        ))}
      </div>
      {edit.board && Object.keys(edit).length===1 && !conflict &&
        <button type="button" className={inputClass} disabled={hook.submitting||hook.isReadOnly||hook.actionSyncBlocked}
          onClick={()=>void hook.saveBoardDraft(board)}>Xác nhận sửa board</button>}
      <h4>Stack đầu ván</h4>
      {input.seeds.map((p) => {
        const after = "players" in result ? result.players.find((s) => s.player_id === p.player_id) : null;
        return (
          <label key={p.player_id} className="grid grid-cols-2 items-center gap-1 text-sm">
            G{p.seat_number} · {p.starting_stack}
            <input
              className={inputClass}
              type="number"
              min="1"
              value={edit.stacks?.[p.player_id] ?? p.starting_stack}
              onChange={(e) =>
                set({ ...edit, stacks: { ...edit.stacks, [p.player_id]: Number(e.target.value) } })}
            />
            {after && <small className="col-span-2">Đã cược {after.total_bet} · Còn {after.stack}</small>}
          </label>
        );
      })}
      <button
        type="button"
        className={inputClass}
        disabled={(!!conflict&&!plan) || !hook.handId || !hook.tournamentTableId}
        onClick={compare}
      >
        Đối chiếu với máy chủ
      </button>
      {receipt?.edit === edit && <p role="status">{receipt.message}</p>}
      {receipt?.edit===edit && receipt.revision && plan &&
        <button type="button" className={inputClass} disabled={hook.submitting||hook.isReadOnly||hook.actionSyncBlocked} onClick={save}>
          Xác nhận sửa {plan.order?"#"+plan.order:"stack và BU"}{plan.dropped?" · Nhập lại "+plan.dropped+" bước":""}
        </button>}
      <button className={inputClass} type="button" onClick={() => set({})}>Bỏ thay đổi trong bản nháp</button>
    </section>
  );
}
