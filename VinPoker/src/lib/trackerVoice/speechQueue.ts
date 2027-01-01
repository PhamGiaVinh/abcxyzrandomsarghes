import {parseVoiceCommand} from "./parser";
import {parseVoiceBoardCommand} from "./boardParser";
import {classify, hasVoiceNegation, replacement, splitSpeech, type Part} from "./sequence";
import {normalizeTrackerVoiceTranscript as normalize} from "./transcriptHardener";
import type {VoiceProposalContext, VoiceTranscriptEvent} from "./types";
import {resolveVoiceProposal} from "./proposal";
import {pinActionToTurn,wagerChoices} from "./wager";
import {speakChips} from "./dealerPrompt";

export type Step = Part & {
  event:VoiceTranscriptEvent; received:number; correctionSeat?:number;
  reread?:boolean;
  turnActorSeat?:number; displayText?:string; reviewed?:boolean; changed?:boolean; interpreted?:number; turnAtReview?:string;
};
type Review = {
  turn:string; actorTurn:string; seat:number; original?:number; kind:string; seatMismatch?:boolean;
  reread?:boolean;
  prompt:string; choices:number[]; reply?:Step; total?:number;
};

const labels:Record<string,string>={check:"Check",fold:"Fold",call:"Call",all_in:"All-in",bet_to:"Bet",raise_to:"Raise"};
function seatPrompt(seat:number,kind:string,amount?:number|null) {
  return "Ghế "+seat+" "+labels[kind]+(amount?" "+speakChips(amount):"")+" đúng không?";
}

function wager(step: Step, context: VoiceProposalContext, pot: number) {
  const raw = parseVoiceCommand(step.text, {spokenAmountUnit:1, amountUnitConfirmed:true});
  const actor = context.actor;
  const recovered = raw && actor && pinActionToTurn(raw,actor.seatNumber,context.dealtSeats);
  const command = recovered ? {...raw,spokenSeatNumber:actor.seatNumber} : raw;
  if (!actor || !command || !command.amount?.value || command.amount.ambiguous
    || command.requiresConfirmation || command.riskTier !== "EXACT"
    || (command.spokenSeatNumber !== null && command.spokenSeatNumber !== actor.seatNumber)
    || (command.kind !== "bet_to" && command.kind !== "raise_to")) return;
  const choices = wagerChoices(command, pot, actor.currentBet + actor.currentStack, context.actorView?.minRaiseTo);
  const total = choices[0] ?? command.amount.value;
  if (!total) return;
  const proposal = resolveVoiceProposal({...command, amount:{...command.amount, value:total}}, context, true);
  return {kind:command.kind, recovered, seat:command.spokenSeatNumber, total, choices, proposal, heard:command.amount.value};
}
// A clipped "12.0" is not an amount. It may be superseded by a later
// complete reading for the same seat and action, never submitted itself.
function clippedKind(step:Step, seat:number) {
  const text=normalize(step.text);
  if (!/\b(?:bet|raise|cuoc|to) \d+[.]0$/.test(text)) return;
  const parsed=parseVoiceCommand(text.slice(0,-2),{spokenAmountUnit:1,amountUnitConfirmed:true});
  if(parsed && parsed.spokenSeatNumber===seat && parsed.riskTier==="EXACT"
    && (parsed.kind==="bet_to" || parsed.kind==="raise_to")) return parsed.kind;
}

export class SpeechQueue {
  items:Step[]=[];
  active?:Step;
  paused=false;
  editing=false;
  uncertain=false;
  notice="";
  last="";
  version?:string;
  review?:Review;
  private invalidWager = false;
  private pendingNegation = false;
  private selected = new Set<string>();

  isSelected(id:string) { return this.selected.has(id); }
  get selectedCount() { return this.selected.size; }
  selectError(id:string) {
    if (this.uncertain || !this.items.some(s=>s.problem && s.event.providerEventId===id)) return;
    if (!this.selected.delete(id)) this.selected.add(id);
  }
  cancelErrors(ids:ReadonlySet<string> = this.selected) {
    if (this.uncertain || this.active || this.review) return;
    const first = this.items[0];
    this.items = this.items.filter(s=>!s.problem || !ids.has(s.event.providerEventId));
    this.selected.clear();
    if (this.items[0] !== first) {
      this.invalidWager = false;
      this.editing = false;
      this.resume();
    }
  }

