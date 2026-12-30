import {fireEvent,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {ReactNode} from 'react';
const h=vi.hoisted(()=>({user:{id:'test-actor'} as {id:string}|null,unread:{count:42,error:null as string|null}}));
const modules=vi.hoisted(()=>new Set<string>());
vi.mock('@/hooks/useOperationalCapabilities',()=>({useOperationalCapabilities:()=>({
  allows:(id:string)=>modules.has(id),hasFacet:()=>false
})}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:h.user,signOut:vi.fn()})}));
vi.mock('@/hooks/useUnreadChats',()=>({useUnreadChats:()=>h.unread}));
vi.mock('@/hooks/useAdminPendingCounts',()=>({useAdminPendingCounts:()=>({total:0})}));
vi.mock('react-i18next',()=>({useTranslation:()=>({t:(key:string)=>key})}));
vi.mock('@/components/ErrorBoundary',()=>({ErrorBoundary:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock('@/components/LanguageSwitcher',()=>({LanguageSwitcher:()=>null}));
vi.mock('@/components/NotificationBell',()=>({NotificationBell:()=>null}));
vi.mock('@/components/DuplicateNameGuard',()=>({DuplicateNameGuard:()=>null}));
vi.mock('@/components/SupportFloatingButton',()=>({SupportFloatingButton:()=>null}));
vi.mock('@/components/InstallPWAButton',()=>({InstallPWAButton:()=><button aria-label="Install test"/>}));
vi.mock('@/components/ThemeSwitcher',()=>({ThemeSwitcher:()=>null}));
vi.mock('@/components/MyQrSheet',()=>({MyQrSheet:()=>null}));
vi.mock('@/components/LogoFanButton',()=>({LogoFanButton:()=>null}));
vi.mock('@/components/RegisteredBadge',()=>({RegisteredBadge:({placement}:{placement?:string})=><span data-testid="registration-placement">{placement??'floating'}</span>}));
import {Layout} from './Layout';
describe('Layout unread availability',()=>{
 it.each(['/finance','/cashier','/accountant','/club/admin/finance'])('keeps finance content free of floating consumer controls on %s',route=>{
  render(<MemoryRouter initialEntries={[route]}><Layout/></MemoryRouter>);
  expect(screen.queryByRole('button',{name:'Install test'})).toBeNull();
  expect(screen.queryByTestId('registration-placement')).toBeNull();
 });
 it.each(['/tournament/test-tour','/tournament/test-tour/'])('keeps the install floater away from fixed tournament actions on %s',(route)=>{
  render(<MemoryRouter initialEntries={[route]}><Layout/></MemoryRouter>);
  expect(screen.queryByRole('button',{name:'Install test'})).toBeNull();
 });
 it.each(['/','/club/test-club'])('retains the install entry point on %s',(route)=>{
  render(<MemoryRouter initialEntries={[route]}><Layout/></MemoryRouter>);
  expect(screen.getByRole('button',{name:'Install test'})).toBeTruthy();
 });
 it.each(['/dealer-swing','/dealer-swing/'])('keeps personal registration errors out of Dealer Swing controls on %s',(route)=>{
  render(<MemoryRouter initialEntries={[route]}><Layout/></MemoryRouter>);
  const notice=screen.getByTestId('registration-placement');
  expect(notice).toHaveTextContent('inline');
  expect(notice.closest('main')).not.toBeNull();
  expect(notice.closest('nav')).toBeNull();
 });
 it('retains the floating player registration entry on the schedule',()=>{
  render(<MemoryRouter initialEntries={['/']}><Layout/></MemoryRouter>);
  expect(screen.getByTestId('registration-placement')).toHaveTextContent('floating');
 });
 it.each(['/dm/test-peer','/group/test-group','/chat/test-tour','/chat/test-tour/?asReceptionist=test'])('keeps registration notices in content and installation controls off %s',route=>{
  render(<MemoryRouter initialEntries={[route]}><Layout/></MemoryRouter>);
  const notice=screen.getByTestId('registration-placement');
  expect(notice).toHaveTextContent('inline');
  expect(notice.closest('main')).not.toBeNull();
  expect(notice.closest('nav')).toBeNull();
  expect(screen.queryByRole('button',{name:'Install test'})).toBeNull();
 });
 beforeEach(()=>{h.user={id:'test-actor'};h.unread={count:42,error:null};});
 it('marks desktop and mobile unread as unverified instead of presenting a retained count as current',async()=>{
  h.unread.error='Không xác minh được số tin nhắn chưa đọc.';
  render(<MemoryRouter><Layout/></MemoryRouter>);
  const inbox=screen.getByRole('link',{name:`layout.inbox: ${h.unread.error}`});
  expect(inbox).toHaveAttribute('href','/inbox');expect(inbox).toHaveTextContent('!');expect(inbox).not.toHaveTextContent('42');
  fireEvent.keyDown(screen.getByRole('button',{name:'Menu'}),{key:'Enter'});
  expect(await screen.findByRole('menuitem',{name:new RegExp(h.unread.error)})).toHaveTextContent('!');
 });
 it('preserves the healthy count and hides private unread indicators after logout',()=>{
  h.unread.count=103;const mounted=render(<MemoryRouter><Layout/></MemoryRouter>);
  expect(screen.getByRole('link',{name:'layout.inbox: 99+'})).toHaveTextContent('99+');
  h.user=null;h.unread.error='unavailable';mounted.rerender(<MemoryRouter><Layout/></MemoryRouter>);
  expect(screen.queryByRole('link',{name:/layout.inbox/})).toBeNull();expect(screen.queryByText('!')).toBeNull();
 });
 it('shows unknown even before a first successful count and restores a real count after recovery',()=>{
  h.unread={count:0,error:'Unread unavailable'};const mounted=render(<MemoryRouter><Layout/></MemoryRouter>);
  expect(screen.getByRole('link',{name:'layout.inbox: Unread unavailable'})).toHaveTextContent('!');
  h.unread={count:3,error:null};mounted.rerender(<MemoryRouter><Layout/></MemoryRouter>);
  expect(screen.getByRole('link',{name:'layout.inbox: 3'})).toHaveTextContent('3');
  expect(screen.queryByText('!')).toBeNull();
 });
});

describe('Operations menu',()=>{
 it.each([
   ['dealer-control','Dealer Swing'],['cashier','opsMenu.cashier'],['tracker','Tracker'],['accountant','opsMenu.accounting'],
 ])('only shows the granted %s destination',async(id,title)=>{
   h.user={id:'test-actor'};
   modules.clear();
   modules.add(id);
   render(<MemoryRouter><Layout/></MemoryRouter>);
   const trigger=screen.getByText('layout.operationsShort').closest('button')!;
   fireEvent.keyDown(trigger,{key:'Enter'});
   const item=await screen.findByRole('menuitem',{name:title});
   expect(item).toBeVisible();
   expect(item).toHaveAttribute("href",id==="dealer-control"?"/dealer-swing":"/"+id);
   expect(screen.getAllByRole('menuitem')).toHaveLength(1);
   modules.clear();
 });
});

describe("Operations destinations", () => {
  beforeEach(() => { h.user={id:"actor"}; modules.clear(); });
  it("opens Series when that is the only granted destination", async () => {
    modules.add("series");
    render(<MemoryRouter><Layout/></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button",{name:"layout.operations"}),{key:"Enter"});
    expect(await screen.findByRole("menuitem")).toHaveAttribute("href","/club/admin/series-intelligence");
  });
  it("highlights the single Tracker entry for hand history and hides empty sections", async () => {
    modules.add("tracker");
    modules.add("floor");
    render(<MemoryRouter initialEntries={["/tracker/history?t=test"]}><Layout/></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button",{name:"layout.operations"}),{key:"Enter"});
    expect(await screen.findByRole("menuitem",{name:"Tracker"})).toHaveAttribute("aria-current","page");
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.getAllByRole("group")).toHaveLength(1);
    expect(screen.getByRole("menuitem",{name:"Floor"})).toHaveAttribute("href","/floor");
  });
  it("removes the menu immediately if the last capability is lost", async () => {
    modules.add("cashier");
    const r=render(<MemoryRouter><Layout/></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button",{name:"layout.operations"}),{key:"Enter"});
    await screen.findByRole("menuitem");
    modules.clear();
    r.rerender(<MemoryRouter><Layout/></MemoryRouter>);
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(screen.queryByRole("button",{name:"layout.operations"})).toBeNull();
  });
});
