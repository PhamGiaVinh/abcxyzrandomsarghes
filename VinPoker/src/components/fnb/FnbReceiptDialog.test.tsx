import i18n from '@/i18n';
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {FnbReceiptDialog} from './FnbReceiptDialog';
const h=vi.hoisted(()=>({read:vi.fn(),rpc:vi.fn(),panel:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:h.rpc}}));
vi.mock('@/lib/fnbReceipt',()=>({readFnbReceipt:h.read}));
vi.mock('./FnbAuditedPrintPanel',()=>({FnbAuditedPrintPanel:(props:{scope:{actorId:string;point:string};config:{copies:{name:string}[]}|null})=>{h.panel(props);return <div data-testid="audit" data-actor={props.scope.actorId} data-point={props.scope.point}>{props.config?props.config.copies.map(c=>c.name).join(','):'blocked'}</div>}}));
beforeEach(()=>{h.read.mockReset();h.read.mockResolvedValue({orderId:'order',clubId:'club',items:[]});h.panel.mockReset();h.rpc.mockReset();h.rpc.mockImplementation(async(_name:string,args:{p_point:string;p_expected_actor:string})=>({data:{actor_id:args.p_expected_actor,club_id:'club',point:args.p_point,revision:1,can_configure:true,copies:['customerCopy','counterCopy','archiveCopy'].map((key,i)=>({number:i+1,name:i18n.t('fnbReceipt.'+key),destination:'Quầy',printer_label:null}))},error:null}));});
afterEach(()=>{cleanup();vi.restoreAllMocks()});
const mount=()=>render(<FnbReceiptDialog actorId="owner" clubId="club" orderId="order" onClose={()=>{}}/>);
it('passes verified shared configuration and actor/point to the audited panel, with no direct printing fallback',async()=>{
 const open=vi.spyOn(window,'open');mount();await waitFor(()=>expect(screen.getByTestId('audit')).toHaveTextContent('Khách'));expect(screen.getByTestId('audit')).toHaveAttribute('data-actor','owner');
 fireEvent.change(screen.getByLabelText('Số liên'),{target:{value:'4'}});expect(screen.getByTestId('audit')).toHaveTextContent('blocked');expect(open).not.toHaveBeenCalled();
});
it('a failed paid receipt read is retryable and cannot mount an audit writer',async()=>{
 h.read.mockRejectedValueOnce(Error('missing'));mount();await screen.findByRole('alert');expect(screen.queryByTestId('audit')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Tải lại hóa đơn'}));await screen.findByTestId('audit');
});
it('point selection remounts the audited scope using the confirmed loaded configuration',async()=>{
 mount();await screen.findByTestId('audit');fireEvent.change(screen.getByLabelText('Điểm bán'),{target:{value:'kitchen'}});fireEvent.click(screen.getByRole('button',{name:'Tải cấu hình điểm bán'}));await waitFor(()=>expect(screen.getByTestId('audit')).toHaveAttribute('data-point','kitchen'));await waitFor(()=>expect(screen.getByTestId('audit')).not.toHaveTextContent('blocked'));
});
it('default labels follow the selected language while audited printing owns its own copies',async()=>{
 await i18n.changeLanguage('en');try{mount();await waitFor(()=>expect(screen.getByTestId('audit')).toHaveTextContent('Customer'));expect(screen.getByLabelText(i18n.t('fnbReceipt.copyCount'))).toBeInTheDocument();}finally{cleanup();await i18n.changeLanguage('vi')}
});
it('shows the original amount and reads the separate credit only for a cancelled line',async()=>{
 h.read.mockResolvedValue({orderId:'order',clubId:'club',total:60000,items:[
   {id:'line',name:'Trà đào',cancelled:true},{id:'kept',name:'Cà phê'}]});
 const config=h.rpc.getMockImplementation()!;
 h.rpc.mockImplementation((name,args)=>name==='fnb_get_line_refund_due'
   ?Promise.resolve({data:{status:'refund_due',order_id:'order',line_id:'line',refund_due_vnd:30000,refund_id:'TEST-CREDIT'},error:null})
   :config(name,args));
 mount();
 expect(await screen.findByText('TEST-CREDIT')).toBeVisible();
 expect(screen.getByText(/Tổng gốc/)).toHaveTextContent(/60.000/);
 expect(screen.getByText(/Phải hoàn/)).toHaveTextContent(/30.000/);
 expect(screen.getByText(/Đã hủy.*Trà đào/)).toBeVisible();
 expect(h.rpc.mock.calls.filter(([name])=>name.includes('line'))).toEqual([['fnb_get_line_refund_due',{p_order_id:'order',p_line_id:'line'}]]);
});
