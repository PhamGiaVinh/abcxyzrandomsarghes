import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
const h=vi.hoisted(()=>({actor:'cashier',token:'TEST_ONLY',rpc:vi.fn()}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:h.actor},session:{access_token:h.token},loading:false})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(name:string,args:unknown)=>{const response=h.rpc(name,args);return {setHeader:()=>({abortSignal:()=>response})};}}}));
import MemberHandoffPanel from './MemberHandoffPanel';
const props={clubId:'club-a',memberId:'member-a'};
beforeEach(()=>{sessionStorage.clear();localStorage.clear();Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,_options:unknown,callback:(lock:unknown)=>unknown)=>callback({name:'TEST_LOCK'})}});h.actor='cashier';h.token='TEST_ONLY';h.rpc.mockReset();h.rpc.mockResolvedValue({data:{club_id:'club-a',member_id:'member-a',tasks:[],has_more:false,version:'a'.repeat(32),next_cursor:null},error:null});});
async function open(){fireEvent.click(screen.getByRole('button',{name:'Bàn giao ca'}));await screen.findByText('Chưa có việc bàn giao.');}
it('loads persisted customer handoff only after opening the panel',async()=>{render(<MemberHandoffPanel {...props}/>);expect(h.rpc).not.toHaveBeenCalled();await open();expect(h.rpc).toHaveBeenCalledWith('list_member_handoffs_v1',{p_club_id:'club-a',p_member_id:'member-a'});});
it('shows unavailable instead of an empty customer task list on read failure',async()=>{h.rpc.mockResolvedValue({data:null,error:{code:'503'}});render(<MemberHandoffPanel {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Bàn giao ca'}));await screen.findByRole('alert');expect(screen.queryByText('Chưa có việc bàn giao.')).toBeNull();});
it('does not show another customer returned by the backend',async()=>{h.rpc.mockResolvedValue({data:{club_id:'club-a',member_id:'member-b',tasks:[],has_more:false},error:null});render(<MemberHandoffPanel {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Bàn giao ca'}));await screen.findByRole('alert');expect(screen.queryByText('Chưa có việc bàn giao.')).toBeNull();});
it('hides a late task response after switching customer',async()=>{let finish!:(v:unknown)=>void;h.rpc.mockReturnValue(new Promise(r=>finish=r));const v=render(<MemberHandoffPanel {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Bàn giao ca'}));v.rerender(<MemberHandoffPanel {...props} memberId='member-b'/>);await act(async()=>finish({data:{club_id:'club-a',member_id:'member-a',tasks:[{note:'OLD PRIVATE NOTE'}]},error:null}));expect(screen.queryByText('OLD PRIVATE NOTE')).toBeNull();});
it('blocks a write when intent storage cannot be verified',async()=>{render(<MemberHandoffPanel {...props}/>);await open();fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST note'}});fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST next shift'}});const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('TEST storage unavailable')});fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));await screen.findByRole('alert');expect(h.rpc.mock.calls.some(([name])=>name==='create_member_handoff_v1')).toBe(false);spy.mockRestore();});
it('retains the exact request for an explicit retry after lost acknowledgement',async()=>{render(<MemberHandoffPanel {...props}/>);await open();h.rpc.mockRejectedValueOnce(Error('TEST lost ACK'));fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST original note'}});fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST next shift'}});fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));await screen.findByRole('button',{name:'Gửi lại cùng yêu cầu'});const first=h.rpc.mock.calls.find(([name])=>name==='create_member_handoff_v1')!;h.rpc.mockRejectedValueOnce(Error('TEST lost ACK again'));fireEvent.click(screen.getByRole('button',{name:'Gửi lại cùng yêu cầu'}));await waitFor(()=>expect(h.rpc.mock.calls.filter(([name])=>name==='create_member_handoff_v1')).toHaveLength(2));expect(h.rpc.mock.calls.at(-1)).toEqual(first);});
it('restores the original request after remount without sending it automatically',async()=>{
 const intent={actor:'cashier',club:'club-a',member:'member-a',name:'create_member_handoff_v1',args:{p_club_id:'club-a',p_member_id:'member-a',p_request_id:'ORIGINAL_TEST_REQUEST',p_note:'TEST note',p_priority:'normal',p_target_shift:'TEST next shift'}};
 sessionStorage.setItem(JSON.stringify(['vinpoker-member-handoff-v1','cashier','club-a','member-a']),JSON.stringify(intent));render(<MemberHandoffPanel {...props}/>);await open();
 expect(screen.getByRole('button',{name:'Lưu bàn giao'})).toBeDisabled();expect(h.rpc.mock.calls.every(([name])=>name==='list_member_handoffs_v1')).toBe(true);
 h.rpc.mockResolvedValueOnce({data:null,error:null});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'}));await screen.findByRole('alert');
 expect(h.rpc).toHaveBeenLastCalledWith('get_member_handoff_request_v1',{p_club_id:'club-a',p_member_id:'member-a',p_request_id:'ORIGINAL_TEST_REQUEST'});expect(screen.getByRole('button',{name:'Gửi lại cùng yêu cầu'})).toBeEnabled();
});
it('unlocks a known rejected revision conflict after refreshing current state',async()=>{
 render(<MemberHandoffPanel {...props}/>);await open();h.rpc.mockResolvedValueOnce({data:null,error:{code:'PT409'}});
 fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST note'}});fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST shift'}});fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));
 await screen.findByText('Việc đã thay đổi. Hãy kiểm tra trạng thái mới trước khi thao tác tiếp.');expect(screen.queryByRole('button',{name:'Gửi lại cùng yêu cầu'})).toBeNull();expect(sessionStorage.length).toBe(0);
});
it('rejects a stored request whose payload belongs to another customer',async()=>{
 sessionStorage.setItem(JSON.stringify(['vinpoker-member-handoff-v1','cashier','club-a','member-a']),JSON.stringify({actor:'cashier',club:'club-a',member:'member-a',name:'create_member_handoff_v1',args:{p_club_id:'club-a',p_member_id:'member-b',p_request_id:'TEST'}}));
 render(<MemberHandoffPanel {...props}/>);await open();expect(screen.getByRole('button',{name:'Lưu bàn giao'})).toBeDisabled();expect(h.rpc.mock.calls.every(([name])=>name==='list_member_handoffs_v1')).toBe(true);
});
it('preserves the unknown request when the originating tab session is closed',async()=>{
 const v=render(<MemberHandoffPanel {...props}/>);await open();h.rpc.mockRejectedValueOnce(Error('TEST lost ACK'));
 fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST closed tab note'}});fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST next shift'}});fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));await screen.findByRole('button',{name:'Gửi lại cùng yêu cầu'});
 const original=h.rpc.mock.calls.find(([name])=>name==='create_member_handoff_v1')![1];v.unmount();sessionStorage.clear();render(<MemberHandoffPanel {...props}/>);await open();
 expect(screen.getByRole('button',{name:'Lưu bàn giao'})).toBeDisabled();expect(screen.getByRole('button',{name:'Kiểm tra kết quả'})).toBeEnabled();
 h.rpc.mockResolvedValueOnce({data:null,error:null});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'}));await screen.findByRole('alert');expect(h.rpc).toHaveBeenLastCalledWith('get_member_handoff_request_v1',{p_club_id:'club-a',p_member_id:'member-a',p_request_id:original.p_request_id});
 expect(h.rpc.mock.calls.filter(([name])=>name==='create_member_handoff_v1')).toHaveLength(1);
});
it('cannot overwrite an unknown request already journaled by another tab',async()=>{
 render(<MemberHandoffPanel {...props}/>);await open();
 const intent={actor:'cashier',club:'club-a',member:'member-a',name:'create_member_handoff_v1',args:{p_club_id:'club-a',p_member_id:'member-a',p_request_id:'OTHER_TAB_ORIGINAL',p_note:'TEST other tab note',p_priority:'normal',p_target_shift:'TEST shift'}};
 const key=JSON.stringify(['vinpoker-member-handoff-v1','cashier','club-a','member-a']);localStorage.setItem(key,JSON.stringify(intent));
 fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST new note'}});fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST shift'}});fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));
 await screen.findByRole('alert');expect(localStorage.getItem(key)).toBe(JSON.stringify(intent));expect(h.rpc.mock.calls.some(([name])=>name==='create_member_handoff_v1')).toBe(false);
});
it('does not send a new operation when another tab owns the request lock',async()=>{
 render(<MemberHandoffPanel {...props}/>);await open();Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,_options:unknown,callback:(lock:unknown)=>unknown)=>callback(null)}});
 fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST note'}});fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST shift'}});fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));
 await screen.findByRole('alert');expect(h.rpc.mock.calls.some(([name])=>name==='create_member_handoff_v1')).toBe(false);expect(localStorage.length).toBe(0);
});
const row=(id:number)=>({id:'task-'+id,club_id:'club-a',member_id:'member-a',created_by:'cashier',note:'PAGE NOTE '+id,priority:'normal',target_shift:'TEST shift',status:'open',assigned_to:null,revision:1});
const cursor={club_id:'club-a',member_id:'member-a',version:'a'.repeat(32),offset:100};
async function firstPage(){h.rpc.mockResolvedValueOnce({data:{club_id:'club-a',member_id:'member-a',tasks:Array.from({length:100},(_,i)=>row(i)),has_more:true,version:cursor.version,next_cursor:cursor},error:null});render(<MemberHandoffPanel {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Bàn giao ca'}));await screen.findByText('PAGE NOTE 0');}
it('appends a scope-checked final page with the server cursor',async()=>{
 await firstPage();h.rpc.mockResolvedValueOnce({data:{club_id:'club-a',member_id:'member-a',tasks:[row(100)],has_more:false,version:cursor.version,next_cursor:null},error:null});fireEvent.click(screen.getByRole('button',{name:'Tải thêm việc'}));await screen.findByText('PAGE NOTE 100');expect(screen.getByText('PAGE NOTE 0')).toBeInTheDocument();expect(h.rpc).toHaveBeenLastCalledWith('list_member_handoffs_v1',{p_club_id:'club-a',p_member_id:'member-a',p_cursor:cursor});expect(screen.queryByRole('button',{name:'Tải thêm việc'})).toBeNull();
});
it('clears the incomplete list when its version changed before the next page',async()=>{
 await firstPage();h.rpc.mockResolvedValueOnce({data:null,error:{code:'PT409'}});fireEvent.click(screen.getByRole('button',{name:'Tải thêm việc'}));await screen.findByRole('alert');expect(screen.queryByText('PAGE NOTE 0')).toBeNull();expect(screen.queryByRole('button',{name:'Tải thêm việc'})).toBeNull();
});
it('rejects a repeated task on the next page instead of silently merging it',async()=>{
 await firstPage();h.rpc.mockResolvedValueOnce({data:{club_id:'club-a',member_id:'member-a',tasks:[row(0)],has_more:false,version:cursor.version,next_cursor:null},error:null});fireEvent.click(screen.getByRole('button',{name:'Tải thêm việc'}));await screen.findByRole('alert');expect(screen.queryByText('PAGE NOTE 0')).toBeNull();
});

const registrationProps={clubId:'club-a',buyinIntentId:'intent-a'};
const registrationList={club_id:'club-a',buyin_intent_id:'intent-a',tasks:[],has_more:false,version:'a'.repeat(32),next_cursor:null};
async function openRegistration(){fireEvent.click(screen.getByRole('button',{name:'Bàn giao đăng ký'}));await screen.findByText('Chưa có việc bàn giao.');}
it('loads registration work by its original intent without using a member identity',async()=>{
 h.rpc.mockResolvedValue({data:registrationList,error:null});render(<MemberHandoffPanel {...registrationProps}/>);await openRegistration();
 expect(h.rpc).toHaveBeenCalledWith('list_registration_handoffs_v1',{p_club_id:'club-a',p_buyin_intent_id:'intent-a'});
 expect(h.rpc.mock.calls.some(([name])=>name==='list_member_handoffs_v1')).toBe(false);
});
it('recovers a registration request from its own durable journal without another create',async()=>{
 h.rpc.mockResolvedValue({data:registrationList,error:null});const view=render(<MemberHandoffPanel {...registrationProps}/>);await openRegistration();
 h.rpc.mockRejectedValueOnce(Error('TEST lost registration ACK'));
 fireEvent.change(screen.getByLabelText('Việc cần bàn giao'),{target:{value:'TEST registration note'}});
 fireEvent.change(screen.getByLabelText('Ca nhận việc'),{target:{value:'TEST later shift'}});
 fireEvent.click(screen.getByRole('button',{name:'Lưu bàn giao'}));await screen.findByRole('button',{name:'Kiểm tra kết quả'});
 const command=h.rpc.mock.calls.find(([name])=>name==='create_registration_handoff_v1')![1];
 expect(command.p_buyin_intent_id).toBe('intent-a');expect(command).not.toHaveProperty('p_member_id');
 const key=JSON.stringify(['vinpoker-registration-handoff-v1','cashier','club-a','intent-a']);expect(localStorage.getItem(key)).not.toBeNull();
 view.unmount();sessionStorage.clear();render(<MemberHandoffPanel {...registrationProps}/>);await openRegistration();
 h.rpc.mockResolvedValueOnce({data:null,error:null});fireEvent.click(screen.getByRole('button',{name:'Kiểm tra kết quả'}));await screen.findByRole('alert');
 expect(h.rpc).toHaveBeenLastCalledWith('get_registration_handoff_request_v1',{p_club_id:'club-a',p_buyin_intent_id:'intent-a',p_request_id:command.p_request_id});
 expect(h.rpc.mock.calls.filter(([name])=>name==='create_registration_handoff_v1')).toHaveLength(1);
});
it.each([
 ['different intent',{...row(1),member_id:null,buyin_intent_id:'intent-b'}],
 ['mixed member and intent',{...row(1),buyin_intent_id:'intent-a'}],
])('rejects registration tasks with %s',async(_label,task)=>{
 h.rpc.mockResolvedValue({data:{...registrationList,tasks:[task]},error:null});render(<MemberHandoffPanel {...registrationProps}/>);
 fireEvent.click(screen.getByRole('button',{name:'Bàn giao đăng ký'}));await screen.findByRole('alert');expect(screen.queryByText('PAGE NOTE 1')).toBeNull();
});
it('evicts the parent registration result when current handoff authority is denied',async()=>{
 const unavailable=vi.fn();h.rpc.mockResolvedValue({data:null,error:{code:'42501'}});
 render(<MemberHandoffPanel {...registrationProps} onUnavailable={unavailable}/>);
 fireEvent.click(screen.getByRole('button',{name:'Bàn giao đăng ký'}));await screen.findByRole('alert');expect(unavailable).toHaveBeenCalledOnce();
});
