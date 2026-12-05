import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  update: vi.fn(), saveResult: vi.fn(), audit: vi.fn(), error: vi.fn(), actor:'cashier-test',
  member: { id: 'member-test', club_id: 'club-test', member_card_id: 'CARD-TEST', full_name: 'TEST Member', player_user_id: 'player-test' },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: 'cashier-test' } } }) },
  from: (table: string) => {
    let updating = false;
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'in', 'eq', 'order', 'limit']) query[method] = () => query;
    query.update = (payload: unknown) => { updating = true; h.update(payload); return query; };
    query.maybeSingle = () => Promise.resolve({ data: h.member, error: null });
    query.single = () => h.saveResult();
    query.insert = h.audit;
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(updating
      ? h.saveResult()
      : { data: table === 'card_reissue_log' ? [] : h.member, error: null }).then(resolve);
    return query;
  },
} }));
vi.mock('sonner', () => ({ toast: { error: h.error, warning: vi.fn(), success: vi.fn() } }));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:h.actor},session:{access_token:'TEST_SESSION_'+h.actor},loading:false})}));
vi.mock('./MemberCardPreview', () => ({ default: () => <div>Front preview</div> }));
vi.mock('./MemberCardBackPreview', () => ({ default: () => <div>Back preview</div> }));
vi.mock('./QrScanDialog', () => ({ default: () => null }));
import CardReissueTab from './CardReissueTab';

async function openMember() {
  const view = render(<CardReissueTab clubIds={['club-test']} clubs={[{ id: 'club-test', name: 'TEST Club' }]} />);
  const lookup = screen.getByPlaceholderText('Quét QR hoặc nhập mã thẻ rồi Enter');
  fireEvent.change(lookup, { target: { value: 'CARD-TEST' } });
  fireEvent.submit(lookup.closest('form')!);
  await screen.findByDisplayValue('TEST Member');
  return view;
}
const printButton = () => screen.getByRole('button', { name: /Lưu, ghi log/ });
const editName = (value: string) => fireEvent.change(screen.getByDisplayValue('TEST Member'), { target: { value } });
describe('card reissue saves before producing an edited card', () => {
  beforeEach(() => { h.actor='cashier-test'; h.update.mockReset(); h.saveResult.mockReset().mockResolvedValue({ data: h.member, error: null }); h.audit.mockReset().mockResolvedValue({ error: null }); h.error.mockReset(); vi.spyOn(window, 'print').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  it('does not audit or print when the edited member save fails', async () => {
    await openMember(); editName('Changed TEST');
    h.saveResult.mockResolvedValue({ data: null, error: { message: 'SAVE_DENIED' } });
    vi.useFakeTimers(); fireEvent.click(printButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(h.error).toHaveBeenCalled(); expect(h.audit).not.toHaveBeenCalled(); expect(window.print).not.toHaveBeenCalled();
  });
  it('does not audit or print invalid edited identity fields', async () => {
    await openMember(); editName('   '); vi.useFakeTimers(); fireEvent.click(printButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(h.update).not.toHaveBeenCalled(); expect(h.audit).not.toHaveBeenCalled(); expect(window.print).not.toHaveBeenCalled();
  });
  it('does not audit or print an edit without a returned saved member', async () => {
    await openMember(); editName('Changed TEST');
    h.saveResult.mockResolvedValue({ data: null, error: null });
    vi.useFakeTimers(); fireEvent.click(printButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(h.audit).not.toHaveBeenCalled(); expect(window.print).not.toHaveBeenCalled();
  });
  it('waits for the save acknowledgement before auditing and opening print', async () => {
    await openMember(); editName('Changed TEST');
    let finish!: (value: unknown) => void; const pending = new Promise(resolve => { finish = resolve; });
    h.saveResult.mockReturnValue(pending);
    fireEvent.click(printButton()); await waitFor(() => expect(h.update).toHaveBeenCalled());
    expect(h.audit).not.toHaveBeenCalled(); expect(window.print).not.toHaveBeenCalled();
    await act(async () => finish({ data: { ...h.member, full_name: 'Changed TEST' }, error: null }));
    await waitFor(() => expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ member_card_id: 'CARD-TEST' })));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
  });
  it('prints an unchanged existing member without an unnecessary update', async () => {
    await openMember(); fireEvent.click(printButton());
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1)); expect(h.update).not.toHaveBeenCalled();
  });
  it('accepts only one print attempt while an edited save is pending', async () => {
    await openMember(); editName('Changed TEST');
    let finish!: (value: unknown) => void; const pending = new Promise(resolve => { finish = resolve; });
    h.saveResult.mockReturnValue(pending);
    const button = printButton(); fireEvent.click(button); fireEvent.click(button);
    await act(async () => finish({ data: { ...h.member, full_name: 'Changed TEST' }, error: null }));
    await waitFor(() => expect(window.print).toHaveBeenCalled());
    expect(h.audit).toHaveBeenCalledTimes(1); expect(window.print).toHaveBeenCalledTimes(1);
  });
  it('does not print or append old-club history after the club scope changes during save', async () => {
    const view=await openMember(); editName('Changed TEST');
    let finish!: (value: unknown) => void; h.saveResult.mockReturnValue(new Promise(resolve => { finish=resolve; }));
    fireEvent.click(printButton()); await waitFor(() => expect(h.update).toHaveBeenCalled());
    view.rerender(<CardReissueTab clubIds={['other-club']} clubs={[{id:'other-club',name:'Other TEST'}]} />);
    vi.useFakeTimers(); await act(async () => { finish({data:{...h.member,full_name:'Changed TEST'},error:null}); await vi.advanceTimersByTimeAsync(200); });
    expect(h.audit).not.toHaveBeenCalled(); expect(window.print).not.toHaveBeenCalled(); expect(screen.queryByDisplayValue('Changed TEST')).toBeNull();
  });
  it('does not open a delayed print dialog after the panel unmounts', async () => {
    const view=await openMember(); vi.useFakeTimers(); fireEvent.click(printButton());
    await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
    expect(h.audit).toHaveBeenCalledTimes(1); view.unmount();
    await act(async()=>{await vi.advanceTimersByTimeAsync(200);}); expect(window.print).not.toHaveBeenCalled();
  });
  it('does not append history or print after the signed-in actor changes during save',async()=>{
    const view=await openMember(); editName('Changed TEST');
    let finish!:(value:unknown)=>void; h.saveResult.mockReturnValue(new Promise(resolve=>{finish=resolve;}));
    fireEvent.click(printButton());await waitFor(()=>expect(h.update).toHaveBeenCalled());h.actor='other-cashier';
    view.rerender(<CardReissueTab clubIds={['club-test']} clubs={[{id:'club-test',name:'TEST Club'}]}/>);
    vi.useFakeTimers();await act(async()=>{finish({data:{...h.member,full_name:'Changed TEST'},error:null});await vi.advanceTimersByTimeAsync(200);});
    expect(h.audit).not.toHaveBeenCalled();expect(window.print).not.toHaveBeenCalled();
  });
});
