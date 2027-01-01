import {parseVoiceBoardCommand} from "./boardParser";
import { buildGeminiTranscribeProfile, voiceSilence } from "./geminiTranscribeProfile";
import {describe,it,expect} from "vitest";
import {splitSpeech,replacement} from "./sequence";
import {SpeechQueue} from "./speechQueue";

const say=(transcript:string,providerEventId="1")=>({transcript,providerEventId,isFinal:true,capturedAt:new Date().toISOString()});
describe("Continuous speech",()=>{
  it("can repeat an isolated mismatched 7/8 action without the misheard seat",()=>{
    const q=new SpeechQueue();
    q.receive(say("seat eight raise 3000"));
    q.reject(q.take()!.event.providerEventId,"wrong seat",false,7);
    q.receive(say("raise 3000","repeat"));
    expect(q.take()?.text).toBe("raise 3000");
    expect(splitSpeech("7 rate 8000 8 call")?.map(p=>p.text)).toEqual(["seat 7 rate 8000","seat 8 call"]);
  });
  it.each([
    ["fold fold raise 500 call",4],
    ["call flop K cơ Q rô 2 bích check check turn át tép",5],
    ["ghế ba bet hai nghìn năm trăm ghế 4 call",2],
    ["seat 3 bet 1000 chip call river 9 rô check bet 2000 fold",6],
    ["raise to 400 call all in",2],
  ] as const)("segments %s",(raw,count)=>{
    const parts=splitSpeech(raw)!;
    expect(parts).toHaveLength(count);
    expect(parts.filter(p=>p.problem)).toEqual([]);
  });
  it("keeps repeat words and blocks unknown amounts",()=>{
    const q=new SpeechQueue();
    q.receive(say("check check bet ??? call"));
    q.receive(say("check check bet ??? call"));
    expect(q.items).toHaveLength(4);
    for(let i=0;i<2;i++){
      const next=q.take()!;
      expect(next.text).toBe("check");
      expect(q.take()).toBeUndefined();
      q.saved(next.event.providerEventId,"v"+i);
    }
    expect(q.take()).toBeUndefined();
    q.receive(say("bet 2500","2"));
    expect(q.take()).toBeUndefined();
    q.receive(say("tiếp tục","3"));
    expect(q.take()?.text).toBe("bet 2500");
    expect(q.items[1].text).toBe("call");
  });
  it("cancels pending speech before attempting to undo a persisted action",()=>{
    const q=new SpeechQueue();
    q.receive(say("fold call fold"));
    const current=q.take()!;
    q.undo();q.undo();q.undo();
    expect(q.items).toEqual([current]);
    q.saved(current.event.providerEventId,"after");
    expect(q.items).toHaveLength(0);
  });
  it("keeps ten actions in order through a correction and a delayed receipt",()=>{
    const q=new SpeechQueue();
    q.receive(say("fold fold check fold fold fold call check check fold"));
    for(let n=0;n<10;n++){
      let step=q.take()!;
      if(n===2){
        q.reject(step.event.providerEventId,"Sai lượt");
        q.receive(say("sửa lệnh","edit"));
        q.receive(say("call","fix"));
        expect(q.take()).toBeUndefined();
        q.receive(say("tiếp tục","go"));
        step=q.take()!;
        expect(step.text).toBe("call");
      }
      q.saved("old","old");
      expect(q.items.length).toBe(10-n);
      q.saved(step.event.providerEventId,"v"+n);
    }
    expect(q.items).toHaveLength(0);
  });
  it("maps 100 Vietnamese flop transcripts to the exact ordered ranks and suits",()=>{
    const names=["hai","ba","bốn","năm","sáu","bảy","tám","chín","mười","bồi","đầm","già","át"];
    const suits=["bích","cơ","rô","tép"];
    for(let i=0;i<100;i++){
      const cards=[i%52,(i+1)%52,(i+2+Math.floor(i/52))%52];
      const spoken=cards.map(c=>names[Math.floor(c/4)]+" "+suits[c%4]).join(", ");
      const expected=cards.map(c=>"23456789TJQKA"[Math.floor(c/4)]+"shdc"[c%4]);
      const [board,action]=splitSpeech("flop "+spoken+", check")!;
      expect(parseVoiceBoardCommand(board.text)?.newCards,spoken).toEqual(expected);
      expect(action.text).toBe("check");
    }
  });
  it("uses the configured silence trial only for approved durations",()=>{
    for(const n of [200,300,600,1,undefined]){
      const ms=voiceSilence(n);
      expect(buildGeminiTranscribeProfile("vi_en",ms).config.realtimeInputConfig)
        .toMatchObject({automaticActivityDetection:{silenceDurationMs:n===200||n===300?n:600}});
    }
  });
  it("holds conflicting complete hypotheses even if both boards are legal",()=>{
    const q=new SpeechQueue();
    q.preview("flop K cơ Q rô át bích");
    q.receive(say("flop K cơ Q rô át tép check"));
    expect(q.take()).toBeUndefined();
    expect(q.notice).toContain("lá 3");
    q.receive(say("lá ba át bích","fix"));
    q.resume();
    expect(q.take()?.text).toBe("flop K cơ Q rô at bich");
  });
  it("assembles board fragments and preserves the following check",()=>{
    const q=new SpeechQueue();
    q.receive(say("flop K cơ"));
    expect(q.take()).toBeUndefined();
    q.receive(say("Q rô","2"));
    q.receive(say("2 tép check","3"));
    expect(q.take()?.text).toBe("flop K cơ Q rô 2 tép");
    expect(q.items[1].text).toBe("check");
  });
  it("holds ambiguous card for a single replacement",()=>{
    const q=new SpeechQueue();
    q.receive(say("flop K cơ Q rô Q rô check"));
    expect(q.take()).toBeUndefined();
    q.receive(say("lá ba át bích","2"));
    expect(q.take()).toBeUndefined();
    q.resume();
    expect(q.take()?.text).toBe("flop K cơ Q rô at bich");
    expect(replacement("sửa turn thành át tép")?.card).toBe("Ac");
  });
  it("doesn't repeat an uncertain write or consume a new hand",()=>{
    const q=new SpeechQueue();
    q.receive(say("fold fold"));
    q.reject(q.take()!.event.providerEventId,"network",true);
    q.resume();q.skip();q.undo();
    expect(q.take()).toBeUndefined();
    expect(q.items).toHaveLength(2);
    expect(splitSpeech("kết thúc ván số 6 bắt đầu hand số 7")).toBeNull();
    expect(splitSpeech("fold đến button")?.[0].problem).toBeTruthy();
    expect(splitSpeech("ghế 5 cầm K cơ Q rô")).toBeNull();
  });
});

