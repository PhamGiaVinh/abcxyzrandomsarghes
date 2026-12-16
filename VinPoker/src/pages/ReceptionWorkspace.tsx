import {useAuth} from '@/hooks/useAuth';
import {receptionPath} from '@/lib/receptionNavigation';
import {Navigate,useSearchParams} from 'react-router-dom';
import ReceptionDesk from '@/components/reception/ReceptionDesk';

// Critical rollout remains dark until this exact backend/frontend package is approved.
// The flag controls presentation only; every RPC verifies the current session and club.
export default function ReceptionWorkspace(){
 const [params]=useSearchParams();
 const {user,loading}=useAuth();
 if(import.meta.env.VITE_RECEPTION_DESK_V1!=='true')return <p className="p-4">Bàn Lễ tân chưa được bật tại môi trường này.</p>;
 const target=receptionPath(params.getAll('club'));
 if(!target)return <p role="alert">Liên kết Lễ tân không xác định được CLB. Hãy mở lại thông báo.</p>;
 if(loading)return <p role="status">Đang xác minh phiên đăng nhập…</p>;
 if(!user)return <Navigate replace to={'/auth?next='+encodeURIComponent(target)}/>;
 return <ReceptionDesk requestedClub={params.get('club')?.toLowerCase()}/>;
}
