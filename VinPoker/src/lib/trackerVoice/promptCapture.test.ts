import { afterEach, expect, it, vi } from "vitest";
import { GeminiLiveTranscriptionProvider, TRACKER_VOICE_GEMINI_LIVE_MODEL } from "./providers";

const transport = vi.hoisted(() => ({
  send: vi.fn(),
  receive: (_event: unknown) => {},
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    live = {
      async connect({ callbacks }: { callbacks: { onmessage: (event: unknown) => void } }) {
        transport.receive = callbacks.onmessage;
        return { sendRealtimeInput: transport.send, close: vi.fn() };
      },
    };
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  transport.send.mockReset();
});

async function capture() {
  vi.useFakeTimers();
  const node = { connect: vi.fn(), disconnect: vi.fn(), gain: { setValueAtTime: vi.fn() } };
  const processor = { ...node, onaudioprocess: null as null | ((event: unknown) => void) };
  const track = { readyState: "live", getSettings: () => ({}), addEventListener: vi.fn(), stop: vi.fn() };
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({
    getTracks: () => [track], getAudioTracks: () => [track],
  }) } });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal("AudioContext", class {
    state = "running";
    sampleRate = 16000;
    resume = vi.fn();
    close = vi.fn();
    createAnalyser = () => ({ ...node });
    createScriptProcessor = () => processor;
    createMediaStreamSource = () => node;
    createGain = () => node;
  });
  const provider = new GeminiLiveTranscriptionProvider({ getSessionCredential: async () => ({
    model: TRACKER_VOICE_GEMINI_LIVE_MODEL, ephemeralToken: "offline", expiresAt: "", wordTimestamp: true,
  }) });
  const received = vi.fn();
  const status = vi.fn();
  await provider.connect({ onStatus: status, onTranscript: received });
  const pcm = (data: Float32Array) => processor.onaudioprocess!({ inputBuffer: { getChannelData: () => data } });
  const tone = (n = 1600) => pcm(Float32Array.from({ length: n }, (_, i) => Math.sin(i * 0.12) * 0.08));
  function reply(offset?: string) {
    transport.receive({ serverContent: { inputTranscription: {
      text: "xác nhận", words: offset ? [{ startOffset: offset }] : undefined,
    } } });
  }
  return { provider, received, pcm, tone, reply, status };
}

it("rejects pre-prompt audio even after the dealer begins answering", async () => {
  const { provider, received, tone, reply } = await capture();
  tone();
  reply("0.01s");
  expect(received).toHaveBeenCalledTimes(1);
  received.mockClear();
  const restore = provider.muteForPrompt();
  tone();
  expect(transport.send).toHaveBeenCalledTimes(1);
  restore();
  tone();
  reply("0.08s");
  expect(received).not.toHaveBeenCalled();
  reply("0.11s");
  expect(received).toHaveBeenCalledTimes(1);
  await provider.disconnect();
});

it("does not treat one click or unsent microphone samples as a new answer", async () => {
  const { provider, received, pcm, tone, reply } = await capture();
  provider.muteForPrompt()();
  const click = new Float32Array(1600);
  click[25] = 0.9;
  pcm(click);
  reply();
  expect(received).not.toHaveBeenCalled();
  tone(640);
  reply();
  expect(received).not.toHaveBeenCalled();
  tone(960);
  reply();
  expect(received).toHaveBeenCalledTimes(1);
  await provider.disconnect();
});

it("cannot flush an old confirmation while paused after a prompt", async () => {
  const { provider, received, tone, reply } = await capture();
  tone();
  provider.muteForPrompt()();
  const paused = provider.pause();
  await vi.advanceTimersByTimeAsync(10);
  reply();
  await vi.advanceTimersByTimeAsync(2600);
  await paused;
  reply();
  expect(received).not.toHaveBeenCalled();
  await provider.disconnect();
});

it("still flushes a short spoken reply that ends before the next complete PCM frame", async () => {
  const { provider, received, tone, reply } = await capture();
  provider.muteForPrompt()();
  tone(900);
  const paused = provider.pause();
  reply();
  await vi.advanceTimersByTimeAsync(2600);
  await paused;
  expect(received).toHaveBeenCalledTimes(1);
  await provider.disconnect();
});

it("keeps a chip click straddling two analysis windows from opening the reply gate", async () => {
  const { provider, received, pcm, reply } = await capture();
  provider.muteForPrompt()();
  for (const index of [130, 140, 143, 145, 150, 158]) {
    const click = new Float32Array(1600);
    click[index] = 0.99;
    pcm(click);
    reply();
  }
  expect(received).not.toHaveBeenCalled();
  await provider.disconnect();
});

it("recognizes a sustained reply spanning two outgoing audio packets", async () => {
  const { provider, received, pcm, tone, reply } = await capture();
  provider.muteForPrompt()();
  pcm(new Float32Array(1440));
  tone(480);
  pcm(new Float32Array(1280));
  reply();
  expect(received).toHaveBeenCalledTimes(1);
  await provider.disconnect();
});

it("pauses promptly without a final timeout when the dealer has not replied", async () => {
  const { provider, status } = await capture();
  provider.muteForPrompt()();
  const paused = provider.pause();
  await vi.advanceTimersByTimeAsync(10);
  expect(status.mock.calls.at(-1)?.[0]).toBe("paused");
  await paused;
  await provider.disconnect();
});

it("ignores a duplicate restore from the preceding prompt", async () => {
  const { provider, tone } = await capture();
  const first = provider.muteForPrompt();
  first();
  const second = provider.muteForPrompt();
  first();
  tone();
  expect(transport.send).not.toHaveBeenCalled();
  second();
  tone();
  expect(transport.send).toHaveBeenCalledTimes(1);
  await provider.disconnect();
});

it("starts new audio on successive healthy rollovers and refuses late finals",async()=>{
  const { provider, tone, received, status }=await capture();
  for(let i=0;i<3;i++){
    tone(960000);
    const old=transport.receive;
    old({goAway:{}});
    await vi.advanceTimersByTimeAsync(1);
    expect(transport.receive).not.toBe(old);
    old({serverContent:{inputTranscription:{text:"fold"}}});
    expect(received).not.toHaveBeenCalled();
  }
  transport.receive({goAway:{}});
  await vi.advanceTimersByTimeAsync(1);
  expect(status.mock.calls.at(-1)?.[0]).toBe("offline");
  await provider.disconnect();
});
it("invalidates a microphone request that resolves after disconnect",async()=>{
  const {provider}=await capture();
  await provider.disconnect();
  let resolve!:(s:MediaStream)=>void;
  const late=new Promise<MediaStream>(ok=>{resolve=ok});
  const stop=vi.fn();
  vi.spyOn(navigator.mediaDevices,"getUserMedia").mockReturnValueOnce(late);
  const open=provider.connect({onStatus:vi.fn(),onTranscript:vi.fn()});
  await provider.disconnect();
  await provider.connect({onStatus:vi.fn(),onTranscript:vi.fn()});
  resolve({getTracks:()=>[{stop}]} as unknown as MediaStream);
  await open;
  await provider.disconnect();
  expect(stop).toHaveBeenCalledTimes(1);
});
