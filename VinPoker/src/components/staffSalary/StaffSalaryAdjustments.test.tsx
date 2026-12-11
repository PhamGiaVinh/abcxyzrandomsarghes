import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {SalaryRow} from '@/lib/staffSalary/types';
const f=vi.hoisted(()=>({approve:vi.fn(),query:{} as any,session:{access_token:'TEST_OWNER'}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'owner'},session:f.session})}));
vi.mock('@/hooks/staffSalary/useSalaryAdjustments',()=>({useSalaryAdjustments:()=>f.query}));
import {StaffSalaryAdjustments} from './StaffSalaryAdjustments';
const base:SalaryRow={staffId:'staff',runId:'base',fullName:'Nhân viên TEST',department:'service',employmentType:'full_time',status:'paid',netVnd:5000000,grossVnd:5000000,manualBhxhVnd:0,manualTaxVnd:0};
const props={source:'live' as const,clubId:'club',year:2026,month:11,rows:[base],canApprove:true};
beforeEach(()=>{f.approve.mockReset();f.approve.mockResolvedValue({status:'approved'});f.query={data:{reviews:[],requests:[{id:'request',base_run_id:'base',staff_id:'staff',amount_vnd:200000,state:'pending'}]},isPaused:false,isError:false,isLoading:false,isFetching:false,approve:{isPending:false,mutateAsync:f.approve},refetch:vi.fn()};});
afterEach(cleanup);
it('shows a negative source review without offering deduction or approval',()=>{
 f.query.data.reviews=[{base_run_id:'base',staff_id:'staff',status:'needs_review',recorded_net_vnd:5200000,source_net_vnd:5100000,delta_vnd:-100000,gross_delta_vnd:-100000}];
 render(<StaffSalaryAdjustments {...props}/>);expect(screen.getByText('Nguồn công cần đối chiếu')).toBeVisible();
 expect(screen.getByText(/Nguồn hiện tại: 5.100.000/)).toBeVisible();expect(screen.getByText(/Chênh lệch nguồn: -100.000/)).toBeVisible();
 expect(screen.queryByRole('button',{name:'Xem và duyệt bổ sung'})).toBeNull();expect(f.approve).not.toHaveBeenCalled();
});
it('withholds a review linked to an unknown staff base',()=>{
 f.query.data.reviews=[{base_run_id:'other',staff_id:'staff',status:'needs_review',recorded_net_vnd:5200000,source_net_vnd:5100000,delta_vnd:-100000,gross_delta_vnd:-100000}];
 render(<StaffSalaryAdjustments {...props}/>);expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');
});
it('explains a gross-only reduction when net remains zero',()=>{
 f.query.data.requests=[];f.query.data.reviews=[{base_run_id:'base',staff_id:'staff',status:'needs_review',recorded_net_vnd:0,source_net_vnd:0,delta_vnd:0,gross_delta_vnd:-384}];
 render(<StaffSalaryAdjustments {...props} rows={[{...base,grossVnd:384,netVnd:0}]}/>);
 expect(screen.getByText(/Chênh lệch nguồn trước khấu trừ: -384/)).toBeVisible();
});
it('requires owner confirmation for the distinct pending amount and sends no money value',async()=>{
 render(<StaffSalaryAdjustments {...props}/>);
 expect(screen.getByText(/Đề nghị chưa phải khoản đã duyệt/)).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Xem và duyệt bổ sung'}));
 expect(screen.getByText(/Phiếu gốc: 5.000.000/)).toBeVisible();expect(screen.getByText(/Bổ sung: 200.000/)).toBeVisible();
 expect(f.approve).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Duyệt riêng khoản bổ sung'}));
 await waitFor(()=>expect(f.approve).toHaveBeenCalledExactlyOnceWith({requestId:'request',baseRunId:'base',staffId:'staff'}));
});
it('shows pending evidence to accountant without offering approval or payment',()=>{
 render(<StaffSalaryAdjustments {...props} canApprove={false}/>);
 expect(screen.getByText('Chờ chủ CLB duyệt · chưa ghi chi')).toBeVisible();expect(screen.queryByRole('button')).toBeNull();
});
it('refuses an unknown parent rather than displaying it as the selected staff payable',()=>{
 render(<StaffSalaryAdjustments {...props} rows={[]}/>);expect(screen.getByRole('alert')).toHaveTextContent('Chưa xác minh');
 expect(screen.queryByRole('button',{name:'Xem và duyệt bổ sung'})).toBeNull();
});
it('closes a captured confirmation when the selected club changes',()=>{
 const h=render(<StaffSalaryAdjustments {...props}/>);fireEvent.click(screen.getByRole('button',{name:'Xem và duyệt bổ sung'}));
 h.rerender(<StaffSalaryAdjustments {...props} clubId="other"/>);expect(screen.queryByRole('dialog')).toBeNull();expect(f.approve).not.toHaveBeenCalled();
});
