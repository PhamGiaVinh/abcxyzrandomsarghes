import { describe, expect, it } from "vitest";
import { parseVoiceCommand } from "./parser";
import { pinActionToTurn, interpretWager, wagerChoices } from "./wager";
import { speakChips, promptClips } from "./dealerPrompt";
import { SpeechQueue } from "./speechQueue";

const command = (s: string) => parseVoiceCommand(s, { spokenAmountUnit: 1, amountUnitConfirmed: true })!;
const read = (s: string, pot = 40_000, max = 200_000) => interpretWager(command(s), pot, max);
const event = (transcript: string, providerEventId = "1") => ({
  transcript, providerEventId, isFinal: true, capturedAt: new Date().toISOString(),
});

describe("Wager interpretation", () => {
  it("pins only exact betting actions to a seated actor across all seat numbers",()=>{
    const seats=Array.from({length:10},(_,i)=>i+1);
    for(const actor of seats) {
      const heard=actor%10+1;
      for(const action of ["check","fold","call","bet 12000","raise 1600","all in"]) {
        const raw=command("seat "+heard+" "+action);
        expect(pinActionToTurn(raw,actor,seats)).toBe(true);
        expect(pinActionToTurn(raw,actor,[])).toBe(false);
        expect(pinActionToTurn({...raw,requiresConfirmation:true},actor,seats)).toBe(false);
      }
    }
    expect(pinActionToTurn({...command("seat four call"),kind:"call_floor"},3,seats)).toBe(false);
  });
  it("does not forward an explicit echo after a pin to the next seat",()=>{
    const q=new SpeechQueue();
    const context=(seatNumber:number):Parameters<SpeechQueue["prepareWager"]>[0]=>({
      handId:"h",street:"river",workflowState:"river_action",actionOrder:seatNumber,expectedStateVersion:String(seatNumber),
      actor:{seatNumber,playerId:"p"+seatNumber,playerName:"P"+seatNumber,entryNumber:1,currentStack:10000,currentBet:0},
      dealtSeats:[3,4],actorView:{toCall:0,minRaiseTo:200,legal:{check:true,bet:true,call:false,raise:false,allIn:true,fold:true}},
      handStarted:true,actionStepActive:true,readOnly:false,syncBlocked:false,correctionPending:false,
    });
    q.receive(event("seat four check"));
    q.prepareWager(context(3),1000,"a","a");
    expect(q.take()).toBeUndefined();
    expect(q.review?.prompt).toContain("Ghế 3");
    q.answer(event("xác nhận","confirm"),context(3),1000,"a");
    const step=q.take()!;
    expect(step.turnActorSeat).toBe(3);
    q.saved(step.event.providerEventId,"b");
    q.receive(event("seat 4 check","2"));
    q.prepareWager(context(4),1000,"b","b");
    expect(q.take()).toBeUndefined();
    expect(q.paused).toBe(true);
  });
  it("limits contextual repairs to unambiguous shorthand and impossible digit errors", () => {
    expect(read("seat seven rate 8000",2100,28900)).toBe(8000);
    expect(read("seat 7 raise 80000",2100,28900)).toBe(8000);
    expect(read("raise 30000",2100,28900)).toBe(3000);
    expect(read("raise 30000",2100,60000)).toBe(30000);
    expect(read("bet 30")).toBe(30_000);
    expect(read("bet ba mươi")).toBe(30_000);
    expect(read("bet 30 chip")).toBe(30);
    expect(read("raise 160.000", 800, 29_300)).toBe(1_600);
    expect(read("raise 160000", 800, 200_000)).toBe(160_000);
    expect(read("raise 160 nghìn", 800, 29_300)).toBe(160_000);
    expect(read("raise 400k", 800, 29_300)).toBe(400_000);
    expect(read("raise 1600", 800, 29_300)).toBe(1_600);
    expect(read("bet 30", 40_000, 30_000)).toBe(30);
    expect(read("bet 30", 0)).toBe(30);
    expect(read("call 30")).toBe(30);
  });
  it("filters chip scales against the blind and minimum total before choosing",()=>{
    for (const blind of [20,200,2000,20000]) {
      for (const factor of [10,100,1000]) {
        const legal = blind*4;
        expect(interpretWager(command("raise "+legal*factor),blind*3,blind*20,legal)).toBe(legal);
        expect(interpretWager(command("raise "+legal*factor),blind*3,blind*20,legal+1)).toBe(legal*factor);
      }
    }
    expect(interpretWager(command("raise 30"),40000,50000,35000)).toBe(30);
    expect(interpretWager(command("raise 3"),40000,50000,300)).toBe(3);
    expect(interpretWager(command("bet 80000 chip"),2100,28900,200)).toBe(80000);
  });
  it("offers only plausible and legal alternatives, independent of the seat",()=>{
    for(let seat=1;seat<=10;seat++) {
      expect(wagerChoices(command("seat "+seat+" raise 80000"),2100,28900,2000)).toEqual([8000]);
      expect(wagerChoices(command("seat "+seat+" raise 30000"),2100,64000,2000)).toEqual([30000,3000]);
      expect(wagerChoices(command("seat "+seat+" bet 80000"),2100,28900,200)).toEqual([8000,800]);
    }
  });
  it("repairs an impossible k suffix only with a plausible legal wager",()=>{
    expect(read("bet 120k",16700,63100)).toBe(12000);
    expect(read("bet 120k",16700,163100)).toBe(120000);
    expect(read("bet 120 nghìn",16700,63100)).toBe(120000);
    expect(read("bet 120k",16700,12000)).toBe(120000);
  });
  it("reads chip groups in Vietnamese", () => {
    expect(speakChips(160_000)).toBe("một trăm sáu mươi nghìn");
    expect(speakChips(1_600)).toBe("một nghìn sáu trăm");
    expect(speakChips(2_015_001)).toBe("hai triệu không trăm mười lăm nghìn không trăm lẻ một");
  });
  it("can play each seat and all amount groups without inventing partial speech", () => {
    for (let seat = 1; seat <= 10; seat++) {
      expect(promptClips("Ghế "+seat+", vui lòng đọc lại hành động.")).toHaveLength(2);
    }
    expect(promptClips("Ghế 4 bet một trăm sáu mươi nghìn. Dealer, đúng chưa?"))
      .toEqual(["ghế bốn","cược","một trăm","sáu mươi","nghìn","đúng chưa"]);
    for (const amount of [1, 21, 105, 555, 1_600, 12_345_678, 4_003_018_035, 1_020_000_000_701]) {
      expect(promptClips("Ghế 10 raise lên "+speakChips(amount)+". Dealer, đúng chưa?").join(" "))
        .toBe("ghế mười tố lên "+speakChips(amount)+" đúng chưa");
    }
    expect(promptClips("Ghế 4 bet ???")).toEqual([]);
  });
  it("only cancels selected unsent errors and leaves uncertain writes locked", () => {
    const q = new SpeechQueue();
    q.receive(event("seat 4 raise 400k seat 4 raise 1600 call"));
    const id = q.take()!.event.providerEventId;
    q.reject(id, "amount");
    q.cancelErrors(new Set([id, q.items[1].event.providerEventId]));
    expect(q.items.map(s => s.text)).toEqual(["seat 4 raise 1600", "call"]);
    q.resume();
    const second = q.take()!.event.providerEventId;
    q.reject(second, "network", true);
    q.cancelErrors(new Set([second]));
    expect(q.items).toHaveLength(2);
    expect(q.take()).toBeUndefined();
  });
});

