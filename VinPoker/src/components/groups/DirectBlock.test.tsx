import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useDirectBlock } from './DirectBlock';
import { FEATURES } from '@/lib/featureFlags';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{directBlock:true}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(k:string)=>k})}));
function View({chat='room'}:{chat?:string}) {
  const {control,locked}=useDirectBlock('actor',chat,false);
  return <>{control}<button disabled={locked}>send</button></>;
}
beforeEach(()=>{rpc.mockReset(); Object.assign(FEATURES,{directBlock:true});});
const ok=(blocked:boolean,revision:number)=>({data:{blocked,revision},error:null});
it('leaves chat unchanged while disabled',()=>{
  Object.assign(FEATURES,{directBlock:false}); render(<View/>);
  expect(rpc).not.toHaveBeenCalled(); expect(screen.getByText('send')).toBeEnabled();
});
it('confirms before writing, passes revision and locks sends until explicit unblock',async()=>{
  rpc.mockResolvedValueOnce(ok(false,0)).mockResolvedValueOnce(ok(true,1)).mockResolvedValueOnce(ok(false,2));
  render(<View/>);
  fireEvent.click(await screen.findByText('directBlock.block'));
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('directBlock.confirm'));
  await waitFor(()=>expect(screen.getByText('send')).toBeDisabled());
  expect(rpc).toHaveBeenNthCalledWith(2,'set_direct_block_v1',{p_actor:'actor',p_chat:'room',p_blocked:true,p_revision:0});
  fireEvent.click(await screen.findByText('directBlock.unblock'));
  fireEvent.click(screen.getByText('directBlock.confirm'));
  await waitFor(()=>expect(screen.getByText('send')).toBeEnabled());
});
it('does not replay a stale change when the server rejects the revision',async()=>{
  rpc.mockResolvedValueOnce(ok(true,3)).mockResolvedValueOnce({error:{code:'PT409'}}).mockResolvedValueOnce(ok(true,5));
  render(<View/>);
  fireEvent.click(await screen.findByText('directBlock.unblock'));
  fireEvent.click(screen.getByText('directBlock.confirm'));
  fireEvent.click(await screen.findByText('directBlock.retry'));
  await screen.findByText('directBlock.unblock');
  expect(rpc.mock.calls.map(a=>a[0])).toEqual(['direct_block_v1','set_direct_block_v1','direct_block_v1']);
});
it('ignores the previous room response and rejects malformed states',async()=>{
  let resolve!:(data:unknown)=>void;
  rpc.mockImplementationOnce(()=>new Promise(done=>{resolve=done;})).mockResolvedValueOnce(ok(false,-1));
  const view=render(<View/>); view.rerender(<View chat="next"/>);
  await screen.findByText('directBlock.retry');
  await act(async()=>resolve(ok(false,0)));
  expect(screen.getByText('send')).toBeDisabled();
});
