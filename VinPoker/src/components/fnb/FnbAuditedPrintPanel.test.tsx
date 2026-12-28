import '@/i18n';
import {FnbReceiptSheet} from './FnbReceiptSheet';
import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {FnbAuditedPrintPanel} from './FnbAuditedPrintPanel';
import type {PrintJob} from '@/lib/fnbPrintJobIntent';
const h=vi.hoisted(()=>({value:null as ReturnType<typeof import('@/hooks/useFnbPrintJobs').useFnbPrintJobs>|null}));
vi.mock('@/hooks/useFnbPrintJobs',()=>({useFnbPrintJobs:()=>h.value}));
const scope={actorId:'00000000-0000-4000-8000-000000000001',clubId:'00000000-0000-4000-8000-000000000002',orderId:'00000000-0000-4000-8000-000000000003',point:'counter',backend:'http://127.0.0.1:5620'};
const job:PrintJob={id:'job',clubId:scope.clubId,orderId:scope.orderId,point:'counter',requestId:'request',createdBy:scope.actorId,createdAt:'2026-12-06T00:00:00Z',originalJobId:null,copyNumbers:[1,2,3,4],configRevision:1,copies:[1,2,3,4].map(number=>({number,name:'FROZEN '+number,destination:'Bếp '+number,printer_label:'P'+number})),receipt:{clubId:scope.clubId,orderId:scope.orderId,clubName:'CLB TEST',reference:null,paidAt:'2026-12-06T00:00:00Z',tableLabel:null,customerName:'<img src=x onerror=bad()>',paymentMethod:'cash',complimentary:false,total:100000,items:[{id:'item',name:'Món TEST',quantity:1,unitPrice:100000}]}};
beforeEach(()=>{h.value={key:'scope',loading:false,verified:true,blocked:false,busy:false,accessDenied:false,error:null,history:[],current:null,pending:null,observation:null,start:vi.fn(async(draft,native)=>{const frozen={...job,id:draft.originalJobId?'reprint-job':job.id,originalJobId:draft.originalJobId,copyNumbers:draft.copyNumbers};h.value!.current={job:frozen,events:[]};await native(frozen);return true}),continuePrint:vi.fn(),recover:vi.fn(),reviewed:vi.fn(),observe:vi.fn(),select:vi.fn()};});
afterEach(()=>{cleanup();vi.restoreAllMocks()});
function popup(){const doc=document.implementation.createHTMLDocument();const win={document:doc,closed:false,opener:window,focus:vi.fn(),print:vi.fn(),close:vi.fn(()=>{win.closed=true})};const open=vi.spyOn(window,'open').mockReturnValue(win as unknown as Window);return{win,open};}
const mount=()=>render(<FnbAuditedPrintPanel scope={scope} config={{revision:1,copies:job.copies}}/>);
it('invokes native print only through the controller and renders escaped frozen job identity',async()=>{
 const {win,open}=popup();mount();const button=screen.getByRole('button',{name:'Tạo lượt in & in 4 liên'});fireEvent.click(button);fireEvent.click(button);await waitFor(()=>expect(win.print).toHaveBeenCalledOnce());expect(open).toHaveBeenCalledOnce();expect(h.value!.start).toHaveBeenCalledOnce();expect(win.document.querySelectorAll('.fnb-receipt-copy')).toHaveLength(4);expect(win.document.querySelector('img')).toBeNull();expect(win.document.body.textContent).toContain('FROZEN 3');expect(win.document.body.textContent).toContain('Mã lượt in: job');
});
it('a recovered create can continue but recovery never directly calls native print',async()=>{
 const {win}=popup();h.value!.current={job,events:[]};h.value!.history=[h.value!.current];h.value!.pending={stage:'created',intent:{...scope,requestId:'request',configRevision:1,copyNumbers:[1,2,3,4],originalJobId:null}};mount();fireEvent.click(screen.getByRole('button',{name:'Đối chiếu / gửi lại cùng mã'}));expect(h.value!.recover).toHaveBeenCalledOnce();expect(win.print).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Tiếp tục in job đã xác minh'})).toBeEnabled();
});
it('a grant without browser evidence cannot be resumed or reported as paper',()=>{
 h.value!.current={job,events:[{id:'event',requestId:'event-request',jobId:job.id,reportedBy:scope.actorId,type:'dispatch_authorized',copyNumber:0,reason:null,createdAt:'2026-12-06T00:01:00Z'}]};h.value!.history=[h.value!.current];h.value!.pending={stage:'claiming',intent:{...scope,requestId:'request',configRevision:1,copyNumbers:[1,2,3,4],originalJobId:null}};mount();expect(screen.getByRole('button',{name:'Tiếp tục in job đã xác minh'})).toBeDisabled();expect(screen.getByRole('button',{name:'Xác nhận liên 1 đã ra giấy'})).toBeDisabled();
});
it('a definite server rejection disables continuing the same request and leaves explicit review available',()=>{
 h.value!.error='fnbPrintJob.rejected';h.value!.current={job,events:[]};h.value!.pending={stage:'claiming',intent:{...scope,requestId:'request',configRevision:1,copyNumbers:[1,2,3,4],originalJobId:null}};mount();expect(screen.getByRole('button',{name:'Tiếp tục in job đã xác minh'})).toBeDisabled();expect(screen.getByRole('button',{name:'Đã đối chiếu, không tự gửi lại'})).toBeEnabled();
});
it('linked reprint uses original selected copy numbers and frozen config',async()=>{
 const {win}=popup();h.value!.current={job,events:[]};h.value!.history=[h.value!.current];mount();expect(screen.getByRole('button',{name:'In lại các liên đã chọn'})).toBeDisabled();for(const input of screen.getAllByRole('checkbox'))expect(input).not.toBeChecked();fireEvent.click(screen.getByRole('checkbox',{name:'In lại liên 3'}));fireEvent.click(screen.getByRole('button',{name:'In lại các liên đã chọn'}));await waitFor(()=>expect(win.print).toHaveBeenCalled());expect(vi.mocked(h.value!.start).mock.calls[0][0]).toEqual({configRevision:1,copyNumbers:[3],originalJobId:'job'});expect(win.document.querySelectorAll('.fnb-receipt-copy')).toHaveLength(1);expect(win.document.body.textContent).toContain('Liên 3/4 · FROZEN 3');expect(win.document.body.textContent).toContain('BẢN IN LẠI');expect(win.document.body.textContent).toContain('Mã lượt in gốc: job');
 const repeated = win.document.querySelector('thead [data-copy-id]')?.getAttribute('data-copy-id');
 expect(repeated?.split("\n")).toEqual([
   'Liên 3/4 · FROZEN 3', 'BẢN IN LẠI', 'Mã đơn ' + scope.orderId,
   'Mã lượt in: reprint-job', 'Mã lượt in gốc: job',
 ]);
});
it('per-copy confirmation and audit recovery do not open any popup',()=>{
 const {open}=popup();h.value!.current={job,events:[{id:'event',requestId:'event-request',jobId:job.id,reportedBy:scope.actorId,type:'browser_dialog_opened',copyNumber:0,reason:null,createdAt:'2026-12-06T00:01:00Z'}]};h.value!.history=[h.value!.current];mount();fireEvent.click(screen.getByRole('button',{name:'Xác nhận liên 1 đã ra giấy'}));expect(h.value!.observe).toHaveBeenCalledWith(h.value!.current,'paper_confirmed',1,null);fireEvent.click(screen.getByRole('button',{name:'Đối chiếu / gửi lại cùng mã'}));expect(open).not.toHaveBeenCalled();
});
it('unmount closes an empty popup and a retired callback cannot print',async()=>{
 const {win}=popup();let done!:(value:unknown)=>void;h.value!.start=vi.fn((_draft,native)=>new Promise<boolean>(resolve=>{done=()=>{void native(job).catch(()=>{});resolve(false)}}));const view=mount();fireEvent.click(screen.getByRole('button',{name:'Tạo lượt in & in 4 liên'}));view.unmount();await act(async()=>done(null));expect(win.close).toHaveBeenCalled();expect(win.print).not.toHaveBeenCalled();
});
it('describes each reprint choice from the original job after the outlet changes its printers',()=>{
 h.value!.current={job:{...job,id:'child',originalJobId:job.id,copyNumbers:[3]},events:[]};
 h.value!.history=[h.value!.current,{job,events:[]}];
 const copies=job.copies.slice(0,3).map(c=>({...c,name:'Mới',destination:'Quầy mới',printer_label:'NEW'}));
 render(<FnbAuditedPrintPanel scope={scope} config={{revision:2,copies}}/>);
 expect(screen.getAllByRole('checkbox')).toHaveLength(4);
 for(const n of [1,2,3,4]){
  const input=screen.getByRole('checkbox',{name:'In lại liên '+n});
  expect(input).toHaveAccessibleDescription('FROZEN '+n+' · Nơi nhận: Bếp '+n+' · Máy in dự kiến: P'+n);
 }
 expect(h.value!.start).not.toHaveBeenCalled();
});

it('keeps the last item with the total and payment method on every copy', () => {
  const items = Array.from({length: 5}, (_, i) => ({
    id: String(i), name: 'Món ' + (i + 1), quantity: 1, unitPrice: 20000,
  }));
  const {container} = render(<FnbReceiptSheet job={{...job, receipt: {...job.receipt, items}}} />);
  const copies = container.querySelectorAll('.fnb-receipt-copy');
  expect(copies).toHaveLength(4);
  for (const copy of copies) {
    const last = copy.querySelector('tbody:last-child');
    expect(last?.querySelectorAll('tr')).toHaveLength(2);
    expect(last?.firstElementChild).toHaveTextContent('Món 5');
    expect(last?.lastElementChild).toHaveTextContent('100.000');
    expect(last?.lastElementChild).toHaveTextContent('Đã thu tiền mặt');
    expect(copy.querySelectorAll('.fnb-receipt-total')).toHaveLength(1);
  }
});
