import { normalizeTrackerVoiceTranscript as normalize } from "./transcriptHardener";
import { parseVoiceBoardCommand } from "./boardParser";
import { parseVoiceCommand } from "./parser";
import { parseVoiceCardPairs } from "./cardLexicon";

const street = /^(flop|turn|river)$/;
const boundary = /^(?:fold|bo|up|check|kiem|xem|qua|call|theo|bet|cuoc|raise|to|all|allin|tat|flop|turn|river|seat|ghe)$/;
const isolated = /\b(?:floor|bao sai|ket thuc|bat dau|finish|start|cam|bai tay|hole cards?|showdown|lat bai|hand|muck)\b/;
export type Part = { text: string; problem?: string; incomplete?: boolean };

export function classify(text:string):Part {
  const words=normalize(text).split(" ");
  if(street.test(words[0])){
    if(parseVoiceBoardCommand(text))return {text};
    const length=words[0]==="flop"?6:2;
    const cards=new Set<string>();
    for(let i=1;i<=length;i+=2){
      const pair=parseVoiceCardPairs(words.slice(i,i+2),1)?.[0];
      if(!pair || cards.has(pair))return {text,problem:"Đọc lại lá "+((i+1)/2),incomplete:words.length<=i+1};
      cards.add(pair);
    }
    return {text, problem:"Đọc lại board"};
  }
  const parsed=parseVoiceCommand(text,{spokenAmountUnit:1,amountUnitConfirmed:true});
  if(parsed && !parsed.amount?.ambiguous && !parsed.requiresConfirmation && !["call_floor","report_wrong_action"].includes(parsed.kind))return {text};
  const incomplete=/\b(?:bet|cuoc|raise|to|raise to)$/.test(normalize(text));
  return {text,problem:incomplete?"Đọc số chip":"Đọc lại lệnh",incomplete};
}

// Keep original tokens for the server's strict parser (including risk markers).
export function splitSpeech(raw:string):Part[]|null {
  if(isolated.test(normalize(raw)))return null;
  const words=raw.trim().replace(/[!?;:]/g," ").replace(/,(?!\d)/g," ").trim().split(/\s+/);
  const tokens=words.map(w=>normalize(w));
  if(tokens.length>120)return [{text:raw,problem:"Câu quá dài. Đọc lại thành nhóm ngắn."}];
  if(!boundary.test(tokens[0]))return null;
  const parts:Part[]=[];
  let start=0;
  for(let i=1;i<=words.length;i++){
    if(i<words.length){
      if(!boundary.test(tokens[i]))continue;
      const before=tokens.slice(start,i).join(" ");
      if(/^(?:ghe|seat)(?: so)? \w+$/.test(before) && !/^(ghe|seat|flop|turn|river)$/.test(tokens[i]))continue;
      if((tokens[i]==="to" && tokens[i-1]==="raise") ||
        (/^(all|allin|tat)$/.test(tokens[i]) && /^(call|theo)$/.test(tokens[i-1])))continue;
    }
    parts.push(classify(words.slice(start,i).join(" ")));
    start=i;
  }
  return parts;
}

export function replacement(raw:string, pending?:string){
  const m=normalize(raw).match(/^(?:sua )?(?:la (mot|hai|ba|1|2|3)|(turn|river))(?: thanh)? (\S+) (\S+)$/);
  if(!m||!parseVoiceCardPairs([m[3],m[4]],1))return null;
  const index=m[2]?(m[2]==="turn"?3:4):["mot","hai","ba"].indexOf(m[1])>=0?["mot","hai","ba"].indexOf(m[1]):Number(m[1])-1;
  const card=parseVoiceCardPairs([m[3],m[4]],1)![0];
  const words=pending?.split(/\s+/)??[];
  const target=index<3?"flop":m[2];
  if(normalize(words[0]??"")!==target)return {index,card};
  const at=1+(index<3?index*2:0);
  if(at>words.length)return null;
  words.splice(at,2,m[3],m[4]);
  return {index,card,part:classify(words.join(" "))};
}
