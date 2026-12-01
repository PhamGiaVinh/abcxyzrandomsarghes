import {afterEach,describe,it,expect,vi} from 'vitest';
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules();});
describe('CRM attendance presentation gate',()=>{
 for(const value of [undefined,'','false','TRUE','1','preview'])it(`keeps ${String(value)} dark`,async()=>{vi.stubEnv('VITE_PLAYER_CRM_ATTENDANCE_V1',value);vi.resetModules();expect((await import('./featureFlags')).FEATURES.playerCrmAttendanceV1).toBe(false);});
 it('accepts only exact true; server authorization remains independent',async()=>{vi.stubEnv('VITE_PLAYER_CRM_ATTENDANCE_V1','true');vi.resetModules();expect((await import('./featureFlags')).FEATURES.playerCrmAttendanceV1).toBe(true);});
});
