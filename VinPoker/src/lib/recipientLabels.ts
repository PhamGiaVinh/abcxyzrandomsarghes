import {foldChatSearch} from '@/lib/chatSearch';

// Distinguish namesakes using the staff record already authorized for this
// workspace. Never use the account ID or put a display label in a command.
export function recipientLabels<T extends {id?:string;name?:string}>(people:T[]):T[]{
  const groups=new Map<string,T[]>();
  for(const person of people){
    if (!person.id || typeof person.name !== "string") throw new Error("invalid_staff_identity");
    const key=foldChatSearch(person.name.trim().replace(/\s+/g,' '));
    const group=groups.get(key);
    if(group)group.push(person);
    else groups.set(key,[person]);
  }
  const labels=new Map<string,string>();
  for(const group of groups.values()){
    if(group.length<2)continue;
    const codes=group.map(p=>p.id!.replace(/-/g,'').toUpperCase());
    let length=6;
    while(length<32&&new Set(codes.map(code=>code.slice(-length))).size<codes.length)length+=2;
    group.forEach((p,index)=>labels.set(p.id!,p.name+' · #'+codes[index].slice(-length)));
  }
  return people.map(p=>labels.has(p.id!)?{...p,name:labels.get(p.id!)!}:p);
}
