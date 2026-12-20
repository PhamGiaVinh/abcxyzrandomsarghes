import {expect,it} from 'vitest';
import {buildTournamentRingView} from '@/lib/onlinePoker/tableView';
import type {PublicHandView} from '@/lib/onlinePoker/types';

const meta={id:'table',maxSeats:3};
const previous:PublicHandView={
  handId:'previous',tableId:meta.id,handNo:1,street:'river',board:[],pot:'0',
  toActSeat:null,buttonSeat:1,status:'complete',mySeat:1,myHoleCards:['Ac','Qs'],
  seats:[
    {seat:1,playerId:'left',stack:'900',committed:'0',status:'folded'},
    {seat:2,playerId:'stayed',stack:'1100',committed:'0',status:'active'},
  ],
};
const current=[
  {seatNo:1,userId:'left',displayName:'First',stack:'900',status:'sitting'},
  {seatNo:2,userId:'stayed',displayName:'Second',stack:'1100',status:'sitting'},
];

it('removes the old seat and private overlay when the player moves away',()=>{
  const ring=buildTournamentRingView(meta,previous,current.slice(1),null);
  expect(ring.mySeat).toBeUndefined();
  expect(ring.myHoleCards).toBeUndefined();
  expect(ring.seats[0].status).toBe('empty');
  expect(previous.seats[0].playerId).toBe('left');
  expect(previous.mySeat).toBe(1);
});
it('shows the replacement player without assigning them the previous cards or stack',()=>{
  const replacement={...current[0],userId:'arriving',displayName:'Third',stack:'750'};
  const ring=buildTournamentRingView(meta,previous,[replacement,current[1]],1);
  expect(ring.seats[0]).toMatchObject({playerId:'arriving',displayName:'Third',stack:'750'});
  expect(ring.mySeat).toBe(1);
  expect(ring.myHoleCards).toBeUndefined();
});
it('keeps the settled hand and fold label while the same seats remain',()=>{
  const ring=buildTournamentRingView(meta,previous,current,1);
  expect(ring.seats[0].status).toBe('folded');
  expect(ring.mySeat).toBe(1);
  expect(ring.myHoleCards).toEqual(previous.myHoleCards);
});
it('uses the new seat after a same-table move',()=>{
  const ring=buildTournamentRingView(meta,previous,[{...current[0],seatNo:3},current[1]],3);
  expect(ring.mySeat).toBe(3);
  expect(ring.seats[2].playerId).toBe('left');
  expect(ring.seats[0].status).toBe('empty');
});
