import {render, screen, fireEvent, cleanup} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {LotusPlayerSeat} from './LotusPlayerSeat';
vi.mock('@/components/cashier/tournament-live/LiveFelt',()=>({formatStack:(n:number)=>String(n)}));
vi.mock('@/components/cashier/tournament-live/PokerVisuals',()=>({
 PokerCard:({card}:{card:string})=><span data-testid="face">{card}</span>,
}));
const seat={player_id:'p',display_name:'Player',seat_number:1,chip_count:100,is_active:true,table_id:null,position:''};
afterEach(cleanup);
describe('public cards and seat interaction',()=>{
 it('shows only the public card in a partially revealed all-in',()=>{
   const {container}=render(<LotusPlayerSeat seat={{...seat,is_all_in:true,hole_cards:['Ah','']}} style={{}} thumbnail={false} reveal/>);
   expect(screen.getAllByTestId('face')).toHaveLength(1);
   expect(container.querySelectorAll('.lotus-card-back')).toHaveLength(1);
 });
 it('reveals a public showdown for a player who checked',()=>{
   render(<LotusPlayerSeat seat={{...seat,hole_cards:['Ah','Ad']}} style={{}} thumbnail={false} reveal/>);
   expect(screen.getAllByTestId('face')).toHaveLength(2);
 });
 it('renders no past faces when the replay frame has none',()=>{
   const {rerender,container}=render(<LotusPlayerSeat seat={{...seat,is_all_in:true,hole_cards:['Ah','Ad']}} style={{}} thumbnail={false} reveal/>);
   rerender(<LotusPlayerSeat seat={{...seat,is_all_in:true,hole_cards:undefined}} style={{}} thumbnail={false} reveal/>);
   expect(screen.queryAllByTestId('face')).toHaveLength(0);
   expect(container.querySelectorAll('.lotus-card-back')).toHaveLength(2);
 });
 it('opens HUD while the all-in hand covers the portrait and preserves amount interaction',()=>{
   const select=vi.fn(),amount=vi.fn();
   render(<LotusPlayerSeat seat={{...seat,is_all_in:true,hole_cards:['Ah','Ad']}} style={{}} thumbnail={false} reveal onSelect={select} onAmountClick={amount}/>);
   fireEvent.click(screen.getByRole('button',{name:'Thống kê Player'}));
   fireEvent.click(screen.getByRole('button',{name:'Player · Chip / BB'}));
   expect(select).toHaveBeenCalledTimes(1);
   expect(amount).toHaveBeenCalledTimes(1);
 });
});
