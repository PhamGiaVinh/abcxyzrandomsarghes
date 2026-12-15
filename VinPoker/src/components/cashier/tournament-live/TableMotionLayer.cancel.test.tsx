import {render,screen,cleanup,act} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {TableMotionLayer} from './TableMotionLayer';
vi.mock('@/lib/pokerLiveSound',()=>({playPokerLiveSound:vi.fn()}));
const event={id:'a',handId:'hand-a',kind:'pot_award' as const,awards:[{potIndex:0,amount:100,winnerSeatNumbers:[1,2]}]};
const props={enabled:true,handKey:'hand-a',events:[event],seatPositions:{1:{l:10,t:50},2:{l:90,t:50}},potPosition:{l:50,t:50},aspectRatio:1.8};
beforeEach(()=>vi.useFakeTimers());
afterEach(()=>{cleanup();vi.useRealTimers();});
it('drops an active award when the table changes',()=>{
 const {rerender}=render(<TableMotionLayer {...props}/>);
 expect(screen.getByTestId('table-motion-layer')).toBeInTheDocument();
 rerender(<TableMotionLayer {...props} handKey="hand-b" events={[]}/>);
 act(()=>vi.runAllTimers());
 expect(screen.queryByTestId('table-motion-layer')).not.toBeInTheDocument();
});
it('pause cancels the current animation and resume does not replay its event',()=>{
 const {rerender}=render(<TableMotionLayer {...props}/>);
 rerender(<TableMotionLayer {...props} enabled={false}/>);
 expect(screen.queryByTestId('table-motion-layer')).not.toBeInTheDocument();
 rerender(<TableMotionLayer {...props}/>);
 expect(screen.queryByTestId('table-motion-layer')).not.toBeInTheDocument();
});
it('backgrounding removes the active award',()=>{
 render(<TableMotionLayer {...props}/>);
 const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
 act(()=>document.dispatchEvent(new Event('visibilitychange')));
 expect(screen.queryByTestId('table-motion-layer')).not.toBeInTheDocument();
 hidden.mockRestore();
});
