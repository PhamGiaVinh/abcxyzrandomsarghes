import type {PublicPlayerHand} from '@/lib/publicPlayerHud';
import {toCanonicalReplayTarget} from '@/components/cashier/tournament-live/viewer-hub/replayTarget';
import {formatChips} from '@/lib/tv/format';

function publicHandReplayHref(tournamentId:string,hand:PublicPlayerHand) {
  const query=toCanonicalReplayTarget({handId:hand.handId,tableId:hand.tableId,handNumber:null});
  query.set('tab','hands');
  return `/live/${encodeURIComponent(tournamentId)}?${query}`;
}
export function PlayerHandHistory({tournamentId,hands}:{tournamentId:string;hands:PublicPlayerHand[]}) {
  if(!hands.length) return <section className="rounded-lg border border-border p-4"><h3 className="font-semibold">Lịch sử hand & stack</h3><p className="mt-2 text-sm text-muted-foreground">Chưa có hand hoàn tất được công khai của người chơi trong giải này.</p></section>;
  const spacing=Math.max(64,...hands.map(h=>String(h.handNumber).length*8+16));
  const width=Math.max(240,64+(hands.length-1)*spacing+spacing/2);
  const maximum=Math.max(1,...hands.map(h=>h.endingStack??0));
  const x=(i:number)=>64+i*spacing;
  const y=(value:number)=>180-value/maximum*150;
  // The paginated public reader returns newest first. Chart and list share its
  // reverse order; hand numbers can repeat/reset after moving between tables.
  const chronologicalHands=[...hands].reverse();
  const points=chronologicalHands.flatMap((hand,index)=>hand.endingStack===null?[]:[{hand,index}]);
  const toneAt=(i:number)=>{
    const previous=points[i-1],current=points[i];
    if(!previous)return 'text-yellow-400';
    if(current.index-previous.index>1)return 'text-muted-foreground';
    if(previous.hand.endingStack===current.hand.endingStack)return 'text-yellow-400';
    return current.hand.endingStack!>previous.hand.endingStack!?'text-emerald-400':'text-red-400';
  };
  const path=points.map(({hand,index},i)=>`${i?'L':'M'}${x(index)},${y(hand.endingStack!)}`).join(' ');
  const missing=hands.length-points.length;
  return <section className="min-w-0 rounded-lg border border-border p-4" aria-label="Lịch sử hand của người chơi">
    <h3 className="font-semibold">Lịch sử hand & stack</h3>
    <p className="mt-2 text-xs text-muted-foreground">Bấm chấm trên đường stack hoặc một hand để mở replay. Mỗi chấm là stack cuối hand đã được xác minh; đường luôn nối liền các mốc đã xác minh. Chip không đổi tạo đoạn ngang; fold vẫn có thể mất chip đã đóng blind, ante hoặc cược.</p>
    <div className="mt-3 overflow-x-auto rounded-lg bg-background/50" tabIndex={0} aria-label="Cuộn biểu đồ stack theo hand">
      <div className="relative mx-auto h-60" style={{width}}>
        <svg width={width} height="240" role="img" aria-label="Đường stack theo thứ tự các hand đã tham gia">
          {[0,maximum/2,maximum].map((v,i)=><g key={i}><line x1="56" x2={width-16} y1={y(v)} y2={y(v)} stroke="currentColor" className="text-border"/><text x="4" y={y(v)-5} fill="currentColor" className="text-muted-foreground" fontSize="11">{formatChips(v)}</text></g>)}
          <path d={path} fill="none" stroke="currentColor" className="text-border" strokeWidth="2"/>
          {points.map(({hand,index},i)=><g key={hand.handId}>{i>0&&<line x1={x(points[i-1].index)} y1={y(points[i-1].hand.endingStack!)} x2={x(index)} y2={y(hand.endingStack!)} stroke="currentColor" strokeWidth="2" className={toneAt(i)}/>}<text x={x(index)} y="215" textAnchor="middle" fill="currentColor" className="text-muted-foreground" fontSize="11">#{hand.handNumber}</text></g>)}

        </svg>
        {points.map(({hand,index},i)=>{
          const href=publicHandReplayHref(tournamentId,hand);
          const dot=<span aria-hidden="true" className={`h-3 w-3 rounded-full border-2 border-background bg-current group-hover:scale-125 group-focus-visible:scale-125 ${toneAt(i)}`}/>;
          return <a key={hand.handId} href={href} aria-label={`Replay hand #${hand.handNumber}, stack ${formatChips(hand.endingStack)}`} title={`Hand #${hand.handNumber} · ${formatChips(hand.endingStack)} chip`} className="group absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" style={{left:x(index),top:y(hand.endingStack!)}}>{dot}</a>;
        })}
      </div>
    </div>
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Chú giải biến động stack"><span className="text-emerald-400">↗ Tăng chip</span><span className="text-red-400">↘ Giảm chip</span><span className="text-yellow-400">→ Không đổi / điểm đầu</span></p>
    {missing>0&&<p className="mt-2 text-xs text-muted-foreground">{missing} hand chưa có stack xác minh. Nét xám liền chỉ nối hai mốc đã biết, không khẳng định chip giữ nguyên hoặc đã thay đổi thế nào ở các hand thiếu dữ liệu. Không tạo điểm stack giả.</p>}
    <ol className="mt-3 max-h-64 divide-y divide-border overflow-y-auto">{chronologicalHands.map(hand=>{
      const href=publicHandReplayHref(tournamentId,hand);
      const content=<><span><span className="font-semibold">Hand #{hand.handNumber}</span><span className="mt-1 block text-xs text-muted-foreground">{hand.playedAt ? new Date(hand.playedAt).toLocaleString('vi-VN') : 'Chưa có thời điểm'}</span></span><span className="text-right font-mono text-xs"><span className={hand.netDelta===null?'text-muted-foreground':hand.netDelta<0?'text-red-400':hand.netDelta>0?'text-emerald-400':'text-yellow-400'}>{hand.netDelta===null?'—':`${hand.netDelta>0?'+':''}${formatChips(hand.netDelta)}`}</span><span className="mt-1 block text-muted-foreground">{hand.endingStack===null?'Stack chưa xác minh':`${formatChips(hand.endingStack)} chip`}</span></span></>;
      return <li key={hand.handId}><a href={href} aria-label={`Mở replay hand #${hand.handNumber}`} className="flex min-h-14 items-center justify-between gap-3 rounded px-1 py-3 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{content}</a></li>;
    })}</ol>
  </section>;
}
