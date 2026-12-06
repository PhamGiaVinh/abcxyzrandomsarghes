// TEST-only entry. Actual AuthProvider/client/component; never a production route.
import {useState,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {AuthProvider,useAuth} from '../../src/hooks/useAuth';
import {supabase} from '../../src/integrations/supabase/client';
import Portrait from '../../src/components/reception/ReceptionPortraitPanel';
import ReceptionWorkspace from '../../src/pages/ReceptionWorkspace';
import '../../src/i18n';
import '../../src/index.css';

const params=new URL(location.href).searchParams,club=params.get('club')!,member=params.get('member')!,desk=params.get('mode')==='desk';
function Fixture(){
 const {user,loading}=useAuth();const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(false),[unavailable,setUnavailable]=useState(false),[url,setUrl]=useState<string|null>(null);
 async function login(event:FormEvent){event.preventDefault();const r=await supabase.auth.signInWithPassword({email,password});setError(!!r.error);if(!r.error)setPassword('');}
 return <main className={desk?'mx-auto max-w-5xl space-y-4 p-4':'mx-auto max-w-xl space-y-4 p-4'}>
  <h1 className="text-xl font-semibold">Lễ tân — ảnh TEST</h1>
  {loading?<p role="status">Đang xác minh phiên…</p>:!user?<form onSubmit={e=>void login(e)} className="space-y-3">
   <label className="block">Email TEST<input className="block min-h-11 w-full border p-2" value={email} onChange={e=>setEmail(e.target.value)}/></label>
   <label className="block">Mật khẩu TEST<input className="block min-h-11 w-full border p-2" type="password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
   <button className="min-h-11 rounded border px-4" type="submit">Đăng nhập TEST</button>
   {error&&<p role="alert">Không đăng nhập được.</p>}
  </form>:desk?<ReceptionWorkspace/>:unavailable?<p role="alert">Quyền truy cập đã thay đổi.</p>:<>
   <p>TEST Guest — hồ sơ CLB</p>
   {url&&<img src={url} alt="Ảnh ở danh sách khách" className="h-12 w-12 rounded-full object-cover"/>}
   <Portrait clubId={club} memberId={member} name="TEST Guest" onCurrent={setUrl} onUnavailable={()=>{setUrl(null);setUnavailable(true);}}/>
  </>}
 </main>;
}
createRoot(document.getElementById('root')!).render(<AuthProvider><Fixture/></AuthProvider>);