  private lastExplicit?: {seat:number; kind:string; value?:number|null; pinned:boolean};

  // Evaluate at dequeue time, never against the actor who started the sentence.
  prepareWager(context:VoiceProposalContext, pot:number, turn:string, actorTurn:string) {
    const first = this.items[0];
    if (!first || !context.actor || this.review || this.uncertain || this.active
      || first.reviewed || this.editing) return;
    const seat = context.actor.seatNumber;
    if(first.reread){
      this.paused=true;
      this.review={seat,turn,actorTurn,kind:"",reread:true,choices:[],
        prompt:"Ghế "+seat+", vui lòng đọc lại hành động."};
      return;
    }
    const raw=parseVoiceCommand(first.text,{spokenAmountUnit:1,amountUnitConfirmed:true});
    if (raw && raw.spokenSeatNumber!=null) {
      const heard={seat:raw.spokenSeatNumber,kind:raw.kind,value:raw.amount?.value};
      const pin=pinActionToTurn(raw,seat,context.dealtSeats);
      // A repeat may now name the correct actor after the previous correction.
      const prev=this.lastExplicit;
      if (prev && (prev.pinned || pin) && prev.seat===heard.seat && prev.kind===heard.kind && prev.value===heard.value) {
        first.problem=this.notice="Có thể trùng lệnh vừa ghi. Chọn Sửa lệnh rồi đọc lại không kèm số ghế hoặc bỏ lệnh.";
        this.paused=true;
        return;
      }
      if (pin && !first.problem && !this.paused) {
        first.turnActorSeat=seat;
        first.displayText="Ghế "+seat+" · "+labels[raw.kind]+(heard.value?" "+heard.value.toLocaleString("vi-VN"):"");
        const bet = wager(first,context,pot);
        const reread = bet ? (!bet.proposal.ok || bet.total !== bet.heard || bet.choices.length>1
          || (pot>0 && bet.total-context.actor.currentBet>=3*pot))
          : !resolveVoiceProposal({...raw,spokenSeatNumber:seat},context,true).ok;
        this.paused=true;
        this.review={seat,turn,actorTurn,kind:raw.kind,original:heard.value ?? undefined,
          seatMismatch:true, choices:bet?.choices??[], reply:reread?undefined:first,
          total:reread?undefined:heard.value ?? undefined,
          prompt:reread ? "Ghế "+seat+", vui lòng đọc lại hành động."
            : seatPrompt(seat,raw.kind,heard.value)};
        return;
      }
    }
    const clipped = clippedKind(first,seat);
    if ((this.paused || first.problem) && !this.invalidWager && !clipped) return;
    const current = clipped ? undefined : wager(first,context,pot);
    if (!current && !clipped) return;
    if (!current || current.proposal.ok === false) {
      if (current && current.proposal.ok===false && current.proposal.code !== "amount_out_of_range" && current.proposal.code !== "raise_too_small") return;
      const kind=current?.kind ?? clipped;
      // A fresh same-seat correction may follow multiple impossible
      // readings. A seatless retry is allowed only for this same turn and kind.
      for (let i=1; i<this.items.length; i++) {
        const next=this.items[i];
        if (clippedKind(next,seat)===kind) continue;
        if (next.problem) break;
        const correction=wager(next,context,pot);
        if (!correction || correction.kind!==kind || (correction.seat==null && !clipped)) break;
        if (correction.proposal.ok === false) {
          if (["amount_out_of_range","raise_too_small"].includes(correction.proposal.code)) continue;
          break;
        }
        this.items.splice(0,i);
        this.selected.clear();
        this.invalidWager = this.editing = this.paused = false;
        this.prepareWager(context,pot,turn,actorTurn);
        return;
      }
      this.invalidWager = this.paused = true;
      first.problem = current?.proposal.ok===false ? current.proposal.message : "Số chip bị ngắt. Đọc lại hành động và số chip.";
      this.notice = first.problem;
      return;
    }
    if (current.recovered || current.total !== current.heard) first.interpreted = current.total;
    if (current.recovered) first.displayText = "Ghế "+seat+" · "+(current.kind==="bet_to"?"Bet ":"Raise ")+current.total.toLocaleString("vi-VN");
    if (current.heard > current.total || current.choices.length > 1 || (pot > 0 && current.total - context.actor.currentBet >= 3 * pot)) {
      this.paused = true;
      this.review = {seat,turn,actorTurn,original:current.heard,kind:current.kind,choices:current.choices,
        prompt:"Ghế "+seat+", vui lòng đọc lại hành động."};
      return;
    }
    // An echo with a different spelling can only duplicate an explicit seat
    // immediately adjacent to this wager. Never coalesce unnumbered actions.
    if (current.seat === seat) {
      while (this.items[1] && !this.items[1].problem) {
        const echo = wager(this.items[1],context,pot);
        if (!echo || echo.recovered || current.recovered || echo.seat !== seat || echo.kind !== current.kind || echo.heard !== current.heard) break;
        this.items.splice(1,1);
      }
    }
  }

