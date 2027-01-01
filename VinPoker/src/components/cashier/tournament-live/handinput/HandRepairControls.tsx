import {RepairDraft} from "./RepairDraft";
import type {StreetEdit} from "@/lib/trackerVoice/streetEdit";
import { useEffect, useState } from "react";
import { Undo2, Wrench } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import type { StandaloneHandInput } from "./useStandaloneHandInput";

export function HandRepairControls({hook,disabled}:{hook:StandaloneHandInput;disabled:boolean}){
  const [open,setOpen]=useState(false);
  const [voice,setVoice]=useState<{cmd:StreetEdit;key:string}|null>(null);
  const key=JSON.stringify([hook.tournamentId,hook.tournamentTableId,hook.handId,hook.players.map(p=>[p.player_id,p.seat_number,p.starting_stack]),hook.actions,hook.communityCards,hook.buttonSeat]);
  useEffect(()=>{
    const ref=hook.voiceRepair;
    if(!ref)return;
    ref.current=cmd=>{
      if(open||disabled||hook.isReadOnly||hook.actionSyncBlocked||hook.submitting||!hook.handId)return false;
      setVoice({cmd,key});
      setOpen(true);
      return true;
    };
    return ()=>{ref.current=null};
  },[hook,key,disabled,open]);
  const undo=()=>{setVoice(null);setOpen(false);hook.enqueueUndo()};
  return <div className="dealer-repair">
    <Button variant="outline" disabled={hook.isReadOnly||(!hook.undoQueued&&disabled)||!hook.canUndo} onClick={undo}>
      <Undo2 size={18}/>Hoàn tác {hook.undoQueued ? "×"+hook.undoQueued : hook.undoBoard ??
        (hook.canUndo && <small>G{hook.actions.at(-1)?.seat_number} · {hook.actions.at(-1)?.action_type}</small>)}
    </Button>
    <Sheet open={open} onOpenChange={value=>{setOpen(value);if(!value)setVoice(null)}}>
      <SheetTrigger asChild><Button variant="secondary"><Wrench size={18}/>Sửa lỗi</Button></SheetTrigger>
      <SheetContent className="variance-ops variance-repair overflow-y-auto space-y-5">
        <SheetHeader className="pr-14"><SheetTitle>Sửa lỗi · {hook.tableName} · Hand #{hook.handNumber}</SheetTitle>
          <SheetDescription>Kiểm tra thao tác trước khi sửa. {hook.syncLabel}</SheetDescription>
        </SheetHeader>
        <section>
          <Button className="mt-2 w-full" disabled={disabled||!hook.canUndo} onClick={undo}>Hoàn tác hành động cuối</Button>
          {!hook.canUndo&&<p className="text-sm">Không còn bước hợp lệ để lùi. Chọn dòng cần sửa bên dưới.</p>}
        </section>
        <RepairDraft key={key} hook={hook} voice={voice?.key===key?voice.cmd:undefined}/>
        <section>
          <Button className="mt-3 w-full" variant="destructive" disabled={disabled||!hook.handId||hook.streetRollbackUi?.busy} onClick={()=>{setOpen(false);void hook.handleVoid()}}>Hoàn ván #{hook.handNumber}…</Button>
        </section>
      </SheetContent>
    </Sheet>
  </div>
}
