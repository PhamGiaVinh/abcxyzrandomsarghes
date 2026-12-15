import { expect, it } from 'vitest';
import { calculateSpectatorEquity, equityKey, type EquityInput } from './spectatorEquity';
const input=(a:string[],b:string[],board:string[]):EquityInput=>({players:[{id:'a',cards:a},{id:'b',cards:b}],eligibleIds:['a','b'],board,knownDead:[]});
it('distinguishes runner-runner from immediate lead outs',()=>{
  const result=calculateSpectatorEquity(input(['As','Ks'],['Qd','Qh'],['Qc','7s','2d']));
  expect(result.rows[0].leadOuts).toEqual([]);
  expect(result.rows[0].equity).toBeGreaterThan(0);
  expect(result.rows[0].status).toBe('runner-runner');
});
it('proves drawing dead and keeps a smaller flush with a straight-flush escape alive',()=>{
  expect(calculateSpectatorEquity(input(['Qs','Js'],['As','Ks'],['9s','5s','2s','3d'])).rows[0].status).toBe('drawing-dead');
  expect(calculateSpectatorEquity(input(['6s','7s'],['As','Ks'],['8s','9s','2s','3d'])).rows[0].leadOuts.sort()).toEqual(['5s','Ts']);
});
it('splits each runout between its actual three co-winners',()=>{
  const result=calculateSpectatorEquity({players:[{id:'a',cards:['2c','3c']},{id:'b',cards:['4c','5c']},{id:'c',cards:['6c','7c']}],eligibleIds:['a','b','c'],board:['As','Ks','Qs','Js','Ts'],knownDead:[]});
  result.rows.forEach(r=>expect(r.equity).toBeCloseTo(100/3,8));
});
it('retains known dead cards outside the side-pot eligible set and changes ownership keys',()=>{
  const data=input(['As','Ah'],['Ks','Kh'],['2c','3c','4d','9h']);
  const key=equityKey(data);
  expect(equityKey({...data,players:[{id:'a',cards:['Ks','Kh']},{id:'b',cards:['As','Ah']}]})).not.toBe(key);
  const outside={...data,players:[...data.players,{id:'c',cards:['Kd','Kc']}]};
  expect(calculateSpectatorEquity(outside).rows[1].equity).toBe(0);
  expect(calculateSpectatorEquity(data).rows[1].equity).toBeGreaterThan(0);
});
it('rejects duplicate and incomplete public cards',()=>{
  expect(()=>calculateSpectatorEquity(input(['As','As'],['Ks','Kh'],[]))).toThrow();
  expect(()=>calculateSpectatorEquity(input(['As'],['Ks','Kh'],[]))).toThrow();
});
it('identifies tie-only runouts without labelling them drawing dead',()=>{
  const result=calculateSpectatorEquity(input(['As','2h'],['Ah','3s'],['Kc','Kd','Qc','Qd']));
  result.rows.forEach(r=>{expect(r.status).toBe('tie-only');expect(r.equity).toBe(50);});
});