const river = (seatNumber:number):Parameters<SpeechQueue["prepareWager"]>[0] => ({
  handId:"h",street:"river",workflowState:"river_action",actionOrder:1,expectedStateVersion:"1",
  actor:{seatNumber,playerId:"p",playerName:"P",entryNumber:1,currentStack:63100,currentBet:0},
  dealtSeats:[seatNumber,seatNumber%10+1],actorView:{toCall:0,minRaiseTo:200,legal:{check:true,bet:true,call:false,raise:false,allIn:true,fold:true}},
  handStarted:true,actionStepActive:true,readOnly:false,syncBlocked:false,correctionPending:false,
});
it("blocks all 540 mismatches until review, including empty seats",()=>{
  const leaked:string[]=[];
  for(let actor=1;actor<=10;actor++) for(let heard=1;heard<=10;heard++) {
    if(actor===heard) continue;
    for(const action of ["fold","check","call","bet 12000","raise 1600","all in"]){
      const q=new SpeechQueue();
      q.receive(event("seat "+heard+" "+action));
      q.prepareWager(river(actor),16700,"review","turn");
      if(q.take() || !q.review) leaked.push(actor+" "+heard+" "+action);
    }
  }
  expect(leaked.length).toBe(0);
});
it.each(["preflop","flop","turn","river"] as const)("blocks all 540 seat mismatches on %s until confirmed, including empty seats",street=>{
  const leaked:string[]=[];
  for(let actor=1;actor<=10;actor++) for(let heard=1;heard<=10;heard++) {
    if(actor===heard) continue;
    for(const action of ["fold","check","call","bet 12000","raise 1600","all in"]){
      const q=new SpeechQueue();
      q.receive(event("seat "+heard+" "+action));
      const c=river(actor);
      c.street=street;
      c.workflowState=`${street}_action`;
      if(action==="call" || action.startsWith("raise")) {
        c.actorView!.toCall=200;
        c.actorView!.minRaiseTo=400;
        c.actorView!.legal={check:false,bet:false,call:true,raise:true,allIn:true,fold:true};
      }
      q.prepareWager(c,16700,"review","turn");
      q.answer(event("xác nhận","late"),c,16700,"previous-turn");
      if(q.take() || !q.review?.reply) leaked.push(actor+" "+heard+" "+action);
      q.answer(event("xác nhận","confirm"),c,16700,"review");
      const step=q.take();
      if(!step?.reviewed || step.turnActorSeat!==actor || q.take()) leaked.push("confirmation "+actor+" "+heard+" "+action);
    }
  }
  expect(leaked.length).toBe(0);
});
it("requires a fresh literal amount before confirming a downsized wager",()=>{
  const q=new SpeechQueue();
  const c=river(5);
  q.receive(event("seat 5 bet 120k call"));
  q.prepareWager(c,16700,"a","a");
  expect(q.take()).toBeUndefined();
  q.answer(event("seat 5 bet 120k","2"),c,16700,"a");
  q.answer(event("xác nhận","3"),c,16700,"a");
  expect(q.take()).toBeUndefined();
  q.answer(event("seat 5 bet 12000","4"),c,16700,"a");
  q.answer(event("xác nhận","5"),c,16700,"a");
  expect(q.take()?.interpreted).toBe(12000);
  expect(q.items.length).toBe(1);
});

