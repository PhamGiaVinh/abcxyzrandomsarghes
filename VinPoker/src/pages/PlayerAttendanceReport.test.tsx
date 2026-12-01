import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({load:vi.fn(),resolve:vi.fn(),auth:{user:{id:'38400000-0000-4000-8000-000000000001'},session:null}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>m.auth}));
vi.mock('@/lib/playerCrm',async()=>({...await vi.importActual('@/lib/playerCrm'),loadPlayerCrm:m.load,resolveCrmMerge:m.resolve}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:vi.fn()}}));
import PlayerAttendanceReport from './PlayerAttendanceReport';
const club='38400000-0000-4000-8000-000000000002';
const people=['A','B'].map((name,i)=>({person_key:`member:38400000-0000-4000-8000-00000000000${i+3}`,display_name:name,identity_hash:String(i).repeat(32),aliases:[{key:`member:38400000-0000-4000-8000-00000000000${i+3}`,name}],registered_count:2,played_entries:2,played_flights:1,played_parents:1,unconfirmed_entries:0}));
const report={club_id:club,clubs:[{id:club,name:'CRM TEST'}],as_of:'2026-12-01T17:00:00Z',totals:{played_people:2,played_entries:4,played_flights:2,played_parents:1,registered_count:7,unconfirmed_entries:1},people,total_count:2,merges:[]};
const ui=()=> <MemoryRouter initialEntries={[`/?club=${club}`]}><PlayerAttendanceReport/></MemoryRouter>;
beforeEach(()=>{localStorage.clear();m.load.mockReset().mockResolvedValue(report);m.resolve.mockReset();m.auth.user={id:'38400000-0000-4000-8000-000000000001'};Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:string,fn:()=>unknown)=>fn()}});});
describe('Owner CRM attendance screen',()=>{
 it('shows explicit Floor arrival semantics and server totals separately from missing proof',async()=>{render(ui());await screen.findByText('Tổng tham dự trong CLB');expect(screen.getByText(/ngay khi Floor xác nhận/)).toBeInTheDocument();expect(screen.getByText(/chưa có xác nhận nhận ghế/)).toBeInTheDocument();expect(m.resolve).not.toHaveBeenCalled();});
 it('requires confirmation, saves before dispatch and recovers a lost response with the same UUID',async()=>{
  m.resolve.mockImplementationOnce(async(intent)=>{expect(localStorage.getItem(`vp:player-crm-merge:v1:${intent.actorId}:${club}`)).toContain(intent.requestId);throw Error('lost response');}).mockResolvedValue({status:'merged',mergeId:'proof'});
  render(ui());await screen.findByText('Tổng tham dự trong CLB');
  fireEvent.change(screen.getByLabelText('Hồ sơ cần gộp'),{target:{value:people[0].person_key}});fireEvent.change(screen.getByLabelText('Hồ sơ giữ tên hiển thị'),{target:{value:people[1].person_key}});
  fireEvent.change(screen.getByLabelText('Lý do gộp hồ sơ'),{target:{value:'Đã xác minh cùng một người'}});
  expect(screen.getByRole('button',{name:'Gộp hai hồ sơ'})).toBeDisabled();fireEvent.click(screen.getByLabelText(/Tôi đã xác minh/));fireEvent.click(screen.getByRole('button',{name:'Gộp hai hồ sơ'}));
  await screen.findByText(/Chưa xác minh được kết quả/);expect(m.resolve).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button',{name:'Kiểm tra yêu cầu gộp đang chờ'}));await waitFor(()=>expect(m.resolve).toHaveBeenCalledTimes(2));expect(m.resolve.mock.calls[1][0]).toEqual(m.resolve.mock.calls[0][0]);expect(m.resolve.mock.calls[1][1]).toBe('read');await screen.findByText(/Đã gộp hồ sơ/);
 });
 it('hides data immediately after actor changes and never mutates on mount',async()=>{const v=render(ui());await screen.findByText('Tổng tham dự trong CLB');m.auth.user={id:'38400000-0000-4000-8000-000000000009'};m.load.mockImplementation(()=>new Promise(()=>{}));v.rerender(ui());expect(screen.queryByText('Tổng tham dự trong CLB')).not.toBeInTheDocument();expect(m.resolve).not.toHaveBeenCalled();});
 it('clears private data when a current-authority read is denied',async()=>{render(ui());await screen.findByText('Tổng tham dự trong CLB');m.load.mockRejectedValue(Error('denied'));fireEvent.click(screen.getByRole('button',{name:'Tải lại tham dự'}));await screen.findByRole('alert');expect(screen.queryByText('Tổng tham dự trong CLB')).not.toBeInTheDocument();expect(m.resolve).not.toHaveBeenCalled();});
});
