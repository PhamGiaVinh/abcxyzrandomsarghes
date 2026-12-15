import {expect,it} from 'vitest';
import {evaluate7} from './evaluate';
it('keeps the Calculator ordering for straight flush, full house, wheel and kickers',()=>{
  expect(evaluate7(['As','Ks','Qs','Js','Ts','2c','3c'])).toBeGreaterThan(evaluate7(['Ac','Ad','Ah','Kc','Kd','2s','3s']));
  expect(evaluate7(['As','2c','3d','4h','5s','9h','Th'])).toBeGreaterThan(evaluate7(['As','Ac','Kd','Qh','Js','9h','8h']));
  expect(evaluate7(['As','Ac','Kd','Qh','Js'])).toBeGreaterThan(evaluate7(['Ah','Ad','Kc','Qc','Ts']));
});
