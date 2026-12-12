import "./streetHistory.css";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useViewerAmountUnit } from "@/components/tracker/viewerAmountUnit";
import { formatViewerAmount } from "@/lib/tracker-poker/viewerAmounts";
import type { ViewerActionItem, ViewerStreet } from "./viewerTypes";

const STREET_ORDER: ViewerStreet[] = ["preflop", "flop", "turn", "river", "showdown"];
const STREET_LABEL: Record<ViewerStreet, string> = {
  preflop: "Preflop", flop: "Flop", turn: "Turn", river: "River", showdown: "Showdown",
};
const ACTION_LABEL: Record<string, string> = {
  post_sb: "SB", post_bb: "BB", post_ante: "Ante", check: "Check", call: "Call",
  bet: "Bet", raise: "Raise", all_in: "All-in", fold: "Fold",
};

function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase() || "?";
}

export function ViewerActionTimeline({ actions, bigBlind, board=[] }: { board?: string[]; actions: ViewerActionItem[]; bigBlind: number }) {
  const unit = useViewerAmountUnit();
  const [open, setOpen] = useState(false);
  if (actions.length === 0) return null;

  return (
    <section className="rounded-xl border border-border/45 bg-background/25" aria-label="Lịch sử hành động">
      <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-xs font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-expanded={open}>
        <span>Lịch sử hành động <span className="font-medium text-muted-foreground">({actions.length})</span></span>
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && <StreetHistory rows={actions} board={board} amount={value=>formatViewerAmount(value,bigBlind,unit)} />}
    </section>
  );
}

type Row = Pick<ViewerActionItem,'actionId'|'seatNumber'|'playerName'|'actionType'|'amount'|'avatarUrl'> & {
  street:string; potAfter?:number;
};

export function StreetHistory({rows, board, amount, current, seek}:{
  rows:Row[]; board:string[]; amount:(n:number)=>string; current?:string; seek?:(id:string)=>void
}) {
  return <div className="street-history"><div className="street-grid">
    {STREET_ORDER.map((street,i)=>{
      const group=rows.filter(row=>row.street===street);
      if(i===4&&!group.length)return null;
      const cards=[[],board.slice(0,3),board.slice(3,4),board.slice(4,5),[]][i].filter(Boolean);
      return <section key={street}>
        <h4>{STREET_LABEL[street]} <span>{cards.map(card=>card.replace(/([cdhs])$/i,(_,s)=>'♣♦♥♠'['cdhs'.indexOf(s.toLowerCase())])).join(' ')}</span></h4>
        {!group.length&&<p>{!i||cards.length?'Không có hành động':'Chưa mở'}</p>}
        {group.map(row=>{
          const content=<><span className="street-person"><b>{row.seatNumber || initials(row.playerName)}</b>{row.playerName}</span>
            <span data-move={row.actionType}>{ACTION_LABEL[row.actionType]??row.actionType}</span>
            <strong>{row.amount>0?amount(row.amount):''}</strong>
            {row.potAfter!=null&&<small>Pot {amount(row.potAfter)}</small>}</>;
          return seek?<button key={row.actionId} type="button" aria-current={current===row.actionId?'step':undefined} onClick={()=>seek(row.actionId)}>{content}</button>
            :<div key={row.actionId}>{content}</div>
        })}
      </section>
    })}
  </div></div>
}
