import {useSearchParams} from 'react-router-dom';
import ReceptionDesk from '@/components/reception/ReceptionDesk';

// Critical rollout remains dark until this exact backend/frontend package is approved.
// The flag controls presentation only; every RPC verifies the current session and club.
export default function ReceptionWorkspace(){
 const [params]=useSearchParams();
 if(import.meta.env.VITE_RECEPTION_DESK_V1!=='true')return <p className="p-4">Bàn Lễ tân chưa được bật tại môi trường này.</p>;
 return <ReceptionDesk requestedClub={params.get("club")??undefined}/>;
}