  answer(event:VoiceTranscriptEvent, context:VoiceProposalContext, pot:number, turn:string) {
    const pending = this.review;
    if (!pending || this.seen.has(event.providerEventId) || !event.isFinal) return;
    this.seen.add(event.providerEventId);
    if (pending.turn !== turn || pending.seat !== context.actor?.seatNumber) return;
    const conflict=this.consumeConflict(event.transcript);
    this.interim.clear();
    const response = conflict || event.speakerUncertain ? "" : normalize(event.transcript);
    if (response==="huy ca nhom" || (this.items.length===1 && ["huy","huy lenh"].includes(response))) {
      this.cancelReview();
      return;
    }
    if (response==="xac nhan") {
      this.confirmWager(turn);
      return;
    }
    if (response==="tiep tuc") return;
    const parts = conflict || event.speakerUncertain ? null : splitSpeech(event.transcript);
    if (parts?.length === 1 && !parts[0].problem) {
      const reply = {...parts[0],event:{...event,transcript:parts[0].text},received:performance.now()};
      if (pending.reread || (pending.seatMismatch && pending.kind!=="bet_to" && pending.kind!=="raise_to")) {
        const raw=parseVoiceCommand(reply.text,{spokenAmountUnit:1,amountUnitConfirmed:true});
        if (raw && raw.spokenSeatNumber===pending.seat && (pending.reread || raw.kind===pending.kind)
          && labels[raw.kind] && raw.kind!=="bet_to" && raw.kind!=="raise_to"
          && raw.riskTier==="EXACT" && !raw.requiresConfirmation && resolveVoiceProposal(raw,context,true).ok) {
          const total=raw.amount?.value ?? undefined;
          this.review={...pending,kind:raw.kind,reply,total,prompt:seatPrompt(pending.seat,raw.kind,total)};
          this.notice="";
          return;
        }
      }
      const parsed = wager(reply,context,pot);
      if (parsed?.proposal.ok && parsed.total===parsed.heard && !parsed.recovered && parsed.seat === pending.seat && (pending.reread || parsed.kind === pending.kind)) {
        const action = parsed.kind === "bet_to" ? "bet" : "raise lên";
        const prompt = "Ghế "+pending.seat+" "+action+" "+speakChips(parsed.total)+". Dealer, đúng chưa?";
        this.review = {...pending, kind:parsed.kind, reply, total:parsed.total, prompt};
        this.notice = "";
        return;
      }
    }
    if (pending.reply) {
      this.review = {...pending, reply:undefined, total:undefined,
        prompt:"Ghế "+pending.seat+", vui lòng đọc lại hành động."};
    }
    this.notice = "Đọc riêng số ghế, hành động và số chip hoặc hủy lệnh.";
  }

