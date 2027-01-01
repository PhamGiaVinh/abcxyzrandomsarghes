import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { computeSwingDuration, computeVerifiedSwingDuration } from "../computeSwingDuration.ts";

const config = { swing_duration_minutes: 30, auto_adjust_duration: true, min_duration: 15 };
Deno.test("verified periodic duration delegates to the executor dynamic RPC", async () => {
  const calls: unknown[] = [];
  const client = { rpc: (name: string, args: unknown) => { calls.push([name,args]); return Promise.resolve({data:45,error:null}); } };
  const actual = await computeSwingDuration(client,"club",config);
  const verified = await computeVerifiedSwingDuration(client,"club",config);
  assertEquals(verified,actual);
  assertEquals(verified.durationMinutes,45);
  assertEquals(calls,[...[1,2].map(()=>["calculate_dynamic_swing_duration",{p_club_id:"club",p_table_type:"tournament"}])]);
});
Deno.test("verified fixed periodic duration does not read a different ready policy or RPC", async () => {
  const result=await computeVerifiedSwingDuration({rpc:()=>{throw Error("unexpected dynamic RPC");}},"club",{...config,auto_adjust_duration:false});
  assertEquals(result.durationMinutes,30);assertEquals(result.isDynamic,false);
});
for(const data of [null,0,-1,1.5,"45"])Deno.test("verified dynamic duration refuses invalid result "+JSON.stringify(data),async()=>{
  await assertRejects(()=>computeVerifiedSwingDuration({rpc:()=>Promise.resolve({data,error:null})},"club",config),Error,"periodic_swing_duration_unverified");
});
for(const fail of ["error","throw"])Deno.test("verified dynamic duration refuses "+fail,async()=>{
  const rpc=()=>fail==="throw"?Promise.reject(Error("private transport detail")):Promise.resolve({data:45,error:{message:"private SQL detail"}});
  await assertRejects(()=>computeVerifiedSwingDuration({rpc},"club",config),Error,"periodic_swing_duration_unverified");
});
for(const row of [{...config,swing_duration_minutes:0},{...config,swing_duration_minutes:"30"},{...config,auto_adjust_duration:"true"}])Deno.test("verified periodic input rejects malformed policy "+JSON.stringify(row),async()=>{
  await assertRejects(()=>computeVerifiedSwingDuration({},"club",row as never),Error,"periodic_swing_duration_unverified");
});
Deno.test("legacy executor fallback remains unchanged until separately qualified",async()=>{
  const result=await computeSwingDuration({rpc:()=>Promise.resolve({data:null,error:{message:"unavailable"}})},"club",config);
  assertEquals(result.durationMinutes,30);assertEquals(result.isDynamic,false);
});
