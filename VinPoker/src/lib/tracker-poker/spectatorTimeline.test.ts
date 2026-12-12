import { expect, it } from 'vitest';
import { buildSpectatorTimeline } from './spectatorTimeline';
import type { ReplayHand } from './replayEngine';
const hand:ReplayHand={hand_id:'test',hand_number:1,button_seat:1,community_cards:['2c','5d','7h','9s','Tc'],players:[
  {player_id:'a',display_name:'A',seat_number:2,starting_stack:100,hole_cards:['Js','Jd']},
  {player_id:'b',display_name:'B',seat_number:8,starting_stack:100,hole_cards:['As','Qh']},
  {player_id:'c',display_name:'C',seat_number:5,starting_stack:100},
],actions:[
  {player_id:'a',street:'preflop',action_type:'all_in',action_amount:100,action_order:1},
  {player_id:'b',street:'preflop',action_type:'call',action_amount:100,action_order:2},
  {player_id:'c',street:'preflop',action_type:'fold',action_amount:0,action_order:3},
]};
it('has one fold, separate street and reveal steps, and no premature archived faces',()=>{
  const steps=buildSpectatorTimeline(hand);
  expect(steps.filter(s=>s.frame.latestAction?.action_type==='fold'&&s.kind==='action')).toHaveLength(1);
  expect(steps.filter(s=>['flop','turn','river'].includes(s.kind)).map(s=>s.kind)).toEqual(['flop','turn','river']);
  const reveals=steps.filter(s=>s.kind==='reveal');
  expect(reveals).toHaveLength(2);
  const fold = steps.findIndex(s => s.kind === 'action' && s.playerId === 'c');
  expect(steps.slice(fold + 1).map(s => s.kind)).toEqual(['reveal','reveal','flop','turn','river','result']);
  for (const street of ['flop','turn']) {
    const seats = steps.find(s => s.kind === street)!.frame.seats;
    expect(seats.map(s => s.hole_cards)).toEqual([['Js','Jd'], ['As','Qh'], undefined]);
  }
  expect(reveals[0].frame.seats.filter(s=>s.hole_cards?.length)).toHaveLength(1);
  expect(steps.slice(0,steps.indexOf(reveals[0])).every(s=>s.frame.seats.every(p=>!p.hole_cards))).toBe(true);
  expect(steps[0].frame.displayCards.filter(Boolean)).toHaveLength(0);
  expect(steps[steps.length-1].kind).toBe('result');
});
it('allows five seconds to reveal the river and keeps the full-face hold', () => {
  const streets = buildSpectatorTimeline(hand).filter(step => ['flop','turn','river'].includes(step.kind));
  expect(streets.map(step => step.duration)).toEqual([2700, 2200, 6250]);
});
it('waits until showdown when two players can still bet a side pot', () => {
  const sidePotHand = {
    ...hand,
    players: hand.players.map((p, i) => ({...p, starting_stack: i === 0 ? 100 : 300})),
    actions: [...hand.actions.slice(0, 2), {...hand.actions[1], player_id:'c', action_order:3}],
  };
  const steps = buildSpectatorTimeline(sidePotHand);
  expect(steps.findIndex(s => s.kind === 'river')).toBeLessThan(steps.findIndex(s => s.kind === 'reveal'));
});
it('uses stable physical identities and IDs when presentation frames are rebuilt',()=>{
  const first=buildSpectatorTimeline(hand), second=buildSpectatorTimeline({...hand});
  expect(first.map(s=>s.id)).toEqual(second.map(s=>s.id));
  const fold=first.find(s=>s.kind==='action'&&s.playerId==='c')!;
  expect(fold.frame.seats.find(s=>s.player_id==='c')?.is_folded).toBe(true);
  expect(fold.before.seats.find(s=>s.player_id==='c')?.is_folded).toBe(false);
});
