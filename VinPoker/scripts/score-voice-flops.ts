// Run locally with node_modules/.bin/vite-node scripts/score-voice-flops.ts < private.jsonl
// One row per recording and recognizer:
// {"id":"01","profile":"gemini300","expected":["Kh","Qd","2s"],"transcript":"flop K cơ Q rô 2 bích","latencyMs":430}
// Supply matching IDs from each recognizer. No audio or transcripts in output.
import { readFileSync } from "node:fs";
import { parseVoiceBoardCommand } from "../src/lib/trackerVoice/boardParser";
const runs = new Map<string, Map<string,{cards:string[],ms:number}>>();
const answers = new Map<string,string[]>();
const rows = readFileSync(0,"utf8").trim().split(/\r?\n/);
for (const [i,line] of rows.entries()) {
  try {
    const {id,profile,expected,transcript,latencyMs} = JSON.parse(line);
    if (!id || typeof id!=="string" || !/^(gemini600|gemini300|gemini200|whisper)$/.test(profile)
      || typeof transcript!=="string" || !Array.isArray(expected) || expected.length!==3
      || !expected.every(c=>/^[2-9TJQKA][shdc]$/.test(c)) || new Set(expected).size!==3
      || !Number.isFinite(latencyMs) || latencyMs<0) throw Error();
    if (answers.has(id) && answers.get(id)!.join()!==expected.join())throw Error();
    answers.set(id,expected);
    if(!runs.has(profile))runs.set(profile,new Map());
    const run=runs.get(profile)!;
    if(run.has(id))throw Error();
    run.set(id,{cards:[...(parseVoiceBoardCommand(transcript)?.newCards??[])],ms:latencyMs});
  }catch{throw Error("Invalid or duplicate sample on row "+(i+1))}
}
for(const [profile,run] of runs){
  if(run.size!==answers.size)throw Error("Use identical sample IDs across profiles");
  const latency=[...run.values()].map(v=>v.ms).sort((a,b)=>a-b);
  const pct=(p:number)=>latency[Math.ceil(latency.length*p)-1];
  let exact=0, unparsed=0, rankErrors=0, suitErrors=0;
  for(const [id,{cards}] of run){
    const expected=answers.get(id)!;
    if(cards.length!==3){unparsed++;continue}
    if(cards.join()===expected.join())exact++;
    expected.forEach((card,n)=>{
      if(card[0]!==cards[n][0])rankErrors++;
      if(card[1]!==cards[n][1])suitErrors++;
    });
  }
  console.log({profile,samples:run.size,exact,unparsed,rankErrors,suitErrors,p50:pct(.5),p95:pct(.95)});
}
