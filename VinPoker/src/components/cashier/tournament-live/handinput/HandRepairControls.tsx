import {RepairDraft} from "./RepairDraft";
import { useState } from "react";
import { Undo2, Wrench } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import type { StandaloneHandInput } from "./useStandaloneHandInput";

export function HandRepairControls({hook,disabled}:{hook:StandaloneHandInput;disabled:boolean}){
  const [open,setOpen]=useState(false);
  const rollback=hook.streetRollbackUi;
  const undo=()=>{setOpen(false);hook.enqueueUndo()};
  return <div className="dealer-repair">
    <Button variant="outline" disabled={hook.isReadOnly||(!hook.undoQueued&&disabled)||!hook.canUndo} onClick={undo}>
      <Undo2 size={18}/>Hoàn tác {hook.undoQueued ? "×"+hook.undoQueued : hook.undoBoard ??
        (hook.canUndo && <small>G{hook.actions.at(-1)?.seat_number} · {hook.actions.at(-1)?.action_type}</small>)}
    </Button>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="secondary"><Wrench size={18}/>Sửa lỗi</Button></SheetTrigger>
      <SheetContent className="variance-ops variance-repair overflow-y-auto space-y-5">
        <SheetHeader><SheetTitle>Sửa lỗi · {hook.tableName} · Hand #{hook.handNumber}</SheetTitle>
          <SheetDescription>Kiểm tra thao tác trước khi sửa. {hook.syncLabel}</SheetDescription>
        </SheetHeader>
        <section><h3 className="font-bold mb-2">Hành động gần nhất</h3>
          {hook.actions.slice(-4).reverse().map((a,i)=><p className="py-2 border-b text-sm" key={i}>Ghế {a.seat_number} · {a.display_name} · {a.action_type} {a.amount>0?a.amount.toLocaleString('vi'):''}</p>)}
          <Button className="mt-2 w-full" disabled={disabled||!hook.canUndo} onClick={undo}>Hoàn tác hành động cuối</Button>
          {!hook.canUndo&&<p className="text-sm">Không còn bước có thể hoàn tác trên máy. Nếu đã tải lại, hãy báo Floor để đối chiếu.</p>}
        </section>
        <RepairDraft key={JSON.stringify([hook.tournamentId,hook.tournamentTableId,hook.handId,hook.players.map(p=>[p.player_id,p.seat_number,p.starting_stack]),hook.actions,hook.communityCards,hook.buttonSeat])} hook={hook}/>
        <section><h3 className="font-bold">Sửa board</h3>
          {rollback?<><Button className="mt-2 w-full" variant="outline" disabled={disabled||rollback.busy||!!rollback.disabledReason} onClick={()=>{setOpen(false);hook.handleStreetRollback()}}>Hoàn tác vòng {rollback.label} {rollback.progress}</Button>
          <p>{rollback.disabledReason??'Các hành động của vòng này sẽ được gỡ trước khi nhập lại bài.'}</p></>:<p>Chưa có vòng đủ điều kiện hoàn tác.</p>}
        </section>
        <section><h3 className="font-bold">Stack và BU</h3><p>Đã khóa trong ván. Đối chiếu trước khi hoàn ván để chỉnh stack và đặt lại BU.</p></section>
        <section><h3 className="font-bold">Stack đầu ván</h3>
          {hook.players.map(p=><div key={p.seat_number} className="flex justify-between text-sm py-1"><span>Ghế {p.seat_number} · {hook.playerName(p.player_id)}</span><b>{p.starting_stack?.toLocaleString('vi')}</b></div>)}
          <Button className="mt-3 w-full" variant="destructive" disabled={disabled||!hook.handId||rollback?.busy} onClick={()=>{setOpen(false);void hook.handleVoid()}}>Hoàn ván #{hook.handNumber}…</Button>
        </section>
      </SheetContent>
    </Sheet>
  </div>
}
