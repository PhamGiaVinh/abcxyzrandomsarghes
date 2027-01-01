import { describe, expect, it } from "vitest";

import {
  StreamingPcm16,
  DealerMicFilter,
  createGeminiLiveAudioPayload,
  GEMINI_LIVE_PCM_BATCH_SAMPLES,
  GEMINI_LIVE_PCM_SAMPLE_RATE,
  Pcm16FrameAccumulator,
  pcm16ToLittleEndianBytes,
  pcmBytesToBase64,
  resampleMonoToPcm16,
} from "./geminiPcm";

describe("Gemini Live PCM conversion", () => {
  it("reduces steady rumble without dropping or delaying speech frames",()=>{
    const tone=(hz:number,amp:number)=>Int16Array.from({length:16000},(_,i)=>Math.round(amp*Math.sin(2*Math.PI*hz*i/16000)));
    const rms=(x:Int16Array)=>Math.sqrt(x.subarray(8000).reduce((s,n)=>s+n*n,0)/8000);
    const mic=new DealerMicFilter();
    const hum=tone(50,1200);
    const before=rms(hum);
    for(let n=0;n<hum.length;n+=683) mic.process(hum.subarray(n,n+683));
    expect(rms(hum)).toBeLessThan(before*0.4);
    const speech=tone(1000,6000);
    const level=rms(speech);
    mic.process(speech);
    expect(rms(speech)).toBeGreaterThan(level*0.95);
    expect(speech[4]).toBeGreaterThan(1500);
    expect(speech[10]).toBeLessThan(-1000);
    expect(speech.length).toBe(16000);
    const loud=tone(250,32767);
    mic.process(loud);
    expect(loud.every(v=>Math.abs(v)<=32700)).toBe(true);
  });
  it("keeps 16 kHz mono samples and does not mutate the source", () => {
    const source = new Float32Array([-1, -0.5, 0, 0.5, 1]);
    const original = [...source];
    expect([...resampleMonoToPcm16(source, GEMINI_LIVE_PCM_SAMPLE_RATE)]).toEqual([-32768, -16384, 0, 16384, 32767]);
    expect([...source]).toEqual(original);
  });

  it("resamples browser-rate mono audio to 16 kHz", () => {
    const source = new Float32Array(48).fill(0.25);
    const result = resampleMonoToPcm16(source, 48_000);
    expect(result).toHaveLength(16);
    expect([...result]).toEqual(new Array(16).fill(8192));
  });

  it("encodes signed PCM16 as little-endian bytes", () => {
    expect([...pcm16ToLittleEndianBytes(new Int16Array([0x1234, -2]))]).toEqual([0x34, 0x12, 0xfe, 0xff]);
  });

  it("encodes PCM bytes as the base64 Gemini Live Blob payload", () => {
    expect(pcmBytesToBase64(new Uint8Array([0x34, 0x12, 0xfe, 0xff]))).toBe("NBL+/w==");
    expect(createGeminiLiveAudioPayload(new Uint8Array([0x34, 0x12, 0xfe, 0xff]))).toEqual({
      data: "NBL+/w==",
      mimeType: "audio/pcm;rate=16000",
    });
  });

  it("sends only bounded 100 ms batches and flushes a final nonempty tail", () => {
    const accumulator = new Pcm16FrameAccumulator();
    expect(accumulator.push(new Int16Array(GEMINI_LIVE_PCM_BATCH_SAMPLES - 1))).toEqual([]);
    const frames = accumulator.push(new Int16Array(2));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toHaveLength(GEMINI_LIVE_PCM_BATCH_SAMPLES);
    expect(accumulator.flush()).toHaveLength(1);
    expect(accumulator.flush()).toBeNull();
  });
});

it.each([48000,44100])("streams %i Hz without losing samples at block boundaries",rate=>{
  const pcm=new StreamingPcm16(rate);
  const input=Float32Array.from({length:6144},(_,i)=>Math.sin(i/20));
  const joined=[0,2048,4096].flatMap(i=>Array.from(pcm.push(input.subarray(i,i+2048))));
  const expected=resampleMonoToPcm16(input,rate);
  expect(joined.length).toBe(expected.length);
  expect(Math.max(...joined.map((x,i)=>Math.abs(x-expected[i])))).toBeLessThanOrEqual(1);
});
