import {afterEach,describe,it,expect,vi} from 'vitest';
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();});
describe('cashier refund recovery gate',()=>{
 for(const value of [undefined,'','false','TRUE','1','production'])it(`keeps ${String(value)} dark`,async()=>{
  vi.stubEnv('VITE_CASHIER_REFUND_PROOF_V2',value);vi.resetModules();expect((await import('./featureFlags')).FEATURES.cashierRefundProofV2).toBe(false);
 });
 it('accepts exact true only; current server authority remains required',async()=>{
  vi.stubEnv('VITE_CASHIER_REFUND_PROOF_V2','true');vi.resetModules();expect((await import('./featureFlags')).FEATURES.cashierRefundProofV2).toBe(true);
 });
});