describe("Wrong-seat recovery",()=>{
  it("recovers isolated repeats across all 90 ordered seat mismatches",()=>{
    for(let seat=1;seat<=10;seat++) for(let wrong=1;wrong<=10;wrong++){
      if (seat===wrong) continue;
      for(const action of ["check","fold","call","bet 8000","raise 3000","all in"]){
        const q=new SpeechQueue();
        q.receive(say("seat "+wrong+" "+action));
        q.reject(q.take()!.event.providerEventId,"wrong seat",false,seat);
        q.receive(say(action,"repeat"));
        expect(q.take()?.text).toBe(action);
        expect(q.take()).toBeUndefined();
      }
    }
  });
  it("replaces the rejected head once and preserves later commands until resume",()=>{
    const q=new SpeechQueue();
    q.receive(say("seat 4 fold seat 1 raise 200"));
    q.reject(q.take()!.event.providerEventId,"wrong seat",false,5);
    q.receive(say("ghế số năm fold.","fix"));
    q.receive(say("seat five fold","repeat"));
    expect(q.items.map(i=>i.text)).toEqual(["ghế số năm fold.","seat 1 raise 200"]);
    expect(q.take()).toBeUndefined();
    q.receive(say("tiếp tục","go"));
    expect(q.take()?.event.providerEventId).toBe("fix:s0");
  });
  it("does not substitute another seat or infer a seat while blocked",()=>{
    const q=new SpeechQueue();
    q.receive(say("seat 4 fold"));
    q.reject(q.take()!.event.providerEventId,"wrong seat",false,5);
    q.receive(say("seat 7 fold","wrong"));
    q.receive(say("fold","implicit"));
    q.resume();
    expect(q.take()).toBeUndefined();
    expect(q.items[0].problem).toBe("wrong seat");
  });
});
it("binds bare seats without taking a raise amount or board rank",()=>{
  for(const raw of ["4 fold 5 fold 6 raise 500 7 call","bốn fold năm fold sáu raise 500 bảy call"]){
    expect(splitSpeech(raw)).toEqual(["seat 4 fold","seat 5 fold","seat 6 raise 500","seat 7 call"].map(text=>({text})));
  }
  expect(splitSpeech("seat 4 fold 5 fold")).toEqual([{text:"seat 4 fold"},{text:"seat 5 fold"}]);
  expect(splitSpeech("raise 500 call")).toEqual([{text:"raise 500"},{text:"call"}]);
  expect(splitSpeech("turn 7 bích 5 check")).toEqual([{text:"turn 7 bích"},{text:"seat 5 check"}]);
  expect(splitSpeech("6 raise 7 call")?.[0].problem).toBeTruthy();
});

