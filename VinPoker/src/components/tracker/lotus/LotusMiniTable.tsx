import type {PublicTableSnapshot} from '@/components/cashier/tournament-live/viewer-hub/publicSnapshotTypes';
import type {TableAppearance} from '../tableAppearance';
import {TablePot} from '../TablePot';
import {LotusTable} from './LotusTable';
import {TableBlinds} from '../TableIdentity';
import {useViewerAmountUnit, toggleViewerAmountUnit} from '../viewerAmountUnit';
import {formatViewerAmount} from '@/lib/tracker-poker/viewerAmounts';

export function LotusMiniTable({table,appearance,onPlayerSelect}: {
 table:PublicTableSnapshot;appearance?:TableAppearance;onPlayerSelect?:(id:string)=>void;
}) {
 const unit=useViewerAmountUnit();
 const amount=(value:number)=>formatViewerAmount(value,table.bigBlind,unit);
 const label=table.trackerState==='waiting'?'Đang chờ ván bài':table.trackerState==='inactive'?'Bàn chưa hoạt động':table.trackerState==='closed'?'Phiên bàn đã đóng':null;
 return <div data-hand-id={table.handId??undefined} data-tracker-state={table.trackerState}>
   {label&&<p role="status" className="text-center text-xs">{label}</p>}
   <LotusTable thumbnail formatAmount={amount}
   pot={<TablePot total={amount(table.pot)} formatAmount={amount} onAmountClick={toggleViewerAmountUnit} amountUnitLabel={unit==='bb'?'Chip':'BB'}/>}
   data={{seats:table.players.map(p=>({
     player_id:p.playerId,display_name:p.name,avatar_url:p.avatarUrl,seat_number:p.seatNumber,
     chip_count:p.stack,is_active:true,table_id:table.tableId,position:'',
     hole_cards:p.holeCards,is_folded:p.isFolded,is_all_in:p.isAllIn,
     last_action_type:p.lastAction?.actionType,
   })),appearance,buttonSeat:table.handId?table.buttonSeat:null,displayCards:table.board??[],potSize:table.pot??0,
   potBreakdown:null,latestAction:null,handNumber:table.handNumber??null,lastActorId:null,
   multiTableUnresolved:false,formatBB:()=>null,onAmountClick:toggleViewerAmountUnit,
   hideHoleCards:table.trackerState!=='live'&&table.trackerState!=='last_completed',
   hideUnrecordedHoleCards:table.trackerState==='last_completed',
   onSeatClick:onPlayerSelect?n=>{const p=table.players.find(p=>p.seatNumber===n);if(p)onPlayerSelect(p.playerId);}:undefined}}/>
   <TableBlinds level={table.levelNumber} sb={table.smallBlind} bb={table.bigBlind} ante={table.ante}/>
   {table.latestAction&&table.trackerState==='live'&&<p className="text-center text-xs" title={table.latestAction.actionType}>
     {table.players.find(p=>p.playerId===table.latestAction?.playerId&&p.entryNumber===table.latestAction.entryNumber)?.name} · {table.latestAction.actionType.split('_').join(' ')}
     {(table.latestAction.amount??0)>0?' '+amount(table.latestAction.amount!):''}
   </p>}
 </div>;
}
