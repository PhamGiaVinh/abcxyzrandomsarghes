import {useMemo} from 'react';
import {useOpsAuth} from '@/ops/auth/OpsAuthProvider';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {wageMonthRange} from '@/lib/wageMinuteRange';
import {WageMinuteAttributionCard} from '@/components/finance/WageMinuteAttributionCard';

export default function OwnerWageAllocation({clubId,from}:{clubId:string;from:string}){
 const {user,session,loading}=useOpsAuth();
 const range=useMemo(()=>wageMonthRange(from),[from]);
 if(loading||!user)return null;
 return <WageMinuteAttributionCard clubId={clubId} from={range.from} to={range.to} actorId={user.id} epoch={sessionReadEpoch(session)}/>;
}
