import {afterEach,describe,expect,it,vi} from 'vitest';
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();});
describe('narrow Floor refund gate',()=>{
 for(const value of [undefined,'','false','TRUE','1','production'])it(`keeps ${String(value)} disabled`,async()=>{
  vi.stubEnv('VITE_FLOOR_REFUND_CLEARANCE_V2',value);vi.stubEnv('VITE_OPS_CASHIER_MUTATIONS','');vi.stubEnv('VITE_FLOOR_UAT_ENV','');vi.resetModules();const flags=await import('../opsMutations');expect(flags.OPS_FLOOR_REFUND_CLEARANCE_ENABLED).toBe(false);expect(flags.OPS_CASHIER_MUTATIONS_ENABLED).toBe(false);
 });
 it('enables only Floor with exact true in production-style environment',async()=>{
  vi.stubEnv('VITE_FLOOR_REFUND_CLEARANCE_V2','true');vi.stubEnv('VITE_OPS_CASHIER_MUTATIONS','');vi.stubEnv('VITE_FLOOR_UAT_ENV','');vi.resetModules();const flags=await import('../opsMutations');expect(flags.OPS_FLOOR_REFUND_CLEARANCE_ENABLED).toBe(true);expect(flags.OPS_CASHIER_MUTATIONS_ENABLED).toBe(false);
 });
 it('retains the explicit two-value TEST preview gate',async()=>{
  vi.stubEnv('VITE_FLOOR_REFUND_CLEARANCE_V2','');vi.stubEnv('VITE_OPS_CASHIER_MUTATIONS','preview');vi.stubEnv('VITE_FLOOR_UAT_ENV','preview');vi.resetModules();const flags=await import('../opsMutations');expect(flags.OPS_FLOOR_REFUND_CLEARANCE_ENABLED).toBe(true);expect(flags.OPS_CASHIER_MUTATIONS_ENABLED).toBe(true);
 });
});
