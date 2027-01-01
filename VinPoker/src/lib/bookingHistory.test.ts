import {expect,it} from 'vitest';
import {compareBookingRows,bookingWindow} from './bookingHistory';

it('orders microseconds before UUID even across equivalent timezone offsets',()=>{
 const a={id:'z',created_at:'2026-12-01T12:00:00.123004+07:00'};
 const b={id:'a',created_at:'2026-12-01T05:00:00.123005Z'};
 expect(compareBookingRows(a,b)).toBeLessThan(0);
 expect(compareBookingRows({...a,id:'b'},a)).toBeLessThan(0);
});

it('does not request a second page when the screen has changed',async()=>{
 let active=true;
 const row={id:'a',created_at:'2026-12-01T12:00:00Z'};
 let calls=0;
 const page=await bookingWindow(row,async()=>{
   calls++;active=false;
   return {rows:[{...row,id:'b'}],more:true};
 },()=>active);
 expect(page).toBeUndefined();
 expect(calls).toBe(1);
});
