import { History, Wrench } from "lucide-react";
import { useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { TableHistoryPanel } from "../viewer-hub/TableHistoryPanel";

const keepAccessNotice = () => undefined;

export function TableArchive({tournamentId, tableId, sessionId}: {
  tournamentId: string; tableId: string; sessionId: string | null;
}) {
  const [open,setOpen] = useState(false);
  const history = "/tracker/history?" + new URLSearchParams({t:tournamentId,table:tableId});
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild>
      <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-amber-600/60 px-3 text-amber-200" aria-label="Lịch sử ván của bàn">
        <History size={18}/><span className="hidden md:inline">Lịch sử ván</span>
      </button>
    </SheetTrigger>
    <SheetContent className="variance-ops variance-repair space-y-4 overflow-y-auto sm:max-w-xl">
      <SheetHeader><SheetTitle>Lịch sử ván của bàn</SheetTitle></SheetHeader>
      <a href={history} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-amber-200">Mở toàn bộ lịch sử và sửa ván ↗</a>
      {open && <TableHistoryPanel tournamentId={tournamentId} tableId={tableId} currentSessionId={sessionId}
        onAccessRevoked={keepAccessNotice}
        onSelectHand={({handId}) => {
          if (handId) window.open("/live/"+tournamentId+"?"+new URLSearchParams({tab:"hands",tableId,handId}), "_blank","noopener,noreferrer");
        }}
        editLink={id => <a href={history+"&hand="+encodeURIComponent(id)} target="_blank" rel="noopener noreferrer"
          aria-label={"Sửa hành động ván "+id}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-gradient-to-br from-amber-200 to-amber-500 px-4 font-bold text-red-950">
          <Wrench size={16}/> Sửa
        </a>}
      />}
    </SheetContent>
  </Sheet>;
}
