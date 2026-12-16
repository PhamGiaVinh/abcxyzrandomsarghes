import {MemoryRouter} from 'react-router-dom';
import {render,screen} from '@testing-library/react';
import {afterEach,describe,expect,it,vi} from 'vitest';
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'test'},loading:false})}));
vi.mock('@/components/reception/ReceptionDesk',()=>({default:()=> <p>TEST reception desk</p>}));
import ReceptionWorkspace from './ReceptionWorkspace';
describe('reception critical presentation gate',()=>{
 afterEach(()=>vi.unstubAllEnvs());
 it.each([undefined,'false','TRUE','1'])('keeps the desk dark for %s',value=>{
  vi.stubEnv('VITE_RECEPTION_DESK_V1',value);render(<MemoryRouter><ReceptionWorkspace/></MemoryRouter>);
  expect(screen.queryByText('TEST reception desk')).toBeNull();expect(screen.getByText('Bàn Lễ tân chưa được bật tại môi trường này.')).toBeTruthy();
 });
 it('renders only for the exact enabled value',()=>{
  vi.stubEnv('VITE_RECEPTION_DESK_V1','true');render(<MemoryRouter><ReceptionWorkspace/></MemoryRouter>);expect(screen.getByText('TEST reception desk')).toBeTruthy();
 });
});
