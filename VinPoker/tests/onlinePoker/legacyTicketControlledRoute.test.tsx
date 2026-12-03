import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({rpc:vi.fn(),actor:'cashier' as string|null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:h.rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.actor?{id:h.actor}:null,session:null})}));
vi.mock('@/lib/onlinePoker/tournamentReads',()=>({TOURNAMENT_PLAY_UI_ENABLED:true}));
import {SatelliteTicketRedeemPanel} from '@/components/cashier/SatelliteTicketRedeemPanel';
afterEach(()=>{cleanup();h.actor='cashier';h.rpc.mockClear();});
it('routes the enabled legacy entry point to the controlled club counter without a legacy RPC',()=>{
 render(<SatelliteTicketRedeemPanel/>);expect(screen.getByRole('link',{name:'Mở quầy đổi vé'})).toHaveAttribute('href','/ops/cashier/tour');expect(screen.queryByRole('textbox')).toBeNull();expect(h.rpc).not.toHaveBeenCalled();
});
it('requires sign in before exposing the counter entry point',()=>{
 h.actor=null;render(<SatelliteTicketRedeemPanel/>);expect(screen.getByRole('alert')).toHaveTextContent('Sign in');expect(screen.queryByRole('link')).toBeNull();expect(h.rpc).not.toHaveBeenCalled();
});
