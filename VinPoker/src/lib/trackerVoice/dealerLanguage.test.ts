import {it,expect} from "vitest";
import {parseVoiceCommand} from "./parser";
import {parseTrackerVoiceCommand} from "../../../supabase/functions/_shared/trackerVoiceParser";
import {parseVoiceBoardCommand} from "./boardParser";
import {splitSpeech} from "./sequence";

const options={spokenAmountUnit:1,amountUnitConfirmed:true};
const ranks=["hai","ba","bốn","năm","sáu","bảy","tám","chín","mười","bồi","đầm","già","át"];
const suits=["bích","cơ","rô","tép"];
it("preserves each of 52 cards through a board followed by a check",()=>{
  for(const [i,rank] of ranks.entries()) for(const [j,suit] of suits.entries()){
    const [board,check]=splitSpeech("turn "+rank+" "+suit+" check")!;
    expect(parseVoiceBoardCommand(board.text)?.newCards).toEqual(["23456789TJQKA"[i]+"shdc"[j]]);
    expect(check).toEqual({text:"check"});
  }
});
it.each([["ách chuồn","Ac"],["xì bích","As"],["ca cơ","Kh"],["quy rô","Qd"],["tư tép","4c"],["A dô","Ad"]])("reads %s only in card position",(spoken,card)=>{
  expect(parseVoiceBoardCommand("river "+spoken)?.newCards).toEqual([card]);
  expect(parseVoiceCommand(spoken,options)).toBeNull();
});
it.each([
  ["một nghìn sáu",1600],["hai nghìn năm trăm",2500],["hai ngàn rưỡi",2500],["mười hai K",12000],
  ["một triệu hai",1200000],["một triệu hai trăm nghìn",1200000],["ba nghìn",3000],["tám nghìn",8000],
  ["một trăm sáu mươi nghìn",160000],["bốn trăm",400],["mười hai nghìn",12000],
] as const)("preserves %s on the client and Edge",(spoken,total)=>{
  for(let seat=1;seat<=10;seat++){
    const input="ghế "+seat+" raise "+spoken;
    expect(parseVoiceCommand(input,options)).toMatchObject({spokenSeatNumber:seat,kind:"raise_to",amount:{value:total,ambiguous:false}});
    expect(parseTrackerVoiceCommand(input,options)).toMatchObject({spokenSeatNumber:seat,kind:"raise_to",amount:total,amountAmbiguous:false});
  }
});
it.each(["400 500","120k 300","12 000","một triệu hai nghìn 500","hai nghìn năm sáu","3000 8000"])("never executes conflicting amounts %s",amount=>{
  const parsed=parseTrackerVoiceCommand("seat 3 bet "+amount,options);
  expect(!parsed || parsed.amountAmbiguous || parsed.amount===null).toBe(true);
});
it.each([["sheet 4 ray 1600","raise_to"],["ghế 4 côn","call"],["ghế 4 phâu","fold"],["ghế 4 chéc","check"],["ghế 4 rây 12.000","raise_to"]])("handles a seat-qualified action %s",(input,kind)=>{
  expect(splitSpeech(input)).toEqual([{text:input}]);
  expect(parseTrackerVoiceCommand(input,options)).toMatchObject({kind,spokenSeatNumber:4});
});
it.each(["con","co","jack","ca","check camera","call me","phâu","côn","tôi có 4 con"])("ignores unrelated speech %s",input=>{
  expect(parseVoiceCommand(input,options)).toBeNull();
});

it.each(["4 ray 1600 5 côn","4 rate 1600 5 call","4 rây một nghìn sáu 5 call","4 raise hai nghìn năm trăm 5 call","4 raise 12k 5 call"])("keeps a following seat separate in %s",text=>{
  const parts=splitSpeech(text)!;
  expect(parts).toHaveLength(2);
  expect(parts.every(p=>!p.problem)).toBe(true);
  expect(parseVoiceCommand(parts[0].text,options)).toMatchObject({spokenSeatNumber:4,kind:"raise_to"});
  expect(parseVoiceCommand(parts[1].text,options)).toMatchObject({spokenSeatNumber:5,kind:"call"});
});
it.each(["ghế 4 bỏ qua","ghế 4 con","5 fold đến button","ghế 4 còn","ghế 4 con?"])("does not convert a conversational phrase into actions: %s",raw=>{
  expect(splitSpeech(raw)?.some(p=>!p.problem)??false).toBe(false);
});
it.each(["một triệu nghìn","một triệu và","hai triệu ba mươi","12k 500","1 triệu 2 triệu"])("requires the full amount to parse: %s",amount=>{
  const result=parseTrackerVoiceCommand("seat 3 raise "+amount,options);
  expect(!result || result.amountAmbiguous || result.amount===null).toBe(true);
});

it.each(["bảy raise một nghìn sáu trăm, tám call","7 raise 1.600, 8 call","bảy raise một nghìn sáu trăm ghế tám call"])("V4 preserves both seats and the exact Edge amount in %s",raw=>{
  const parts=splitSpeech(raw)!;
  expect(parts).toHaveLength(2);
  expect(parts.every(p=>!p.problem)).toBe(true);
  expect(parseTrackerVoiceCommand(parts[0].text,options)).toMatchObject({spokenSeatNumber:7,kind:"raise_to",amount:1600,amountAmbiguous:false});
  expect(parseTrackerVoiceCommand(parts[1].text,options)).toMatchObject({spokenSeatNumber:8,kind:"call"});
});
it("holds the entire ambiguous seatless wager and call",()=>{
  const parts=splitSpeech("raise một nghìn sáu trăm tám call");
  expect(parts).toHaveLength(1);
  expect(parts?.[0].problem).toBeTruthy();
});