  confirmWager(turn:string) {
    const pending = this.review;
    if (!pending?.reply || pending.turn !== turn || this.active || this.uncertain) return;
    const changed = !!pending.reread || pending.total !== pending.original;
    this.items[0] = {...pending.reply,reviewed:true,changed,interpreted:pending.total,
      turnAtReview:pending.actorTurn};
    if (changed) this.items.splice(1);
    this.review = undefined;
    this.interim.clear();
    this.selected.clear();
    this.resume();
  }

  cancelReview() {
    if (!this.review || this.uncertain || this.active) return;
    this.review = undefined;
    this.hypotheses.clear();
    this.conflict="";
    this.items = [];
    this.interim.clear();
    this.selected.clear();
    this.resume();
    this.notice = "Đã hủy. Đọc lại từ ghế đang tới lượt.";
  }
  private interim = new Map<string, string[]>();
  private hypotheses = new Map<number, {kind:string;seat?:number;amount?:number}>();
  private conflict = "";

  // Do not retain the entire interim transcript (it may contain private cards).
  private inspectActions(parts:Part[], final=false) {
    parts.forEach((part,index)=>{
      if(part.problem)return;
      const action=parseVoiceCommand(part.text,{spokenAmountUnit:1,amountUnitConfirmed:true});
      if(!action || action.requiresConfirmation || !labels[action.kind])return;
      const previous=this.hypotheses.get(index);
      const seat=action.spokenSeatNumber??undefined;
      const amount=action.amount?.value??undefined;
      if(previous){
        if(previous.kind!==action.kind || (previous.seat && (seat || final) && previous.seat!==seat)){
          this.conflict="Mic nghe khác ghế hoặc hành động. Đọc lại cả nhóm.";
        } else if(previous.amount && amount && previous.amount!==amount &&
          !(previous.amount<100 && String(amount).startsWith(String(previous.amount)))){
          this.conflict="Mic nghe hai mức cược. Đọc lại cả nhóm.";
        }
      }
      this.hypotheses.set(index,{kind:action.kind,seat:seat??previous?.seat,amount:amount??previous?.amount});
    });
  }

  private consumeConflict(raw:string) {
    if(this.hypotheses.size)this.inspectActions(splitSpeech(raw)??[],true);
    const problem=this.conflict;
    this.hypotheses.clear();
    this.conflict="";
    return problem;
  }
  preview(raw:string) {
    if(hasVoiceNegation(normalize(raw)))this.conflict="Có lời phủ định. Đọc lại cả nhóm.";
    const parts=splitSpeech(raw)??[];
    this.inspectActions(parts);
    for(const part of parts){
      const board=parseVoiceBoardCommand(part.text);
      if(board){
        const prior=this.interim.get(board.street);
        this.interim.set(board.street,board.newCards.map((card,i)=>prior && prior[i]!==card?"?":card));
      }
    }
  }
  private seen=new Set<string>();

