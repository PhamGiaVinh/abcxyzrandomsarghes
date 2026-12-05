import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ invoke: vi.fn(), linkedReads:vi.fn(), failProfiles: false, duplicateNames: false,
 nicknameLink:false,failLinked:false,linkedPending:null as Promise<unknown>|null,actor: 'cashier-test' }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  functions: { invoke: fixture.invoke },
  from: (table: string) => {
    const result = table === 'profiles'
      ? fixture.failProfiles ? { data: null, error: { message: '503' } } : { data: fixture.nicknameLink?[
        {user_id:'unrelated',display_name:'TEST Player',avatar_url:'/wrong-person.jpg'},
      ]:fixture.duplicateNames ? [
        { user_id: 'second', display_name: 'TEST Player', avatar_url: '/second.jpg' },
        { user_id: 'first', display_name: 'TEST Player', avatar_url: '/first.jpg' },
      ] : [{ user_id: 'player-test', display_name: 'TEST Player' }], error: null }
      : table === 'club_members' && (fixture.duplicateNames||fixture.nicknameLink) ? { data: [
        { id: 'm1', club_id: 'club-a', member_card_id: 'CARD-1', full_name: 'TEST Player', player_user_id: 'first' },
        { id: 'm2', club_id: 'club-a', member_card_id: 'CARD-2', full_name: 'TEST Player', player_user_id: 'second' },
        { id: 'm3', club_id: 'club-a', member_card_id: 'CARD-3', full_name: 'TEST Player', player_user_id: null },
      ], error: null } : { data: [], error: null };
    let linked=false;
    const query: Record<string, unknown> = { then: (resolve: (value: unknown) => unknown) => Promise.resolve(linked
      ?fixture.linkedPending??(fixture.failLinked?{data:null,error:{message:'503'}}:{data:[
        {user_id:'first',display_name:'Nickname one',avatar_url:'/first.jpg'},
        {user_id:'second',display_name:'Nickname two',avatar_url:'/second.jpg'},
      ],error:null}):result).then(resolve) };
    for (const method of ['select', 'or', 'limit', 'eq', 'order']) query[method] = () => query;
    query.in=(column:string,ids:string[])=>{if(table==='profiles'&&column==='user_id'){linked=true;fixture.linkedReads(ids);}return query;};
    return query;
  },
} }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: fixture.actor }, session: { access_token: `TEST_SESSION_${fixture.actor}` }, loading: false }) }));
import UnifiedLookupTab from './UnifiedLookupTab';
const props = { clubIds: ['club-a'], clubs: [{ id: 'club-a', name: 'Club TEST' }] };
const view = (clubIds = props.clubIds) => <MemoryRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}><UnifiedLookupTab {...props} clubIds={clubIds} /></MemoryRouter>;
function search() {
  const input = screen.getByPlaceholderText('Tên / SĐT / Mã thẻ / CCCD');
  fireEvent.change(input, { target: { value: 'TEST' } });
  fireEvent.keyDown(input, { key: 'Enter' });
}
describe('unified cashier lookup read integrity', () => {
  beforeEach(() => { fixture.failProfiles = false; fixture.duplicateNames = false; fixture.nicknameLink=false;fixture.failLinked=false;fixture.linkedPending=null;fixture.linkedReads.mockReset();fixture.actor = 'cashier-test'; fixture.invoke.mockReset(); });
  it('uses the linked account photo when the app nickname differs from the member legal name',async()=>{
    fixture.nicknameLink=true;fixture.invoke.mockResolvedValue({data:{deals:[]},error:null});render(view());search();
    await screen.findByText('CARD-1');const card=(id:string)=>within(screen.getByText(id).closest('.rounded-lg') as HTMLElement);
    expect(card('CARD-1').getByRole('img',{hidden:true})).toHaveAttribute('src','/first.jpg');
    expect(card('CARD-2').getByRole('img',{hidden:true})).toHaveAttribute('src','/second.jpg');
    expect(card('CARD-3').queryByRole('img',{hidden:true})).toBeNull();expect(fixture.linkedReads).toHaveBeenCalledWith(['first','second']);
  });
  it('keeps member matches visible and marks only their unavailable linked photos',async()=>{
    fixture.nicknameLink=true;fixture.failLinked=true;fixture.invoke.mockResolvedValue({data:{deals:[]},error:null});render(view());search();
    await screen.findByText('CARD-1');const card=within(screen.getByText('CARD-1').closest('.rounded-lg') as HTMLElement);
    expect(card.getByText('Chưa tải được ảnh tài khoản liên kết.')).toBeTruthy();expect(card.queryByRole('img',{hidden:true})).toBeNull();
    expect(screen.getByText('CARD-3')).toBeTruthy();expect(screen.queryByText('Không tìm thấy thành viên')).toBeNull();
  });
  it('discards a late linked-avatar response after changing the active club scope',async()=>{
    fixture.nicknameLink=true;let finish!:(value:unknown)=>void;fixture.linkedPending=new Promise(r=>finish=r);fixture.invoke.mockResolvedValue({data:{deals:[]},error:null});
    const v=render(view());search();await waitFor(()=>expect(fixture.linkedReads).toHaveBeenCalledTimes(1));v.rerender(view(['club-b']));
    await act(async()=>finish({data:[{user_id:'first',avatar_url:'/old-avatar.jpg'}],error:null}));
    expect(screen.queryByText('CARD-1')).toBeNull();expect(screen.queryByRole('img',{hidden:true})).toBeNull();
  });
  it('shows the matching app avatar on each linked member card when names are identical', async () => {
    fixture.duplicateNames = true;
    fixture.invoke.mockResolvedValue({ data: { deals: [] }, error: null });
    render(view()); search();
    await screen.findByText('CARD-1');
    expect(screen.getAllByText('TEST Player')).toHaveLength(3);
    const card = (id: string) => within(screen.getByText(id).closest('.rounded-lg') as HTMLElement);
    expect(card('CARD-1').getByRole('img', { hidden: true })).toHaveAttribute('src', '/first.jpg');
    expect(card('CARD-2').getByRole('img', { hidden: true })).toHaveAttribute('src', '/second.jpg');
    expect(card('CARD-3').queryByRole('img', { hidden: true })).toBeNull();
  });
  it('shows an Edge lookup failure as unavailable rather than a verified no-deal result', async () => {
    fixture.invoke.mockResolvedValue({ data: null, error: { message: '503' } });
    render(view()); search();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không tải đủ'));
    expect(screen.queryByRole('button', { name: /^Check-in$/ })).not.toBeInTheDocument();
  });
  it('does not show a failed primary profile read as no members found', async () => {
    fixture.failProfiles = true;
    render(view()); search();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không tải được'));
    expect(screen.queryByText('Không tìm thấy thành viên')).not.toBeInTheDocument();
  });
  it('masks old results immediately on club change and fences a late detail response', async () => {
    let resolve!:(value: unknown) => void;
    fixture.invoke.mockReturnValue(new Promise(done => { resolve = done; }));
    const { rerender } = render(view()); search();
    await waitFor(() => expect(fixture.invoke).toHaveBeenCalledTimes(1));
    rerender(view(['club-b']));
    expect(screen.queryByText('TEST Player')).not.toBeInTheDocument();
    await act(async () => resolve({ data: { deals: [{ deal_id: 'stale', title: 'OLD DEAL', status: 'funded' }] }, error: null }));
    expect(screen.queryByText('OLD DEAL')).not.toBeInTheDocument();
  });
  it('masks a previously completed result immediately when its club scope changes', async () => {
    fixture.invoke.mockResolvedValue({ data: { deals: [] }, error: null });
    const { rerender } = render(view()); search();
    await waitFor(() => expect(screen.getByText('TEST Player')).toBeInTheDocument());
    rerender(view(['club-b']));
    expect(screen.queryByText('TEST Player')).not.toBeInTheDocument();
  });
  it('turns a rejected detail request into an explicit retryable error', async () => {
    fixture.invoke.mockRejectedValue(new TypeError('Failed to fetch'));
    render(view()); search();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không tải đủ'));
    expect(screen.getByRole('button', { name: 'Tìm kiếm' })).toBeEnabled();
  });
  it('does not retain a previous actor result when club IDs remain the same', async () => {
    fixture.invoke.mockResolvedValue({ data: { deals: [] }, error: null });
    const { rerender } = render(view()); search();
    await waitFor(() => expect(screen.getByText('TEST Player')).toBeInTheDocument());
    fixture.actor = 'cashier-other'; rerender(view());
    expect(screen.queryByText('TEST Player')).not.toBeInTheDocument();
  });
});
