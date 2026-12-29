import {draftAction,type StreetEdit} from "@/lib/trackerVoice/streetEdit";
import {planActionRepair} from "../../../../../supabase/functions/_shared/trackerEngine/planActionRepair";
import { supabase } from "@/integrations/supabase/client";
import { useRef, useState } from "react";
import {
  previewRepair,
  type RepairEdit,
  type RepairInput,
} from "../../../../../supabase/functions/_shared/trackerEngine/repairPreview";
import type { StandaloneHandInput } from "./useStandaloneHandInput";
import { displayCard, RANKS, SUITS } from "@/components/shared/CardSlotPicker";

const moves = ["fold", "check", "call", "bet", "raise", "all_in"];
const inputClass = "min-h-12 min-w-0 rounded-lg border bg-background px-2";
export function RepairDraft({ hook,voice }: { hook: StandaloneHandInput;voice?:StreetEdit }) {
  const [receipt, record] = useState<{ edit: RepairEdit; message: string;revision?:number } | null>(null);
  const request = useRef(0);
  const actionRows = useRef(new Map<number, HTMLButtonElement>());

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
  const matches=voice?hook.actions.filter(a=>a.street===voice.street && a.seat_number===voice.seat && !a.action_type.startsWith("post_")):[];
  const [target,pick]=useState(matches.length===1?matches[0].action_order:null);
  const draft=voice && target!=null?draftAction(input,voice,target):null;
  const [edit,set]=useState<RepairEdit>(draft??{});
  const [active,select]=useState<number|null>(target);
  function inspectAction(order: number) {
    select(order);
    const row = actionRows.current.get(order);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: "center" });
  }
  // Same action at another seat is a review hint, never an automatic correction.
  const following = voice && target != null && edit.types?.[target] === voice.type
    ? hook.actions.find(a => a.action_order > target && a.street === voice.street
        && a.seat_number !== voice.seat && a.action_type === voice.type)
    : undefined;
  const result = previewRepair(input, edit);
  const conflict = result.conflict;
  const board = edit.board ?? input.board;
  const plan=planActionRepair(input,edit);
  const table=hook.availableTables.find(t=>t.id===hook.tableId);
  async function save(){
    if(!plan||!receipt?.revision||receipt.edit!==edit||!table?.controlEpoch||!table.tableSessionId)return;
    await hook.submitEdit(edit,{request:crypto.randomUUID(),epoch:table.controlEpoch,session:table.tableSessionId,revision:receipt.revision,plan});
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
      {voice && <div className="rounded-lg border border-amber-500 p-3">
        <b>{voice.street.toUpperCase()} · Ghế {voice.seat}</b>
        {!matches.length?" · Không có hành động ở vòng này":target==null?" · Chọn hành động cần sửa":null}
        {matches.map(a=><button key={a.action_order} type="button" className="block min-h-12 w-full text-left aria-pressed:text-amber-300"
          aria-pressed={target===a.action_order} onClick={()=>{
            pick(a.action_order);select(a.action_order);set(draftAction(input,voice,a.action_order)??{});
          }}>#{a.action_order} · {a.action_type} {a.amount} → {voice.type} {target===a.action_order?edit.amounts?.[target]:voice.total}</button>)}
        {target!=null && !draft && <p role="alert">Lệnh không hợp lệ tại bước này. Kiểm tra lại hành động và số chip.</p>}
        {following && edit.types?.[following.action_order] == null && edit.amounts?.[following.action_order] == null && (
          <button type="button" className="min-h-12 w-full rounded-lg border border-amber-500 px-3 text-left text-amber-200"
            onClick={() => inspectAction(following.action_order)}>
            Kiểm tra bước #{following.action_order} · G{following.seat_number} · {following.action_type} {following.amount}
          </button>
        )}
        <p>Mic tạm dừng. Kiểm tra bản sửa trước khi lưu.</p>
      </div>}
      <p className="text-sm text-amber-200">
        Đối chiếu trên máy chủ trước khi xác nhận. Chỉ xác nhận khi thông tin khớp thực tế.
      </p>
      <div className="sticky top-0 z-10 rounded-lg border bg-card p-3 pr-14 text-sm" role="status">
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
            onClick={() => inspectAction(conflict.order!)}
          >
            Kiểm tra bước #{conflict.order}
          </button>
        )}
      </div>
      {voice && !following && hook.actions.some(a=>a.action_order>(target??Infinity)) &&
        <p className="text-sm text-amber-200">Kiểm tra cả các lượt sau. Nếu mic đã ghi nhầm sang ghế khác, sửa thêm dòng đó trước khi lưu.</p>}
      {hook.actions.map((a) => {
        const n = a.action_order;
        return (
          <div key={n} className="rounded-lg border p-2">
            <button
              type="button"
              ref={row => {
                if (row) actionRows.current.set(n, row);
                else actionRows.current.delete(n);
              }}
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
      <h4>Xem trước BU</h4><p>Blind đã ghi được giữ nguyên. Để đổi BU, hoàn ván rồi thiết lập lại vị trí.</p>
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
      <div className="sticky bottom-0 z-10 grid gap-2 rounded-xl bg-[#300609] p-2 shadow-lg">
      <button
        type="button"
        className={inputClass}
        disabled={(!!conflict&&!plan) || !hook.handId || !hook.tournamentTableId}
        onClick={compare}
      >
        {plan ? "Áp dụng · Kiểm tra trước khi lưu" : "Đối chiếu với máy chủ"}
      </button>
      {receipt?.edit === edit && <p role="status">{receipt.message}</p>}
      {receipt?.edit===edit && receipt.revision && plan && (!plan.setup || plan.setup.button===input.button) &&
        <button type="button" className={inputClass} disabled={hook.submitting||hook.isReadOnly||hook.actionSyncBlocked} onClick={save}>
          Xác nhận áp dụng {"changes" in plan && plan.changes ? plan.changes.length+" hành động" : plan.order?"#"+plan.order:"stack và BU"}{plan.dropped?" · Nhập lại "+plan.dropped+" bước":""}
        </button>}
      </div>
      <button className={inputClass} type="button" onClick={() => set({})}>Bỏ thay đổi trong bản nháp</button>
    </section>
  );
}
