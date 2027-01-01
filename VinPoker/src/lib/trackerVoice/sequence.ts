import { normalizeTrackerVoiceTranscript as normalize } from "./transcriptHardener";
import { parseVoiceBoardCommand } from "./boardParser";
import { parseVoiceCommand } from "./parser";
import { parseVoiceCardPairs } from "./cardLexicon";

const street = /^(flop|turn|river)$/;
const boundary = /^(?:fold|bo|up|check|kiem|xem|qua|call|theo|bet|cuoc|raise|to|all|allin|tat|flop|turn|river|seat|sheet|ghe)$/;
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

export function hasVoiceNegation(sentence:string) {
  return /\b(?:dung|chua|khoan|khong(?! tram\b)|not|never|don['’]?t|no)\b/.test(sentence);
}

// Keep original tokens for the server's strict parser (including risk markers).
export function splitSpeech(raw:string):Part[]|null {
  // Never separate a negation from the action it qualifies. Otherwise
  // skipping the rejected prefix can leave a valid action in the queue.
  const sentence = normalize(raw);
  if (hasVoiceNegation(sentence)) {
    return [{text:raw, problem:"Có lời phủ định. Bỏ câu này và đọc lại hành động."}];
  }
  // "bỏ qua" is a single instruction to skip, never Fold followed by Check.
  if (/\bbo qua\b/.test(sentence)) return [{text:raw,problem:"Đọc lại hành động."}];
  if(isolated.test(sentence))return null;
  // Keep clause boundaries, but never treat a numeric separator as a pause.
  const words:string[]=[];
  const breaks:boolean[]=[];
  for(const clause of raw.split(/[!?;:]|,(?!\d)/)){
    if(!clause.trim())continue;
    for(const [index,word] of clause.trim().split(/\s+/).entries()){
      words.push(word);
      breaks.push(index===0);
    }
  }
  const tokens=words.map((w,i)=>normalize(w)==="rate" && /^\d/.test(words[i+1]??"") ? "raise" : normalize(w));
  if(tokens.length>120)return [{text:raw,problem:"Câu quá dài. Đọc lại thành nhóm ngắn."}];
  // Expand shorthand only at action boundaries. Never split a spoken amount.
  const seats: Record<string,number> = {
    mot:1,hai:2,ba:3,bon:4,tu:4,nam:5,sau:6,bay:7,tam:8,chin:9,muoi:10,
    one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,
  };
  const ambiguous=new Set<number>();
  let numbered=false;
  for(let i=0;i+1<tokens.length;i++){
    const seat=/^(?:[1-9]|10)$/.test(tokens[i]) ? Number(tokens[i]) : seats[tokens[i]];
    if(!Number.isInteger(seat) || !/^(fold|phau|bo|up|check|chec|kiem|xem|qua|call|con|theo|bet|cuoc|raise|ray|rate|to|all|allin|tat)$/.test(tokens[i+1]))continue;
    const prev=tokens[i-1];
    if(i && /^(seat|sheet|ghe|so|number)$/.test(prev)){
      numbered=true;
      continue;
    }
    const afterAmount = (numbered || breaks[i] || !/^\d+$/.test(tokens[i])) &&
      (/^(tram|nghin|ngan|trieu|ruoi|\d+[km])$/.test(prev) ||
        (/^(nghin|ngan|trieu)$/.test(tokens[i-2]) && seats[prev] != null));
    if(afterAmount && !breaks[i] && !/^\d+$/.test(tokens[i])){
      // A final "tám" may be +8 chips or the next actor. Keep both
      // together so skipping this problem cannot release an unbound Call.
      ambiguous.add(i+1);
      continue;
    }
    if(i && !afterAmount && !/^(fold|phau|check|chec|call|con|theo|qua|bai|in|allin|chip|chips|bich|co|ro|tep|chuon|\d{2,})$/.test(prev)
      && !(numbered && /^(bet|raise|cuoc|to)$/.test(prev)))continue;
    breaks.splice(i,1,breaks[i],false);
    words.splice(i,1,"seat",String(seat));
    tokens.splice(i,1,"seat",String(seat));
    numbered=true;
    i++;
  }
  if(!boundary.test(tokens[0]))return null;
  const parts:Part[]=[];
  let start=0;
  let unclear=false;
  for(let i=1;i<=words.length;i++){
    if(i<words.length){
      if(ambiguous.has(i)){unclear=true;continue;}
      if(!boundary.test(tokens[i]))continue;
      const before=tokens.slice(start,i).join(" ");
      if(/^(?:ghe|seat|sheet)(?: so)? \w+$/.test(before) && !/^(ghe|seat|sheet|flop|turn|river)$/.test(tokens[i]))continue;
      if((tokens[i]==="to" && tokens[i-1]==="raise") ||
        (/^(all|allin|tat)$/.test(tokens[i]) && /^(call|theo)$/.test(tokens[i-1])))continue;
    }
    const text=words.slice(start,i).join(" ");
    parts.push(unclear ? {text, problem:"Chưa rõ số chip và số ghế. Đọc lại cả hai lệnh, nói rõ từ ghế."} : classify(text));
    unclear=false;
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
