import {parseVoiceCommand} from "./parser";
import {parseVoiceBoardCommand} from "./boardParser";
import {classify, replacement, splitSpeech, type Part} from "./sequence";
import {normalizeTrackerVoiceTranscript as normalize} from "./transcriptHardener";
import type {VoiceTranscriptEvent} from "./types";

export type Step = Part & {event:VoiceTranscriptEvent; received:number; correctionSeat?:number};
export class SpeechQueue {
  items:Step[]=[];
  active?:Step;
  paused=false;
  editing=false;
  uncertain=false;
  notice="";
  last="";
  version?:string;
  private interim = new Map<string, string[]>();
  preview(raw:string) {
    for(const part of splitSpeech(raw)??[]){
      const board=parseVoiceBoardCommand(part.text);
      if(board)this.interim.set(board.street,[...board.newCards]);
    }
  }
  private seen=new Set<string>();

  receive(event:VoiceTranscriptEvent, now=performance.now()) {
    const id=event.providerEventId;
    if(this.seen.has(id))return true;
    this.seen.add(id);
    const interim=this.interim;
    this.interim=new Map();
    const raw=event.transcript.trim();
    const text=normalize(raw);
    if(text==="sua lenh" && this.paused && !this.active){
      this.editing=true;this.notice="Đọc lệnh thay thế";return true;
    }
    if(text==="tiep tuc"){this.resume();return true}
    if(text==="bo lenh"){this.skip();return true}
    if(this.uncertain)return true;
    const first=this.items[0];
    const fix=replacement(raw,first?.text);
    const step=(part:Part,i=0):Step=>({...part,received:now,event:{...event,transcript:part.text,providerEventId:id+":s"+i}});
    if(fix?.part && first && !this.active){
      this.items[0]=step(fix.part);
      this.paused=true;
      this.notice=fix.part.problem??"Đã sửa · Nói “tiếp tục”";
      return true;
    }
    const tail=this.items.at(-1);
    const prefix=tail?.incomplete && tail!==this.active && now-tail.received<4000 && !splitSpeech(raw);
    if(text==="doc lai flop" && first && !this.active && normalize(first.text).startsWith("flop ")){
      this.items[0]=step(classify("flop"));
      this.paused=true;
      this.notice="Đọc lại Flop rồi nói “tiếp tục”";
      return true;
    }
    const parts=splitSpeech(prefix?tail.text+" "+raw:raw);
    if(!parts){
      if(!this.items.length)return false;
      this.notice="Có lệnh chưa rõ. Đọc lại riêng sau khi xử lý hàng đợi.";
      this.paused=true;
      return true;
    }
    for(const part of parts){
      const board=parseVoiceBoardCommand(part.text);
      if(!board)continue;
      const earlier=interim.get(board.street);
      if(!earlier)continue;
      const different=board.newCards.map((card,i)=>card===earlier[i]?0:i+1).filter(Boolean);
      if(different.length)part.problem=different.length===1?"Kiểm tra lại lá "+different[0]:"Đọc lại "+board.street;
    }
    // A spoken correction belongs to the rejected turn, never to the tail.
    // Preserve the original suffix and require an explicit resume.
    if (this.paused && !this.active && first?.correctionSeat != null && !prefix) {
      const part = parts[0];
      const command = parts.length === 1 && part && !part.problem
        ? parseVoiceCommand(part.text, {spokenAmountUnit:1, amountUnitConfirmed:true})
        : null;
      if (command?.spokenSeatNumber === first.correctionSeat && command.riskTier === "EXACT"
        && !command.requiresConfirmation) {
        if (!first.problem && parseVoiceCommand(first.text)?.normalizedTranscript === command.normalizedTranscript) return true;
        this.items[0] = {...step(part), correctionSeat:first.correctionSeat};
        this.editing = false;
        this.notice = "Đã sửa Ghế " + first.correctionSeat + " · Nói “tiếp tục”";
        return true;
      }
      if (this.editing) {
        this.notice = "Đọc riêng hành động cho Ghế " + first.correctionSeat;
        return true;
      }
    }
    if(prefix)this.items.pop();
    if(this.paused && first?.problem && !this.active && !prefix &&
      (this.editing || first.incomplete || /^(flop|river|turn)\b/.test(normalize(first.text)) && normalize(first.text).split(" ")[0]===normalize(raw).split(" ")[0])){
      this.editing=false;
      this.items.shift();
      this.items.unshift(...parts.map(step));
      this.notice="Đã sửa · Nói “tiếp tục”";
    }else this.items.push(...parts.map(step));
    return true;
  }

  take(){
    if(this.active||this.paused||this.uncertain)return;
    const head=this.items[0];
    if(!head)return;
    if(head.problem){
      this.notice=head.problem;
      this.paused=!head.incomplete || this.items.length>1;
      return;
    }
    this.notice="";
    delete head.correctionSeat;
    this.active=head;
    return head;
  }

  reject(id:string,reason:string,uncertain=false,correctionSeat?:number){
    if(this.active?.event.providerEventId!==id)return;
    this.active.problem=reason;
    if (!uncertain) this.active.correctionSeat=correctionSeat;
    this.active=undefined;
    this.paused=true;
    this.uncertain=uncertain;
    this.notice=reason;
  }

  saved(id:string,version:string){
    if(this.active?.event.providerEventId!==id)return;
    this.last=this.active.text;
    // Unsupported User Timing APIs must never prevent advancing a saved step.
    try {
      performance.measure?.("tracker.voice.final_to_receipt",{start:this.active.received,end:performance.now()});
    } catch { /* optional diagnostic */ }
    this.version=version;
    this.active=undefined;
    this.items.shift();
  }

  skip(){
    if(!this.active&&!this.uncertain&&this.items.length){
      this.items.shift();
      this.editing=false;
      this.paused=true;
      this.notice="Đã bỏ lệnh · Nói “tiếp tục”";
    }
  }
  undo(){
    if(this.uncertain||this.items.length<=(this.active?1:0))return;
    this.items.pop();
    if(!this.items.length)this.resume();
    this.notice="Đã bỏ lệnh cuối";
  }
  resume(){
    if(!this.uncertain&&!this.items[0]?.problem){
      this.paused=false;
      this.notice="";
    }
  }
}
