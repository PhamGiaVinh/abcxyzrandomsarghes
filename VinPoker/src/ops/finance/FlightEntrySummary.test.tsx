import { act,render,screen,cleanup } from "@testing-library/react";
import { it,expect,vi,afterEach } from "vitest";
import { FlightEntrySummary } from "./FlightEntrySummary";
const client=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/supabase/SupabaseClientContext",()=>({useSupabaseClient:()=>client}));
vi.mock("react-i18next",()=>({useTranslation:()=>({t:(k:string)=>k,i18n:{language:"vi"}})}));
const clubId="10000000-0000-4000-8000-000000000001";
const tournamentId="20000000-0000-4000-8000-000000000002";
const data={clubId,tournamentId,eventId:"30000000-0000-4000-8000-000000000003",asOf:"2026-12-29T12:00:00Z",
  flight:{buys:2,firstEntries:1,reentries:1,uniquePlayers:1},
  event:{buys:3,firstEntries:2,reentries:1,uniquePlayers:1}};
afterEach(cleanup);
function show(value:unknown){
 client.rpc.mockReturnValue({abortSignal:async()=>({data:value,error:null})});
 return render(<FlightEntrySummary clubId={clubId} tournamentId={tournamentId} revision="1"/>);
}
it("keeps first entries per flight distinct from people in the whole event",async()=>{
 show(data);
 expect(await screen.findByText("3")).toBeVisible();
 expect(screen.getAllByText("1")).toHaveLength(5);
});
it("rejects a different club",async()=>{
 show({...data,clubId:tournamentId});
 expect(await screen.findByRole("alert")).toBeVisible();
 expect(screen.queryByText("3")).toBeNull();
});
it("rejects an event where the breakdown cannot reconcile",async()=>{
 show({...data,event:{...data.event,reentries:2}});
 expect(await screen.findByRole("alert")).toBeVisible();
});

it("does not report a drop in buys on a delayed snapshot", async () => {
  const { rerender } = show(data);
  expect(await screen.findByText("3")).toBeVisible();
  const older = { ...data, asOf: "2026-12-29T11:59:00Z", event: data.flight };
  client.rpc.mockReturnValue({ abortSignal: async () => ({ data: older, error: null }) });
  await act(async () => {
    rerender(<FlightEntrySummary clubId={clubId} tournamentId={tournamentId} revision="2"/>);
  });
  expect(screen.getByText("3")).toBeVisible();
});
