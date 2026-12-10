import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const db=vi.hoisted(()=>({rpc:vi.fn(),channel:vi.fn(),removeChannel:vi.fn(),error:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:db.rpc,channel:db.channel,removeChannel:db.removeChannel}}));
vi.mock('sonner',()=>({toast:{error:db.error}}));
import { LeaderboardPanel } from './LeaderboardPanel';

beforeEach(()=>{
 vi.clearAllMocks();
 const channel={on:vi.fn(),subscribe:vi.fn()};channel.on.mockReturnValue(channel);channel.subscribe.mockReturnValue(channel);db.channel.mockReturnValue(channel);
 db.rpc.mockResolvedValue({error:null,data:{tournament_id:'tour',players_remaining:1,itm_places:0,average_stack:20000,prize_pool:0,players:[
  {player_id:'same-player',player_name:'Cùng một khách',entry_number:2,chip_count:20000,is_active:true,is_itm:false,position:0,prize:0},
  {player_id:'same-player',player_name:'Cùng một khách',entry_number:1,chip_count:0,is_active:false,is_itm:false,position:0,prize:0},
 ]}});
});
afterEach(cleanup);

it('distinguishes server entry generations for one customer in both responsive views, independently of rank',async()=>{
 render(<LeaderboardPanel tournamentId="tour"/>);
 // The active second entry ranks first. A row index must never become the entry label.
 expect(await screen.findAllByText(/Lần tham gia 2$/)).toHaveLength(2);
 expect(screen.getAllByText(/Lần tham gia 1$/)).toHaveLength(2);
 const rows=within(screen.getByRole('table')).getAllByRole('row');expect(rows).toHaveLength(3);
 expect(within(rows[1]).getByText('Cùng một khách')).toBeInTheDocument();expect(within(rows[1]).getByText(/Lần tham gia 2$/)).toBeInTheDocument();expect(within(rows[1]).getAllByRole('cell')[2]).toHaveTextContent(/20[.,]000/);
 expect(within(rows[2]).getByText('Cùng một khách')).toBeInTheDocument();expect(within(rows[2]).getByText(/Lần tham gia 1$/)).toBeInTheDocument();expect(within(rows[2]).getAllByRole('cell')[2]).toHaveTextContent(/^0$/);
 expect(db.rpc).toHaveBeenCalledWith('get_tournament_leaderboard',{p_tournament_id:'tour'});expect(db.error).not.toHaveBeenCalled();
});
