import {useMemo} from 'react';
import {useAuth} from '@/hooks/useAuth';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {wageMonthRange} from '@/lib/wageMinuteRange';
import {WageMinuteAttributionCard} from '@/components/finance/WageMinuteAttributionCard';

export default function AccountantWageAllocation({clubId,from}:{clubId:string;from:string}){
 const {user,session,loading,authError}=useAuth();
 const range=useMemo(()=>wageMonthRange(from+'T00:00:00+07:00'),[from]);
 if(loading||authError||!user)return null;
 return <WageMinuteAttributionCard clubId={clubId} from={range.from} to={range.to} actorId={user.id} epoch={sessionReadEpoch(session)} canCapture={false}/>;
}
