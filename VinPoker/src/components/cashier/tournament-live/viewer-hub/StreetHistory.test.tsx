import {render,fireEvent,screen,cleanup} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import {StreetHistory} from './ViewerActionTimeline';
afterEach(cleanup);
it('keeps the action id, amount and currently exposed streets separate',()=>{
 const seek=vi.fn();
 const {container}=render(<StreetHistory rows={[{actionId:'h:7',street:'preflop',seatNumber:7,playerName:'Nguyễn An',avatarUrl:null,actionType:'raise',amount:500}]}
 board={['Kh','Qd','As','','']} amount={n=>n+' chips'} seek={seek} current="h:7"/>);
 expect(container.querySelectorAll('section')).toHaveLength(4);
 expect(screen.getAllByText('Chưa mở')).toHaveLength(2);
 expect(screen.getByText('K♥ Q♦ A♠')).toBeTruthy();
 expect(screen.getByText('500 chips')).toBeTruthy();
 const row=screen.getByRole('button');
 expect(row.getAttribute('aria-current')).toBe('step');
 fireEvent.click(row);
 expect(seek).toHaveBeenCalledWith('h:7');
});
