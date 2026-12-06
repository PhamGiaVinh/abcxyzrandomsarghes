import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({club:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>{const q={select:()=>q,eq:()=>q,maybeSingle:()=>f.club()};return q;}}}));
vi.mock('@/components/cashier/MemberCardPreview',()=>({default:()=> <p>front</p>}));
vi.mock('@/components/cashier/MemberCardBackPreview',()=>({default:()=> <p>back</p>}));
import ReceptionCardPrintPanel from './ReceptionCardPrintPanel';
const member='00000000-0000-4000-8000-000000000001';
const profile={club_id:'club',member_id:member,full_name:'TEST Guest',phone:null,cccd:null,member_card_id:'CARD',player_user_id:null,version:'a'.repeat(32)};
const receipt={id:crypto.randomUUID(),actor_id:crypto.randomUUID(),club_id:'club',request_id:crypto.randomUUID(),state:'print_requested' as const,reissue_code:'R-TEST',created_at:'2026-12-06T00:00:00Z',reason:'TEST',member:{id:member,club_id:'club',full_name:'TEST Guest',member_card_id:'CARD',player_user_id:null}};
beforeEach(()=>{localStorage.clear();f.club.mockResolvedValue({data:{id:'club',name:'TEST Club',cover_url:null,address:null},error:null});vi.stubGlobal('requestAnimationFrame',(fn:(n:number)=>void)=>window.setTimeout(()=>fn(0),0));});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('requires a click and two current reads before printing an existing guest receipt',async()=>{
 const read=vi.fn().mockResolvedValue(profile),print=vi.spyOn(window,'print').mockImplementation(()=>{});
 render(<ReceptionCardPrintPanel receipt={receipt} readCurrent={read} onCurrent={vi.fn()} onError={vi.fn()}/>);
 expect(read).not.toHaveBeenCalled();expect(print).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Xem và in thẻ đã lưu'}));await waitFor(()=>expect(print).toHaveBeenCalledTimes(1));expect(read).toHaveBeenCalledTimes(2);
});
it('does not dispatch when current membership changes during asset preparation',async()=>{
 const read=vi.fn().mockResolvedValueOnce(profile).mockResolvedValueOnce({...profile,member_card_id:'CHANGED'}),print=vi.spyOn(window,'print').mockImplementation(()=>{});
 render(<ReceptionCardPrintPanel receipt={receipt} readCurrent={read} onCurrent={vi.fn()} onError={vi.fn()}/>);fireEvent.click(screen.getByRole('button',{name:'Xem và in thẻ đã lưu'}));await screen.findByRole('alert');expect(print).not.toHaveBeenCalled();expect(read).toHaveBeenCalledTimes(2);
});
it('keeps only the most recently requested reception print surface when two guest flows are open',async()=>{
 const read=vi.fn().mockResolvedValue(profile),print=vi.spyOn(window,'print').mockImplementation(()=>{});
 render(<><ReceptionCardPrintPanel receipt={receipt} readCurrent={read} onCurrent={vi.fn()} onError={vi.fn()}/><ReceptionCardPrintPanel receipt={{...receipt,id:crypto.randomUUID()}} readCurrent={read} onCurrent={vi.fn()} onError={vi.fn()}/></>);
 const buttons=screen.getAllByRole('button',{name:'Xem và in thẻ đã lưu'});fireEvent.click(buttons[0]);await waitFor(()=>expect(print).toHaveBeenCalledTimes(1));fireEvent.click(buttons[1]);await waitFor(()=>expect(print).toHaveBeenCalledTimes(2));expect(document.querySelectorAll('.card-print-only')).toHaveLength(1);
});
