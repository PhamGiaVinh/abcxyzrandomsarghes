export type ReceptionMemberProfile={club_id:string;member_id:string;full_name:string|null;phone:string|null;cccd:string|null;member_card_id:string;player_user_id:string|null;version:string};
export const isReceptionUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export const isReceptionProfileVersion=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
export function isReceptionMemberProfile(v:unknown,club:string,member:string):v is ReceptionMemberProfile{
 const p=v as ReceptionMemberProfile;return !!p&&p.club_id===club&&p.member_id===member&&isReceptionProfileVersion(p.version)&&typeof p.member_card_id==='string'
  &&['full_name','phone','cccd','player_user_id'].every(k=>p[k as keyof ReceptionMemberProfile]===null||typeof p[k as keyof ReceptionMemberProfile]==='string');
}
