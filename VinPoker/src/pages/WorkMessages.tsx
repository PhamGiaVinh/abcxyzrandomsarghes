import { DealerMessagesPanel } from "@/components/dealer-app/DealerMessagesPanel";
import {Navigate} from 'react-router-dom';
import {useAuth} from '@/hooks/useAuth';
import {useDealerLink} from '@/hooks/dealer/useDealerLink';
import {useStaffLink} from '@/hooks/staff/useStaffLink';
import {useTranslation} from 'react-i18next';
import {FEATURES} from '@/lib/featureFlags';
import {sessionReadEpoch} from '@/lib/sessionReadEpoch';
import {WorkChat} from '@/components/groups/WorkChat';
import {TaskWorkspace} from '@/components/groups/ClubTasks';

export default function WorkMessages({portal}:{portal:'dealer'|'staff'}){
  if(!FEATURES.workChat)return <Navigate to={'/'+portal} replace/>;
  return portal==='dealer'?<DealerMessages/>:<StaffMessages/>;
}
function DealerMessages(){
  const {dealer,source,loading}=useDealerLink();
  return loading?null:<Messages member={source==='live'?dealer:null} portal="dealer"/>;
}
function StaffMessages(){
  const {staff,source,loading}=useStaffLink();
  return loading?null:<Messages member={source==='live'?staff:null} portal="staff"/>;
}
type Member={dealerId?:string;staffId?:string;userId:string|null;clubId:string;clubName:string;status:string};
function Messages({member,portal}:{member:Member|null;portal:string}){
  const {user,loading,session}=useAuth();
  const {t}=useTranslation();
  if(loading)return null;
  if(!user||!member||member.status!=='active'||member.userId!==user.id)return <Navigate to={'/'+portal} replace/>;
  if(portal==='dealer' && FEATURES.dealerDispatchNotices && member.dealerId){
    return <section key={JSON.stringify([user.id,sessionReadEpoch(session),member.clubId,member.dealerId])} className="space-y-3">
      <header><p className="break-words text-sm text-muted-foreground">{member.clubName}</p>
        <h1 className="text-2xl font-semibold">{t('workChat.title')}</h1></header>
      <DealerMessagesPanel scope={{...member,dealerId:member.dealerId}}/>
    </section>;
  }
  return <main className="mx-auto max-w-md space-y-4 p-4 pb-24" key={JSON.stringify([user.id,sessionReadEpoch(session),member.clubId,member.staffId??member.dealerId])}>
    <header><p className="text-sm text-muted-foreground">{member.clubName}</p>
      <h1 className="text-2xl font-semibold">{t('workChat.title')}</h1></header>
    <WorkChat clubName={member.clubName} actor={user.id} club={member.clubId}/>
    {FEATURES.clubTasks&&<details className="rounded-xl border bg-card p-3">
      <summary className="cursor-pointer font-semibold">{t('clubTasks.title')}</summary>
      <TaskWorkspace club={member.clubId}/>
    </details>}
  </main>;
}
