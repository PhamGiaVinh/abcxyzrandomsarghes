import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {afterEach,it,expect,vi} from 'vitest';
import {TournamentBlindControls} from '@/components/poker/TournamentBlindControls';
import {parseBlindPlacement,blindPlacementScope} from '@/lib/onlinePoker/tournamentBlind';
import type {TournamentFrame} from '@/lib/onlinePoker/tournamentFrame';
const h=vi.hoisted(()=>({data:null as unknown,confirm:vi.fn(),refresh:vi.fn(),deniedSeen:false}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
vi.mock('@/lib/onlinePoker/useTournamentRead',()=>({useTournamentRead:()=>({status:'ready',data:h.data,refresh:h.refresh})}));
vi.mock('@/lib/onlinePoker/useTournamentBlind',()=>({useTournamentBlind:(_client:unknown,_view:unknown,_backend:unknown,identity:{denied:boolean})=>{h.deniedSeen=identity.denied;return{journal:{intent:null,raw:null,failed:false},busy:false,issue:'',notice:'',confirm:h.confirm,resume:vi.fn()};}}));
afterEach(cleanup);
it('requires a fresh explicit choice and reason after the server changes the pending hand',()=>{
 const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222';h.confirm.mockReset();h.data=parseBlindPlacement({version:1,actorId:actor,tableId:table,tournamentId:table,phase:'paused',runtimeEpoch:'2',tableEpoch:'1',roundNo:'2',roundState:'open',status:'placement_required',placementRequired:true,expectedHandNo:'2',handId:null,buttonChoices:[{buttonSeat:3,sbPosition:3,sbSeat:3,bbSeat:4,deadButton:false,deadSb:false}],confirmedPlacement:null},table,actor);
 const props={frame:{context:{tournament:{operator:true}}} as TournamentFrame,actorId:actor,tableId:table,scope:'scope',denied:false,refresh:h.refresh},mounted=render(<TournamentBlindControls {...props}/>),button=()=>screen.getByRole('button',{name:'Xác nhận vị trí blinds'});
 expect(button()).toBeDisabled();fireEvent.change(screen.getByLabelText('Vị trí nút'),{target:{value:'3'}});fireEvent.change(screen.getByLabelText('Lý do xác nhận'),{target:{value:'Floor decision for original hand'}});expect(button()).toBeEnabled();fireEvent.click(button());expect(h.confirm).toHaveBeenCalledWith(3,'Floor decision for original hand',blindPlacementScope(h.data as Parameters<typeof blindPlacementScope>[0]));
 h.data={...h.data as object,roundNo:'3',expectedHandNo:'3'};mounted.rerender(<TournamentBlindControls {...props}/>);expect(button()).toBeDisabled();expect(screen.getByLabelText('Vị trí nút')).toHaveValue('');expect(screen.getByLabelText('Lý do xác nhận')).toHaveValue('');expect(h.confirm).toHaveBeenCalledTimes(1);
});
it('keeps loading distinct from a successful frame that has lost Floor privileges',()=>{
 const actor='11111111-1111-4111-8111-111111111111',table='22222222-2222-4222-8222-222222222222',props={frame:null as TournamentFrame|null,actorId:actor,tableId:table,scope:'scope',denied:false,refresh:h.refresh},mounted=render(<TournamentBlindControls {...props}/>);
 expect(h.deniedSeen).toBe(false);
 mounted.rerender(<TournamentBlindControls {...props} frame={{context:{tournament:{operator:false}}} as TournamentFrame}/>);
 expect(h.deniedSeen).toBe(true);expect(screen.queryByRole('region',{name:'Xác nhận vị trí blinds'})).toBeNull();
});
