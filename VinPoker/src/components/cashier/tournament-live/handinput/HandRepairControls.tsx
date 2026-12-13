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
        <section>
          <Button className="mt-2 w-full" disabled={disabled||!hook.canUndo} onClick={undo}>Hoàn tác hành động cuối</Button>
          {!hook.canUndo&&<p className="text-sm">Không còn bước hợp lệ để lùi. Chọn dòng cần sửa bên dưới.</p>}
        </section>
        <RepairDraft key={JSON.stringify([hook.tournamentId,hook.tournamentTableId,hook.handId,hook.players.map(p=>[p.player_id,p.seat_number,p.starting_stack]),hook.actions,hook.communityCards,hook.buttonSeat])} hook={hook}/>
        <section><h3 className="font-bold">Sửa board</h3>
          {rollback?<><Button className="mt-2 w-full" variant="outline" disabled={disabled||rollback.busy||!!rollback.disabledReason} onClick={()=>{setOpen(false);hook.handleStreetRollback()}}>Hoàn tác vòng {rollback.label} {rollback.progress}</Button>
          <p>{rollback.disabledReason??'Các hành động của vòng này sẽ được gỡ trước khi nhập lại bài.'}</p></>:<p>Chưa có vòng đủ điều kiện hoàn tác.</p>}
        </section>
        <section>
          <Button className="mt-3 w-full" variant="destructive" disabled={disabled||!hook.handId||rollback?.busy} onClick={()=>{setOpen(false);void hook.handleVoid()}}>Hoàn ván #{hook.handNumber}…</Button>
        </section>
      </SheetContent>
    </Sheet>
  </div>
}