  receive(event:VoiceTranscriptEvent, now=performance.now()) {
    if (this.review || this.items[0]?.changed) return true;
    const id=event.providerEventId;
    if(this.seen.has(id))return true;
    this.seen.add(id);
    const interim=this.interim;
    this.interim=new Map();
    const raw=event.transcript.trim();
    const text=normalize(raw);
    const conflict=this.consumeConflict(raw);
    if(conflict || event.speakerUncertain){
      const parts=splitSpeech(raw);
      const single=parts?.length===1 && !parts[0].problem && parseVoiceCommand(parts[0].text);
      const reread=!!(single && labels[single.kind]);
      const problem=conflict || "Chưa rõ người nói. Dealer vui lòng đọc lại.";
      this.items.push({text:raw,problem,reread,received:now,event:{...event,providerEventId:id+":s0"}});
      return true;
    }
    // A provider can finalize "ghế 3 đừng" and "fold" separately. A
    // cancellation between them must not turn the orphan verb into a bet.
    const followsNegation=this.pendingNegation;
    this.pendingNegation=/\b(?:dung|chua(?: den ghe (?:so )?\w+)?|khoan(?: da)?|khong(?: phai)?|not|never|don['’]?t|no)$/.test(text);
    if(followsNegation && !/^(?:seat|ghe|sua)\b/.test(text)){
      this.notice="Đã bỏ phần sau câu phủ định. Đọc lại cả ghế và hành động.";
      return true;
    }
    if(this.uncertain)return true;
    if(text==="sua lenh" && this.paused && !this.active){
      this.editing=true;this.notice="Đọc lệnh thay thế";return true;
    }
    if(text==="tiep tuc"){this.resume();return true}
    if(text==="bo lenh"){this.skip();return true}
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
    if (parts?.length===1 && tail && !tail.problem) {
      const latest=parseVoiceCommand(parts[0].text);
      if (latest?.spokenSeatNumber && (latest.kind==="bet_to" || latest.kind==="raise_to")
        && latest.normalizedTranscript===parseVoiceCommand(tail.text)?.normalizedTranscript) return true;
    }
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
      const original=parseVoiceCommand(first.text,{spokenAmountUnit:1,amountUnitConfirmed:true});
      // Only a new, matching repeat can clear an isolated seat mismatch.
      // The original wrong-seat event is never sent on the other seat.
      if (this.items.length===1 && !this.editing && first.problem && original
        && original.spokenSeatNumber!=null && original.spokenSeatNumber!==first.correctionSeat
        && first.correctionSeat>=1 && first.correctionSeat<=10
        && command && (command.spokenSeatNumber===null || command.spokenSeatNumber===first.correctionSeat)
        && command.kind===original.kind && command.amount?.value===original.amount?.value
        && command.riskTier==="EXACT" && !command.requiresConfirmation) {
        this.items[0]=step(part);
        this.selected.clear();
        this.resume();
        return true;
      }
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
      this.invalidWager=false;
      this.selected.clear();
      this.editing=false;
      this.items.shift();
      this.items.unshift(...parts.map(step));
      this.notice="Đã sửa · Nói “tiếp tục”";
    }else this.items.push(...parts.map(step));
    return true;
  }

  take(){
    if(this.active||this.paused||this.uncertain||this.review)return;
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
    const raw=parseVoiceCommand(this.active.text,{spokenAmountUnit:1,amountUnitConfirmed:true});
    this.lastExplicit=raw && raw.spokenSeatNumber!=null
      ? {seat:raw.spokenSeatNumber,kind:raw.kind,value:raw.amount?.value,pinned:this.active.turnActorSeat!=null}
      : undefined;
    this.last=this.active.displayText ?? this.active.text;
    if (!this.active.displayText && this.active.interpreted && this.active.interpreted !== parseVoiceCommand(this.active.text)?.amount?.value)
      this.last += " → " + this.active.interpreted.toLocaleString("vi-VN");
    // Unsupported User Timing APIs must never prevent advancing a saved step.
    try {
      performance.measure?.("tracker.voice.final_to_receipt",{start:this.active.received,end:performance.now()});
    } catch { /* optional diagnostic */ }
    this.version=version;
    this.active=undefined;
    this.items.shift();
  }

  skip(){
    if(this.review)return;
    if(!this.active&&!this.uncertain&&this.items.length){
      this.invalidWager=false;
      this.selected.clear();
      this.items.shift();
      this.editing=false;
      this.paused=true;
      this.notice="Đã bỏ lệnh · Nói “tiếp tục”";
    }
  }
  undo(){
    if(this.review){this.cancelReview();return;}
    if(this.uncertain||this.items.length<=(this.active?1:0))return;
    const last=this.items.pop();
    if(last)this.selected.delete(last.event.providerEventId);
    if(!this.items.length)this.invalidWager=false;
    if(!this.items.length)this.resume();
    this.notice="Đã bỏ lệnh cuối";
  }
  resume(){
    if(!this.review&&!this.uncertain&&!this.items[0]?.problem){
      this.paused=false;
      this.notice="";
    }
  }
}
