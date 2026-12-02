import {act,cleanup,render,screen} from '@testing-library/react';
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {OnlinePokerModeGate} from '@/components/poker/OnlinePokerModeGate';
const m=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/lib/onlinePoker/tournamentReads',()=>({readPlayContext:(...args:unknown[])=>m.read(...args)}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
afterEach(cleanup);beforeEach(()=>{m.read.mockReset();});
const gate=(tableId='table-one')=><OnlinePokerModeGate tableId={tableId} actorId="actor-one" scope={tableId} practice={<p>Practice controls</p>} tournament={()=> <p>Controlled table</p>}/>;
describe('play-mode gate',()=>{
 it('mounts practice only after an explicit authorized practice result',async()=>{let resolve!:(v:unknown)=>void;m.read.mockReturnValue(new Promise(r=>resolve=r));render(gate());expect(screen.queryByText('Practice controls')).not.toBeInTheDocument();await act(async()=>resolve({mode:'practice'}));expect(screen.getByText('Practice controls')).toBeInTheDocument();});
 it.each(['42501','PGRST202','unavailable'])('never mounts practice when read fails with %s',async code=>{m.read.mockRejectedValue(Object.assign(Error('denied'),{code}));render(gate());expect(await screen.findByRole('alert')).toBeInTheDocument();expect(screen.queryByText('Practice controls')).not.toBeInTheDocument();});
 it('dispatches controlled mode without mounting any practice controls',async()=>{m.read.mockResolvedValue({mode:'tournament'});render(gate());expect(await screen.findByText('Controlled table')).toBeInTheDocument();expect(screen.queryByText('Practice controls')).not.toBeInTheDocument();});
 it('shows an explicit missing-table state without practice fallback',async()=>{m.read.mockResolvedValue({mode:'missing'});render(gate());expect(await screen.findByText('Không tìm thấy bàn.')).toBeInTheDocument();expect(screen.queryByText('Practice controls')).not.toBeInTheDocument();});
});
