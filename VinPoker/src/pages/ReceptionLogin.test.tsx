import {render,screen} from '@testing-library/react';
import {MemoryRouter,Route,Routes,useLocation} from 'react-router-dom';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import Auth from './Auth';
import ReceptionWorkspace from './ReceptionWorkspace';

const state=vi.hoisted(()=>({loading:false,user:null as null|{id:string}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>state}));
vi.mock('@/components/reception/ReceptionDesk',()=>({default:({requestedClub}:{requestedClub?:string})=><p>Desk {requestedClub}</p>}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));

const club='e1120000-0000-4000-8000-000000000002';
function Login(){
 const {search}=useLocation();
 return state.user?<Auth/>:<p>Next {new URLSearchParams(search).get('next')}</p>;
}
function visit(url:string){
 render(<MemoryRouter initialEntries={[url]}><Routes>
  <Route path="/reception" element={<ReceptionWorkspace/>}/>
  <Route path="/auth" element={<Login/>}/>
  <Route path="/account" element={<p>Account</p>}/>
 </Routes></MemoryRouter>);
}
describe('reception notification after session expiry',()=>{
 beforeEach(()=>{vi.stubEnv('VITE_RECEPTION_DESK_V1','true');state.user=null;state.loading=false;});
 afterEach(()=>vi.unstubAllEnvs());
 it('waits for auth restoration before redirecting',()=>{
  state.loading=true;
  visit('/reception?club='+club);
  expect(screen.getByRole('status')).toBeInTheDocument();
  expect(screen.queryByText(/^Next/)).toBeNull();
 });
 it('keeps the normal account destination with the feature disabled',async()=>{
  vi.stubEnv('VITE_RECEPTION_DESK_V1','false');
  state.user={id:'test'};
  visit('/auth?next='+encodeURIComponent('/reception?club='+club));
  expect(await screen.findByText('Account')).toBeInTheDocument();
 });
 it('retains an unscoped desk link',async()=>{
  visit('/reception');
  expect(await screen.findByText('Next /reception')).toBeInTheDocument();
 });
 it('carries only the assigned club hint through login',async()=>{
  visit('/reception?club='+club+'&source=inbox');
  expect(await screen.findByText('Next /reception?club='+club)).toBeInTheDocument();
 });
 it('returns an authenticated user to the requested club for a fresh scope check',async()=>{
  state.user={id:'test'};
  visit('/auth?next='+encodeURIComponent('/reception?club='+club));
  expect(await screen.findByText('Desk '+club)).toBeInTheDocument();
 });
 it.each(['bad','',club+'&club='+club])('never falls back to a different club for %s',async value=>{
  state.user={id:'test'};
  visit('/reception?club='+value);
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.queryByText(/^Desk/)).toBeNull();
 });
 it.each(['//example.org/reception','/reception/other','/reception?club='+club+'&next=/account','/reception#other'])('rejects other return targets %s',async target=>{
  state.user={id:'test'};
  visit('/auth?next='+encodeURIComponent(target));
  expect(await screen.findByText('Account')).toBeInTheDocument();
 });
});
