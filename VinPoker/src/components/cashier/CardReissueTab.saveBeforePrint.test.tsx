import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  update: vi.fn(), saveResult: vi.fn(), audit: vi.fn(), error: vi.fn(), actor:'e3030000-0000-4000-8000-000000000001',session:{access_token:'TEST_SESSION'},lookupPending:null as Promise<unknown>|null,
  member: { id: 'e3030000-0000-4000-8000-000000000004', club_id: 'e3030000-0000-4000-8000-000000000002', member_card_id: 'CARD-TEST', full_name: 'TEST Member', player_user_id: 'e3030000-0000-4000-8000-000000000006' },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc:(name:string,args:Record<string,unknown>)=>{
    const actor=h.actor;
    const promise=Promise.resolve().then(async()=>{
      if(name==='list_member_card_issuances_v1')return {data:[],error:null};
      h.update({full_name:args.p_full_name,member_card_id:args.p_member_card_id});
      const result=await h.saveResult();if(result.error||!result.data)return result;
      h.audit({member_card_id:result.data.member_card_id});
      return {data:{id:'e3030000-0000-4000-8000-000000000005',actor_id:actor,club_id:h.member.club_id,request_id:args.p_request_id,state:'print_requested',reissue_code:'R-e3030000-0000-4000-8000-000000000005',created_at:'2026-12-06T00:00:00Z',reason:args.p_reason,member:result.data},error:null};
    });return Object.assign(promise,{setHeader:()=>promise});
  },
  auth: { getUser: async () => ({ data: { user: { id: 'e3030000-0000-4000-8000-000000000001' } } }) },
  from: (table: string) => {
    let updating = false;
    const query: Record<string, unknown> = {};
    for (const method of ['select', 'in', 'eq', 'order', 'limit']) query[method] = () => query;
    query.update = (payload: unknown) => { updating = true; h.update(payload); return query; };
    query.maybeSingle = () => h.lookupPending??Promise.resolve({ data: h.member, error: null });
    query.single = () => h.saveResult();
    query.insert = h.audit;
    query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(updating
      ? h.saveResult()
      : { data: table === 'card_reissue_log' ? [] : h.member, error: null }).then(resolve);
    return query;
  },
} }));
vi.mock('sonner', () => ({ toast: { error: h.error, warning: vi.fn(), success: vi.fn() } }));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:h.actor},session:h.session,loading:false})}));
vi.mock('./MemberCardPreview', () => ({ default: () => <div>Front preview</div> }));
vi.mock('./MemberCardBackPreview', () => ({ default: () => <div>Back preview</div> }));
vi.mock('./QrScanDialog', () => ({ default: () => null }));
import CardReissueTab from './CardReissueTab';

async function openMember() {
  const view = render(<CardReissueTab clubIds={['e3030000-0000-4000-8000-000000000002']} clubs={[{ id: 'e3030000-0000-4000-8000-000000000002', name: 'TEST Club' }]} />);
  const lookup = screen.getByPlaceholderText('Quét QR hoặc nhập mã thẻ rồi Enter');
  fireEvent.change(lookup, { target: { value: 'CARD-TEST' } });
  fireEvent.submit(lookup.closest('form')!);
  await screen.findByDisplayValue('TEST Member');
  return view;
}
const printButton = () => screen.getByRole('button', { name: 'Ghi nhận & in thẻ' });
const editName = (value: string) => fireEvent.change(screen.getByDisplayValue('TEST Member'), { target: { value } });
describe('card reissue saves before producing an edited card', () => {
  beforeEach(() => { localStorage.clear();vi.stubEnv('VITE_SUPABASE_URL','https://club.example.test');let chain=Promise.resolve();Object.defineProperty(navigator,'locks',{configurable:true,value:{request:(_key:string,run:()=>Promise<unknown>)=>{const next=chain.then(run);chain=next.then(()=>{},()=>{});return next;}}}); h.actor='e3030000-0000-4000-8000-000000000001'; h.update.mockReset(); h.saveResult.mockReset().mockResolvedValue({ data: h.member, error: null }); h.audit.mockReset().mockResolvedValue({ error: null }); h.error.mockReset(); vi.spyOn(window, 'print').mockImplementation(() => {}); });
  afterEach(() => {localStorage.clear();vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks(); });
  it('does not audit or print when the edited member save fails', async () => {
    await openMember(); editName('Changed TEST');
    h.saveResult.mockResolvedValue({ data: null, error: { message: 'SAVE_DENIED' } });
    vi.useFakeTimers(); fireEvent.click(printButton());
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(screen.getByText('Yêu cầu chưa được xác minh')).toBeInTheDocument(); expect(h.audit).not.toHaveBeenCalled(); expect(window.print).not.toHaveBeenCalled();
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
  it('records one issuance for an unchanged member before printing', async () => {
    await openMember(); fireEvent.click(printButton());
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1)); expect(h.update).toHaveBeenCalledTimes(1);expect(h.audit).toHaveBeenCalledTimes(1);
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
    view.rerender(<CardReissueTab clubIds={['e3030000-0000-4000-8000-000000000009']} clubs={[{id:'e3030000-0000-4000-8000-000000000009',name:'Other TEST'}]} />);
    vi.useFakeTimers(); await act(async () => { finish({data:{...h.member,full_name:'Changed TEST'},error:null}); await vi.advanceTimersByTimeAsync(200); });
    expect(h.audit).toHaveBeenCalledTimes(1); expect(window.print).not.toHaveBeenCalled(); expect(screen.queryByDisplayValue('Changed TEST')).toBeNull();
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
    view.rerender(<CardReissueTab clubIds={['e3030000-0000-4000-8000-000000000002']} clubs={[{id:'e3030000-0000-4000-8000-000000000002',name:'TEST Club'}]}/>);
    vi.useFakeTimers();await act(async()=>{finish({data:{...h.member,full_name:'Changed TEST'},error:null});await vi.advanceTimersByTimeAsync(200);});
    expect(h.audit).toHaveBeenCalledTimes(1);expect(window.print).not.toHaveBeenCalled();
  });
  it('discards a member lookup when the selected club changes within the allowed club set',async()=>{
    let finish!:(value:unknown)=>void;h.lookupPending=new Promise(resolve=>{finish=resolve;});
    render(<CardReissueTab clubIds={[h.member.club_id,'e3030000-0000-4000-8000-000000000009']} clubs={[{id:h.member.club_id,name:'TEST A'},{id:'e3030000-0000-4000-8000-000000000009',name:'TEST B'}]}/>);
    const input=screen.getByPlaceholderText('Quét QR hoặc nhập mã thẻ rồi Enter');fireEvent.change(input,{target:{value:'CARD-TEST'}});fireEvent.submit(input.closest('form')!);
    fireEvent.change(screen.getByRole('combobox'),{target:{value:'e3030000-0000-4000-8000-000000000009'}});
    await act(async()=>finish({data:h.member,error:null}));expect(screen.queryByDisplayValue('TEST Member')).toBeNull();h.lookupPending=null;
  });
});
