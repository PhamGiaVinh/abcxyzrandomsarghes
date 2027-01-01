import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import Auth from "./Auth";
import Notifications from "./Notifications";

const state = vi.hoisted(() => ({ enabled:true, user:null as {id:string}|null, loading:false, reads:vi.fn() }));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:state.user,loading:state.loading})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{}}));
vi.mock("@/lib/featureFlags",()=>({FEATURES:{get pushNoticeResume(){return state.enabled;}}}));
vi.mock("@/hooks/useNotifications",()=>({useNotifications:state.reads}));
const ref="#push=10000000-0000-4000-8000-000000000001";
function Location() {
  const {pathname,hash,state:locationState}=useLocation();
  return <output>{pathname}{hash} {locationState?.pushHash}</output>;
}
beforeEach(()=>{state.enabled=true;state.user=null;state.loading=false;state.reads.mockClear();});

it("waits for session hydration then takes a signed-out recipient to login without querying",()=>{
  state.loading=true;
  const app=<MemoryRouter initialEntries={["/notifications"+ref]}><Routes>
    <Route path="/notifications" element={<Notifications/>}/>
    <Route path="/auth" element={<Location/>}/>
  </Routes></MemoryRouter>;
  const view=render(app);
  expect(screen.getByRole("status")).toBeVisible();
  state.loading=false;
  view.rerender(<MemoryRouter initialEntries={["/notifications"+ref]}><Routes>
    <Route path="/notifications" element={<Notifications/>}/>
    <Route path="/auth" element={<Location/>}/>
  </Routes></MemoryRouter>);
  expect(screen.getByText("/auth "+ref)).toBeVisible();
  expect(state.reads).not.toHaveBeenCalled();
});

it.each([
  [true,ref,"/notifications"+ref],
  [false,ref,"/account"],
  [true,ref+"&club=other","/account"],
  [true,"/other","/account"],
  [true,null,"/account"]
] as const)("after authentication uses only a valid enabled push destination (%s, %s)", (enabled,pushHash,destination)=>{
  state.enabled=enabled;
  state.user={id:"recipient"};
  render(<MemoryRouter initialEntries={[{pathname:"/auth",state:{pushHash}}]}>
    <Routes><Route path="/auth" element={<Auth/>}/><Route path="*" element={<Location/>}/></Routes>
  </MemoryRouter>);
  expect(screen.getByRole("status")).toHaveTextContent(destination);
});
