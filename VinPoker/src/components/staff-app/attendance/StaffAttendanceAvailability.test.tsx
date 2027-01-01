import { onlineManager } from "@tanstack/react-query";
import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({active:true,paused:false,rows:[] as {id:string;status:string;checkInTime:string;checkOutTime?:string;totalWorkedMinutesToday:number|null}[],loading:false,error:true,fetching:false,retry:vi.fn(),checkIn:vi.fn()}));
vi.mock('@/hooks/staff/useStaffLink',()=>({useStaffLink:()=>({staff:{staffId:'staff',fullName:'TEST staff',department:'service',status:f.active?'active':'inactive',clubName:'TEST'},isStaff:true,loading:false})}));
vi.mock('@/hooks/staff/useStaffAttendance',()=>({useStaffAttendance:()=>({isPaused:f.paused,rows:f.rows,openAttendance:f.rows.find(r=>r.status==='checked_in')??null,isLoading:f.loading,isError:f.error,scopeError:null,isFetching:f.fetching,refetch:f.retry})}));
vi.mock('@/hooks/staff/useStaffAttendanceActions',()=>({useStaffAttendanceActions:()=>({checkIn:{mutate:f.checkIn},checkOut:{mutate:vi.fn()},isPending:false})}));
vi.mock('@/components/staff-app/StaffNotLinkedScreen',()=>({StaffNotLinkedScreen:()=> <p>TEST not linked</p>}));
import {StaffAttendanceScreen} from './StaffAttendanceScreen';
import {StaffHomeScreen} from '../home/StaffHomeScreen';
beforeEach(()=>{vi.clearAllMocks();f.active=true;f.paused=false;f.rows=[];f.loading=false;f.error=true;f.fetching=false;f.retry.mockResolvedValue(undefined);});
describe('staff attendance availability',()=>{
 it('does not show failed attendance as an empty history',()=>{
  render(<StaffAttendanceScreen/>);expect(screen.getByRole('alert')).toHaveTextContent('Không xác minh');
  expect(screen.queryByText('Chưa có dòng chấm công nào.')).not.toBeInTheDocument();
 });
 it('does not offer check-in after an attendance read error',()=>{
  render(<StaffHomeScreen/>);expect(screen.getByRole('alert')).toHaveTextContent('Không xác minh');
  expect(screen.queryByRole('button',{name:'Check-in'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Thử lại'}));expect(f.retry).toHaveBeenCalledTimes(1);expect(f.checkIn).not.toHaveBeenCalled();
 });
 it('does not offer check-in before the initial attendance read finishes',()=>{
  f.error=false;f.loading=true;render(<StaffHomeScreen/>);
  expect(screen.queryByRole('button',{name:'Check-in'})).not.toBeInTheDocument();
 });
 it('keeps check-in available after an explicit empty successful read',()=>{
  f.error=false;render(<StaffHomeScreen/>);expect(screen.getByRole('button',{name:'Check-in'})).toBeEnabled();
 });
 it('holds operational controls while refreshing last-good attendance',()=>{
  f.error=false;f.fetching=true;render(<StaffHomeScreen/>);
  const button=screen.getByRole('button',{name:'Đang xác minh ca…'});expect(button).toBeDisabled();
  fireEvent.click(button);expect(f.checkIn).not.toHaveBeenCalled();
 });
});

describe("verified staff hours", () => {
  const row = {id:"record",status:"checked_out",checkInTime:"2026-12-29T13:00:00Z",
    checkOutTime:"2026-12-29T18:30:00Z",totalWorkedMinutesToday:null};
  it("preserves a missing total and distinguishes a real zero", () => {
    f.error=false; f.rows=[row];
    const view=render(<StaffHomeScreen/>);
    expect(screen.getByText("Đang tính")).toBeVisible();
    f.rows=[{...row,totalWorkedMinutesToday:0}];
    view.rerender(<StaffHomeScreen/>);
    expect(screen.getByText("0 phút")).toBeVisible();
  });
  it("states the scope of the latest 30 records", () => {
    f.error=false; f.rows=Array.from({length:30},(_,i)=>({...row,id:String(i)}));
    render(<StaffHomeScreen/>);
    expect(screen.getByText("30 bản ghi gần nhất")).toBeVisible();
  });
  it("marks a checkout on the next local day", () => {
    f.error=false; f.rows=[row];
    render(<StaffAttendanceScreen/>);
    expect(screen.getByText(/01:30.*30[-\/]12/)).toBeVisible();
    expect(screen.getByText("Đang tính")).toBeVisible();
  });
  it.each([StaffHomeScreen, StaffAttendanceScreen])("withholds paused reads", Screen => {
    f.error=false; f.paused=true; f.rows=[row];
    render(<Screen/>);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("button",{name:/Check-in|Check-out/})).toBeNull();
    expect(screen.queryByText(/20:00/)).toBeNull();
  });
  it("blocks a cached empty read while disconnected", () => {
    f.error=false;
    onlineManager.setOnline(false);
    try {
      const view=render(<StaffHomeScreen/>);
      expect(screen.getByRole("alert")).toHaveTextContent("Mất kết nối");
      expect(screen.queryByRole("button",{name:"Check-in"})).toBeNull();
      view.unmount();
    } finally { onlineManager.setOnline(true); }
  });
  it("allows only an existing checkout when inactive", () => {
    f.error=false; f.active=false;
    const view=render(<StaffHomeScreen/>);
    expect(screen.queryByRole("button",{name:"Check-in"})).toBeNull();
    f.rows=[{...row,status:"checked_in",checkOutTime:undefined}];
    view.rerender(<StaffHomeScreen/>);
    expect(screen.getByText("Giờ vào ca")).toBeVisible();
    expect(screen.getByRole("button",{name:"Check-out"})).toBeEnabled();
  });
});
