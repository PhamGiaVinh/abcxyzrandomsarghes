import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {LotusMiniTable} from './LotusMiniTable';
import type {PublicTableSnapshot} from '@/components/cashier/tournament-live/viewer-hub/publicSnapshotTypes';
const table:PublicTableSnapshot={tableId:'t',tableSessionId:'s',name:'TEST',handId:null,handNumber:null,
 buttonSeat:null,street:null,board:null,pot:null,smallBlind:100,bigBlind:200,players:[],trackerState:'waiting'};
describe('Lotus thumbnail',()=>{
 it('keeps live hole-card backs and the public action status',()=>{
  const player={entryId:'e',playerId:'p',entryNumber:1,seatNumber:1,name:'Player',avatarUrl:null,stack:1000,holeCards:[],isFolded:false,isAllIn:true};
  const html=renderToStaticMarkup(<LotusMiniTable table={{...table,trackerState:'live',players:[player]}}/>);
  expect(html.match(/class="lotus-card-back"/g)).toHaveLength(2);
  expect(html).toContain('data-action="all_in"');
 });
 it('does not invent private cards for a completed snapshot',()=>{
  const player={entryId:'e',playerId:'p',entryNumber:1,seatNumber:1,name:'Player',avatarUrl:null,stack:null,holeCards:[],isFolded:false};
  const html=renderToStaticMarkup(<LotusMiniTable table={{...table,trackerState:'last_completed',bigBlind:null,players:[player]}}/>);
  expect(html).not.toContain('class="lotus-card-back"');
  expect(html).toContain('>—<');
 });
 it('keeps the public waiting state and hides an unknown dealer',()=>{
  const html=renderToStaticMarkup(<LotusMiniTable table={table}/>);
  expect(html).toContain('Đang chờ ván bài');
  expect(html).not.toContain('Nút dealer');
 });
 it('shows exactly one dealer marker even at an empty physical seat',()=>{
  const html=renderToStaticMarkup(<LotusMiniTable table={{...table,handId:'hand',handNumber:1,buttonSeat:9}}/>);
  expect(html.match(/Nút dealer, ghế 9/g)).toHaveLength(1);
 });
 it('keeps tournament colors out of the Lotus surface and preserves its logo',()=>{
  const html=renderToStaticMarkup(<LotusMiniTable table={table} appearance={{feltColor:'#143d32',railColor:'#a68b4c',logoUrl:'/club-logo.webp'}}/>);
  expect(html).toContain('data-skin="lotus"');
  expect(html).toContain('/club-logo.webp');
  expect(html).toContain('>Variance</span>');
  expect(html).not.toContain('--table-felt');
 });
});
