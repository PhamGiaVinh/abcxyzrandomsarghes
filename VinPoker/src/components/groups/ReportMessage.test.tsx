import {act,fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {ReportMessage} from './ReportMessage';
import {FEATURES} from '@/lib/featureFlags';

const rpc=vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/lib/featureFlags',()=>({FEATURES:{chatReports:true}}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
const props={actor:'a',sender:'b',space:'dm' as const,thread:'room',message:'msg'};
beforeEach(()=>{rpc.mockReset();Object.assign(FEATURES,{chatReports:true})});
it.each([{sender:'a'},{deleted:true},{pending:true},{thread:undefined}])('omits unavailable targets %j',change=>{
 render(<ReportMessage {...props} {...change}/>);
 expect(screen.queryByRole('button')).toBeNull();
});
it('has no control when disabled',()=>{
 Object.assign(FEATURES,{chatReports:false});
 render(<ReportMessage {...props}/>);
 expect(screen.queryByRole('button')).toBeNull();
});
it.each(['dm','group'] as const)('submits only the confirmed %s reference once',async space=>{
 let finish!:(v:unknown)=>void;
 rpc.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
 render(<ReportMessage {...props} space={space}/>);
 fireEvent.click(screen.getByRole('button',{name:'chatReport.title'}));
 const submit=screen.getByText('chatReport.submit');
 expect(submit).toBeDisabled();
 fireEvent.click(screen.getByLabelText('chatReport.privacy'));
 expect(rpc).not.toHaveBeenCalled();
 fireEvent.click(submit);fireEvent.click(submit);
 expect(rpc).toHaveBeenCalledTimes(1);
 expect(rpc).toHaveBeenCalledWith('report_chat_message_v1',{p_actor:'a',p_space:space,p_thread:'room',p_message:'msg',p_reason:'privacy'});
 await act(async()=>finish({data:'received'}));
 expect(screen.getByText('chatReport.received')).toBeVisible();
});
it('closes a report on scope change',async()=>{
 const view=render(<ReportMessage {...props}/>);
 fireEvent.click(screen.getByRole('button'));
 expect(screen.getByRole('dialog')).toBeInTheDocument();
 view.rerender(<ReportMessage {...props} actor="another"/>);
 expect(screen.queryByText('chatReport.submit')).toBeNull();
 expect(rpc).not.toHaveBeenCalled();
});
it('shows an ambiguous failure and handles a manual replay without changing the reason',async()=>{
 rpc.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({data:'already_reported'});
 render(<ReportMessage {...props}/>);
 fireEvent.click(screen.getByRole('button'));
 fireEvent.click(screen.getByLabelText('chatReport.spam'));
 fireEvent.click(screen.getByText('chatReport.submit'));
 expect(await screen.findByRole('alert')).toHaveTextContent('chatReport.failed');
 expect(screen.getByLabelText('chatReport.spam')).toBeDisabled();
 fireEvent.click(screen.getByText('chatReport.submit'));
 expect(await screen.findByText('chatReport.already_reported')).toBeVisible();
 expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
});
