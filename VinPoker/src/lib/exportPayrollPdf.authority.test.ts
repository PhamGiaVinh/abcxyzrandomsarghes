import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {DealerPayrollRow} from '@/hooks/useDealerPayroll';
const h=vi.hoisted(()=>({capture:vi.fn(),save:vi.fn()}));
vi.mock('html2canvas',()=>({default:h.capture}));
vi.mock('jspdf',()=>({jsPDF:class {internal={pageSize:{getWidth:()=>210,getHeight:()=>297}};addImage=vi.fn();addPage=vi.fn();save=h.save;}}));
import {exportPayrollPdf} from './exportPayrollPdf';
const row={dealer_id:'dealer',full_name:'TEST',employment_type:'full_time',total_shifts:25,total_hours:200,gross_pay_vnd:5000000,net_pay_vnd:5000000} as DealerPayrollRow;
describe('payroll PDF delivery authority',()=>{
 beforeEach(()=>{vi.clearAllMocks();h.capture.mockResolvedValue({width:800,height:200,toDataURL:()=> 'data:image/png;base64,TEST'});});
 it('checks authority after rendering and prevents both download and print on denial',async()=>{
  let finish!:(value:unknown)=>void;h.capture.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const open=vi.spyOn(window,'open').mockReturnValue(null),authorize=vi.fn().mockResolvedValue(false);
  const pending=exportPayrollPdf([row],'TEST A','10/2026','dealer',{authorize,isCurrent:()=>true});
  await vi.waitFor(()=>expect(h.capture).toHaveBeenCalled());expect(authorize).not.toHaveBeenCalled();
  finish({width:800,height:200,toDataURL:()=> 'data:image/png;base64,TEST'});expect(await pending).toBe(false);
  expect(h.save).not.toHaveBeenCalled();expect(open).not.toHaveBeenCalled();expect(document.querySelectorAll('body > div')).toHaveLength(0);open.mockRestore();
 });
 it('does not use an allowed old-context response after context replacement',async()=>{
  const authorize=vi.fn().mockResolvedValue(true);expect(await exportPayrollPdf([row],'TEST','10/2026','dealer',{authorize,isCurrent:()=>false})).toBe(false);expect(h.save).not.toHaveBeenCalled();
 });
 it('delivers a PDF only when current authority and context both remain valid',async()=>{
  expect(await exportPayrollPdf([row],'TEST','10/2026','dealer',{authorize:async()=>true,isCurrent:()=>true})).toBe(true);expect(h.save).toHaveBeenCalledTimes(1);
 });
 it('gates the missing-renderer print fallback instead of bypassing denial',async()=>{
  h.capture.mockRejectedValue(Error('LOCAL renderer unavailable'));const open=vi.spyOn(window,'open').mockReturnValue(null);
  expect(await exportPayrollPdf([row],'TEST','10/2026','dealer',{authorize:async()=>false,isCurrent:()=>true})).toBe(false);expect(open).not.toHaveBeenCalled();open.mockRestore();
 });
});