it.each(["check","fold","all in"] as const)("recovers a denied seat correction by rereading the exact %s action",action=>{
  const q=new SpeechQueue(), context=river(5);
  q.receive(event("seat 6 "+action));
  q.prepareWager(context,16700,"a","a");
  q.answer(event("không xác nhận","deny"),context,16700,"a");
  q.answer(event("xác nhận","stale"),context,16700,"a");
  expect(q.take()).toBeUndefined();
  q.answer(event("seat 5 "+action,"retry"),context,16700,"a");
  expect(q.review?.reply?.text).toBe("seat 5 "+action);
  q.answer(event("xác nhận","ok"),context,16700,"a");
  expect(q.take()?.text).toBe("seat 5 "+action);
});
it("does not confirm an incorrect explicit Call amount and permits a correct reread",()=>{
  const q=new SpeechQueue(),context=river(5);
  context.actorView!.toCall=200;
  context.actorView!.legal.call=true;
  context.actorView!.legal.check=false;
  q.receive(event("seat 6 call 300"));
  q.prepareWager(context,16700,"a","a");
  q.answer(event("xác nhận","wrong"),context,16700,"a");
  expect(q.take()).toBeUndefined();
  q.answer(event("seat 5 call 200","retry"),context,16700,"a");
  expect(q.review?.prompt).toContain("Ghế 5 Call hai trăm");
  q.answer(event("xác nhận","accept"),context,16700,"a");
  expect(q.take()?.text).toBe("seat 5 call 200");
});
it("cancels the pending group by voice and ignores a late confirmation",()=>{
  const q=new SpeechQueue(),context=river(5);
  q.receive(event("seat 6 check check"));
  q.prepareWager(context,16700,"a","a");
  q.answer(event("hủy cả nhóm","cancel"),context,16700,"a");
  expect(q.review).toBeUndefined();
  expect(q.items).toHaveLength(0);
  q.answer(event("xác nhận","late"),context,16700,"a");
  expect(q.take()).toBeUndefined();
});

it("cannot accept a final confirmation that lost its spoken negation",()=>{
  const q=new SpeechQueue(),c=river(5);
  q.receive(event("seat 6 check"));
  q.prepareWager(c,16700,"a","a");
  q.preview("không xác nhận");
  q.answer(event("xác nhận","bad"),c,16700,"a");
  q.answer(event("xác nhận","repeat"),c,16700,"a");
  expect(q.take()).toBeUndefined();
  expect(q.review?.reply).toBeUndefined();
});

it("reads back a fresh explicit action after conflicting hypotheses and drops dependent calls",()=>{
  const q=new SpeechQueue(),c=river(5);
  q.preview("ghế 5 bet 12000");
  q.receive(event("ghế 5 bet 120000"));
  q.receive(event("ghế 6 call","later"));
  q.prepareWager(c,16700,"a","a");
  expect(q.review?.prompt).toContain("Ghế 5, vui lòng đọc lại");
  q.answer(event("xác nhận","no"),c,16700,"a");
  expect(q.take()).toBeUndefined();
  q.answer(event("ghế 5 bet 12000","retry"),c,16700,"a");
  expect(q.review?.total).toBe(12000);
  q.answer(event("xác nhận","confirm"),c,16700,"a");
  expect(q.take()?.text).toBe("ghế 5 bet 12000");
  expect(q.items).toHaveLength(1);
});
it("cannot confirm an action from another speaker by saying only yes",()=>{
  const q=new SpeechQueue(),c=river(5);
  q.receive({...event("ghế 5 check"),speakerUncertain:true});
  q.prepareWager(c,16700,"a","a");
  expect(q.review?.reply).toBeUndefined();
  q.answer(event("xác nhận","wrong"),c,16700,"a");
  expect(q.take()).toBeUndefined();
  q.answer(event("ghế 5 check","retry"),c,16700,"a");
  q.answer({...event("xác nhận","other"),speakerUncertain:true},c,16700,"a");
  expect(q.take()).toBeUndefined();
  expect(q.review?.reply).toBeUndefined();
});
