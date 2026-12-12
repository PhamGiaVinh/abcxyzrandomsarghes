import {expect,it} from 'vitest';
import {lotusSummaryPlayers} from './HandFeedCard';
import type {HandFeedItem} from './handFeedDerive';
const players=[1,2,3,4].map(n=>({playerId:String(n),name:String(n),seatNumber:n,avatarUrl:null,endingStack:0,deltaChips:0,deltaBB:0,holeCards:null,isWinner:n===1,isEliminated:false,finishPosition:null,prize:null}));
const fold=(id:string,n:number)=>({actionId:id,playerId:id,playerName:id,avatarUrl:null,seatNumber:+id,street:'preflop' as const,actionType:'fold',amount:0,potAfter:0,actionOrder:n});
it('retains nonfolded zero-stack participants and removes blind-only folds',()=>{
  const hand={players,allPlayers:players,actions:[fold('3',1),fold('4',2)]} as HandFeedItem;
  expect(lotusSummaryPlayers(hand).map(p=>p.playerId)).toEqual(['1','2']);
});
it('keeps the winner and final folding opponent in a walk',()=>{
  const hand={players,actions:[fold('2',1),fold('3',2),fold('4',3)]} as HandFeedItem;
  expect(lotusSummaryPlayers(hand).map(p=>p.playerId)).toEqual(['1','4']);
});