describe("Negated speech", () => {
  it.each(["ghế 3 đừng fold", "ghế 3 chưa call", "seat 3 do not fold", "ghế 3 không phải raise 400"])("does not leave executable actions after skipping %s", raw => {
    const q = new SpeechQueue();
    expect(q.receive(say(raw))).toBe(true);
    expect(q.take()).toBeFalsy();
    q.skip();
    q.resume();
    expect(q.take()).toBeFalsy();
  });
});

it.each(["ghế 3 đừng","seat 3 do not","ghế 3 chưa"])("cannot detach a final after %s",prefix=>{
  const q=new SpeechQueue();
  q.receive(say(prefix,"prefix"));
  q.take();
  q.receive(say("fold","suffix"));
  q.skip();
  q.resume();
  expect(q.take()).toBeUndefined();
  q.receive(say("seat 3 call","new"));
  expect(q.take()?.text).toBe("seat 3 call");
});

describe("V4 spoken boundaries", () => {
  it.each([", ", "; ", " , "])("separates the last seat at %s", separator => {
    expect(splitSpeech("Bốn fold, năm call, bảy raise một nghìn sáu trăm"+separator+"tám call"))
      .toEqual(["seat 4 fold","seat 5 call","seat 7 raise một nghìn sáu trăm","seat 8 call"].map(text=>({text})));
  });
  it("holds the wager when the last word can also be a seat",()=>{
    const q=new SpeechQueue();
    q.receive(say("bảy raise một nghìn sáu trăm tám call"));
    expect(q.take()).toBeFalsy();
  });
  it("keeps explicit units and lẻ with the wager",()=>{
    expect(splitSpeech("bảy raise một nghìn sáu trăm lẻ tám chip, ghế tám call")?.[0].text)
      .toBe("seat 7 raise một nghìn sáu trăm lẻ tám chip");
  });
  it.each(["Ghế ba đừng fold","Khoan, chưa Call","Đừng Check","Không phải Raise","Không xác nhận","Chưa đến ghế 5","Khoan đã","Ghế 5 không Call đâu"])("blocks %s",raw=>{
    const parts=splitSpeech(raw);
    expect(parts).toHaveLength(1);
    expect(parts?.[0].problem).toBeTruthy();
  });
  it.each(["khoan đã","chưa đến ghế 5"])("keeps split negation across skip for %s",prefix=>{
    const q=new SpeechQueue();
    q.receive(say(prefix)); q.take(); q.skip(); q.resume();
    q.receive(say("fold","next"));
    expect(q.take()).toBeFalsy();
  });
});

describe("V4 contradicting hypotheses",()=>{
  it.each([
    ["ghế 5 call","ghế 5 fold"],
    ["ghế 5 đừng","fold"],
    ["ghế 5 bet 12000","ghế 5 bet 120000"],
    ["ghế 7 check","ghế 8 check"],
    ["ghế 5 fold ghế 7 check","ghế 5 call ghế 7 check"],
  ])("holds %s when final changes to %s",(draft,final)=>{
    const q=new SpeechQueue();
    q.preview(draft);
    q.receive(say(final));
    expect(q.take()).toBeUndefined();
    expect(q.paused).toBe(true);
    expect(q.items[0]?.problem).toBeTruthy();
    q.skip();q.resume();
    expect(q.take()).toBeUndefined();
  });
  it("accepts a growing amount and keeps two identical checks",()=>{
    const q=new SpeechQueue();
    q.preview("ghế 5 bet 12");
    q.receive(say("ghế 5 bet 12000"));
    expect(q.take()?.text).toBe("ghế 5 bet 12000");
    const two=new SpeechQueue();
    two.preview("check");two.receive(say("check check"));
    expect(two.items.map(x=>x.text)).toEqual(["check","check"]);
  });
  it("keeps an interim board conflict across later interim revisions",()=>{
    const q=new SpeechQueue();
    q.preview("turn át bích");q.preview("turn át tép");q.receive(say("turn át tép"));
    expect(q.take()).toBeUndefined();
  });
});

it("does not run a control command when the provider split off its negation",()=>{
  const q=new SpeechQueue();
  q.receive(say("ghế 3 đừng"));
  q.take();
  q.receive(say("bỏ lệnh","control"));
  expect(q.items).toHaveLength(1);
  expect(q.take()).toBeUndefined();
});
it("will not revive a prior seat when the final omits the number",()=>{
  const q=new SpeechQueue();
  q.preview("ghế 7 check");
  q.receive(say("check"));
  expect(q.take()).toBeUndefined();
});
