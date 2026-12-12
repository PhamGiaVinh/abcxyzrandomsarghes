import type { EquityRow } from '@/lib/poker/spectatorEquity';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { PokerCard } from '@/components/cashier/tournament-live/PokerVisuals';

export function LotusEquity({row,approximate,pending,street}:{row?:EquityRow;approximate?:boolean;pending:boolean;street:number}) {
  if(pending) return <span className="lotus-equity" role="status" aria-label="Đang tính equity">…</span>;
  if(!row) return null;
  const status=row.status==='runner-runner'?'Runner-runner':row.status==='drawing-dead'?'Drawing dead':row.status==='tie-only'?'Chỉ còn cửa hòa':null;
  return <div className="lotus-equity">
    <strong>{approximate?'≈':''}{row.equity.toFixed(1)}%</strong>
    {status&&<small>{status}</small>}
    {(row.leadOuts.length>0||row.tieOuts.length>0)&&<Popover>
      <PopoverTrigger asChild><button type="button" aria-label="Xem các lá giúp vượt lên hoặc hòa">
        <span className="lotus-outs-full">{row.leadOuts.length} lá vượt lên{row.tieOuts.length?' · '+row.tieOuts.length+' hòa':''}</span>
        <span className="lotus-outs-short">{row.leadOuts.length + row.tieOuts.length} lá</span>
      </button></PopoverTrigger>
      <PopoverContent className="lotus-outs-panel" side="top">
        <p>{street===3?'Vượt lên ở turn':'Vượt lên ở river'} · {row.leadOuts.length} lá</p>
        <div className="flex flex-wrap gap-1">{row.leadOuts.map(c=><PokerCard key={c} card={c} size="xs"/>)}</div>
        {row.tieOuts.length>0&&<><p>Hòa ở street kế tiếp · {row.tieOuts.length} lá</p><div className="flex flex-wrap gap-1">{row.tieOuts.map(c=><PokerCard key={c} card={c} size="xs"/>)}</div></>}
      </PopoverContent>
    </Popover>}
  </div>;
}
