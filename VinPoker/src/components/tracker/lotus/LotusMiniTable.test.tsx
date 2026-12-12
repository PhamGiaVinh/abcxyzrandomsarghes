import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {LotusMiniTable} from './LotusMiniTable';
import type {PublicTableSnapshot} from '@/components/cashier/tournament-live/viewer-hub/publicSnapshotTypes';
const table:PublicTableSnapshot={tableId:'t',tableSessionId:'s',name:'TEST',handId:null,handNumber:null,
 buttonSeat:null,street:null,board:null,pot:null,smallBlind:100,bigBlind:200,players:[],trackerState:'waiting'};
describe('Lotus thumbnail',()=>{
 it('keeps the public waiting state and hides an unknown dealer',()=>{
  const html=renderToStaticMarkup(<LotusMiniTable table={table}/>);
  expect(html).toContain('Đang chờ ván bài');
  expect(html).not.toContain('Nút dealer');
 });
 it('shows exactly one dealer marker even at an empty physical seat',()=>{
  const html=renderToStaticMarkup(<LotusMiniTable table={{...table,buttonSeat:9}}/>);
  expect(html.match(/Nút dealer, ghế 9/g)).toHaveLength(1);
 });
 it('keeps tournament colors out of the Lotus surface and preserves its logo',()=>{
  const html=renderToStaticMarkup(<LotusMiniTable table={table} appearance={{feltColor:'#143d32',railColor:'#a68b4c',logoUrl:'/club-logo.webp'}}/>);
  expect(html).toContain('data-skin="lotus"');
  expect(html).toContain('/club-logo.webp');
  expect(html).not.toContain('--table-felt');
 });
});
