import { describe, expect, it } from "vitest";

import {
  GeminiCaptureBoundary,
  canRecoverGeminiLiveConnection,
  EMPTY_GEMINI_LIVE_AUDIO_READINESS,
  expireGeminiTranscriptFlush,
  GEMINI_LIVE_INPUT_LANGUAGE_CODES,
  isGeminiLiveConnectionCurrent,
  isGeminiLiveListeningReady,
  isTrackerVoiceGeminiLiveModel,
  isTrackerVoiceGeminiTranscribeModel,
  reduceGeminiTranscriptMessage,
  resolveGeminiFlushStatus,
  resumeGeminiLiveAudioContext,
  TRACKER_VOICE_GEMINI_LIVE_MODEL,
  TRACKER_VOICE_GEMINI_CUSTOM_VOCABULARY,
  type GeminiTranscriptState,
} from "./providers";

const emptyState = (): GeminiTranscriptState => ({
  workingTranscript: "",
  confirmedTranscript: "",
  turnCompleteSeen: false,
  finalCount: 0,
});

describe("Tracker Voice provider selection", () => {
  it("selects only reviewed Gemini Live models", () => {
    expect(isTrackerVoiceGeminiLiveModel(TRACKER_VOICE_GEMINI_LIVE_MODEL)).toBe(true);
    expect(isTrackerVoiceGeminiLiveModel("gemini-3.1-flash-live-preview")).toBe(true);
    expect(isTrackerVoiceGeminiLiveModel("gemini-3.1-flash-live-preview-extra")).toBe(false);
    expect(isTrackerVoiceGeminiLiveModel("gpt-live-transcribe")).toBe(false);
    expect(isTrackerVoiceGeminiLiveModel(null)).toBe(false);
  });

  it("finalizes dedicated Transcribe input immediately without promoting interim text", () => {
    const transcript = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: { inputTranscription: { text: "raise 120k" } },
    }, "2026-08-24T00:00:00.000Z");
    expect(isTrackerVoiceGeminiTranscribeModel(TRACKER_VOICE_GEMINI_LIVE_MODEL)).toBe(true);
    expect(transcript.events).toEqual([{
      providerEventId: "gemini-live:1",
      transcript: "raise 120k",
      isFinal: true,
      capturedAt: "2026-08-24T00:00:00.000Z",
    }]);
  });

  it("namespaces final events per Gemini connection so a new browser session cannot collide", () => {
    const message = {
      serverContent: { inputTranscription: { text: "seat eight fold" } },
    };
    const firstConnection = reduceGeminiTranscriptMessage(
      emptyState(),
      message,
      "2026-09-10T00:00:00.000Z",
      TRACKER_VOICE_GEMINI_LIVE_MODEL,
      "gemini-live:connection-a",
    );
    const secondConnection = reduceGeminiTranscriptMessage(
      emptyState(),
      message,
      "2026-09-10T00:00:01.000Z",
      TRACKER_VOICE_GEMINI_LIVE_MODEL,
      "gemini-live:connection-b",
    );

    expect(firstConnection.events[0]).toMatchObject({
      providerEventId: "gemini-live:connection-a:1",
      transcript: "seat eight fold",
      isFinal: true,
    });
    expect(secondConnection.events[0]).toMatchObject({
      providerEventId: "gemini-live:connection-b:1",
      transcript: "seat eight fold",
      isFinal: true,
    });
    expect(firstConnection.events[0].providerEventId).not.toBe(secondConnection.events[0].providerEventId);
  });

  it("keeps the legacy model guarded by turnComplete for compatibility", () => {
    const completed = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: { turnComplete: true },
    }, "2026-08-24T00:00:00.000Z");
    expect(completed.events).toEqual([]);

    const transcript = reduceGeminiTranscriptMessage(completed.state, {
      serverContent: { inputTranscription: { text: "bỏ bài" } },
    }, "2026-08-24T00:00:01.000Z", "gemini-3.1-flash-live-preview");
    expect(transcript.events).toEqual([{
      providerEventId: "gemini-live:1",
      transcript: "bỏ bài",
      isFinal: true,
      capturedAt: "2026-08-24T00:00:01.000Z",
    }]);
  });

  it("never promotes interim-only text to a final command", () => {
    const partial = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: {
        interimInputTranscription: { text: "all" },
        turnComplete: true,
      },
    }, "2026-08-24T00:00:00.000Z");
    expect(partial.events).toMatchObject([{ transcript: "all", isFinal: false }]);
    expect(partial.state.confirmedTranscript).toBe("");
  });

  it("processes transcription from nested server content parts without treating model text as an action", () => {
    const nested = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: {
        modelTurn: { parts: [{ inputTranscription: { text: "call" } }, { text: "ignored model text" }] },
      },
    }, "2026-08-24T00:00:00.000Z");
    expect(nested.events).toMatchObject([{ transcript: "call", isFinal: true }]);
  });
});

describe("Gemini Live microphone readiness", () => {
  it("does not call a socket-only session listening while Safari audio is suspended", () => {
    expect(isGeminiLiveListeningReady({
      ...EMPTY_GEMINI_LIVE_AUDIO_READINESS,
      microphonePermissionGranted: true,
      streamLive: true,
      socketReady: true,
      captureReady: true,
      pcmFrameDelivered: true,
      audioContextRunning: false,
    })).toBe(false);
  });

  it("allows listening only after stream, PCM capture, running audio, and a delivered frame", () => {
    expect(isGeminiLiveListeningReady({
      microphonePermissionGranted: true,
      streamLive: true,
      socketReady: true,
      audioContextRunning: true,
      captureReady: true,
      pcmFrameDelivered: true,
    })).toBe(true);
  });

  it("fails visibly when AudioContext resume leaves Safari suspended", async () => {
    await expect(resumeGeminiLiveAudioContext({
      state: "suspended" as AudioContextState,
      resume: async () => undefined,
    })).rejects.toThrow("MIC_AUDIO_CONTEXT_SUSPENDED");
  });

  it("ignores an old socket callback after a newer generation starts", () => {
    expect(isGeminiLiveConnectionCurrent(4, 5, true)).toBe(false);
    expect(isGeminiLiveConnectionCurrent(5, 5, true)).toBe(true);
    expect(isGeminiLiveConnectionCurrent(5, 5, false)).toBe(false);
  });
});

describe("Gemini Live final transcript flush", () => {
  it("preserves the direct Transcribe final after the microphone stops", () => {
    const pending = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: { inputTranscription: { text: "raise 120k" } },
    }, "2026-08-24T00:00:00.000Z");
    expect(pending.events).toHaveLength(1);
    expect(pending.events[0]).toMatchObject({ transcript: "raise 120k", isFinal: true });
    expect(resolveGeminiFlushStatus("flushing", pending.events)).toBe("paused");
  });

  it("handles legacy turnComplete before a delayed final transcript exactly once", () => {
    const completed = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: { turnComplete: true },
    }, "2026-08-24T00:00:00.000Z");
    const delayedFinal = reduceGeminiTranscriptMessage(completed.state, {
      serverContent: { inputTranscription: { text: "bỏ bài" } },
    }, "2026-08-24T00:00:01.000Z", "gemini-3.1-flash-live-preview");

    expect(delayedFinal.events).toHaveLength(1);
    expect(delayedFinal.events[0]).toMatchObject({ transcript: "bỏ bài", isFinal: true });
  });

  it("drops partial-only text on timeout without inventing a final command", () => {
    const partial = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: { interimInputTranscription: { text: "raise" } },
    }, "2026-08-24T00:00:00.000Z");
    const expired = expireGeminiTranscriptFlush(partial.state);
    const afterTimeout = reduceGeminiTranscriptMessage(expired, {
      serverContent: { turnComplete: true },
    }, "2026-08-24T00:00:01.000Z");

    expect(afterTimeout.events).toEqual([]);
    expect(resolveGeminiFlushStatus("flushing", afterTimeout.events)).toBe("flushing");
  });

  it("replaces cumulative interim hypotheses without collapsing repeated actions", () => {
    let state=emptyState();
    for(const text of ["seat","Seat four","Seat four fold. Seat","seat four fold, seat five fold"]){
      state=reduceGeminiTranscriptMessage(state,{serverContent:{interimInputTranscription:{text}}},"2026-08-24T00:00:00Z").state;
    }
    expect(state.workingTranscript).toBe("seat four fold, seat five fold");
  });

  it.each(["all", "seat 9 all", "fold call"])("keeps interrupted input non-final after timeout: %s", (text) => {
    const partial = reduceGeminiTranscriptMessage(emptyState(), {
      serverContent: { interimInputTranscription: { text } },
    }, "2026-08-24T00:00:00.000Z");
    const expired = expireGeminiTranscriptFlush(partial.state);
    const afterTimeout = reduceGeminiTranscriptMessage(expired, {
      serverContent: { turnComplete: true },
    }, "2026-08-24T00:00:01.000Z");

    expect(afterTimeout.events).toEqual([]);
    expect(afterTimeout.state.confirmedTranscript).toBe("");
  });
});

describe("Gemini Live dealer phrase adaptation", () => {
  it("uses only canonical dealer phrases in the bounded vocabulary", () => {
    expect(GEMINI_LIVE_INPUT_LANGUAGE_CODES).toEqual(["vi-VN", "en-US"]);
    expect(TRACKER_VOICE_GEMINI_CUSTOM_VOCABULARY).toEqual(expect.arrayContaining([
      "raise 120k",
      "seat five",
      "ghế số năm",
      "tất tay",
    ]));
    expect(TRACKER_VOICE_GEMINI_CUSTOM_VOCABULARY).not.toEqual(expect.arrayContaining(["fit", "feet", "rây", "phâu", "ô in"]));
    expect(TRACKER_VOICE_GEMINI_CUSTOM_VOCABULARY.length).toBeLessThan(100);
  });

  it("allows exactly one fresh-token reconnect after GoAway or expiry", () => {
    expect(canRecoverGeminiLiveConnection(true, true, 0)).toBe(true);
    expect(canRecoverGeminiLiveConnection(true, true, 1)).toBe(false);
    expect(canRecoverGeminiLiveConnection(true, false, 0)).toBe(false);
  });
});

describe("Gemini audio boundary after manual action",()=>{
  const msg=(startOffset?:string)=>({serverContent:{inputTranscription:{text:"check",words:[{startOffset}]}}});
  it("drops old or untimed finals across repeated manual turns",()=>{
    const capture=new GeminiCaptureBoundary();
    capture.sent(16000);
    expect(capture.accepts(msg("0.2s"))).toBe(true);
    expect(capture.advance()).toBe(true);
    capture.sent(16000);
    expect(capture.accepts(msg("0.99s"))).toBe(false);
    expect(capture.accepts(msg())).toBe(false);
    expect(capture.accepts(msg("9s"))).toBe(false);
    expect(capture.accepts(msg("1.05s"))).toBe(true);
    expect(capture.advance()).toBe(true);
    expect(capture.accepts(msg("1.8s"))).toBe(false);
    expect(capture.accepts({serverContent:{turnComplete:true}})).toBe(true);
  });
  it("ignores a delayed timed final without forcing the next tap to mint a session",()=>{
    const capture=new GeminiCaptureBoundary();
    capture.sent(16000);
    expect(capture.accepts(msg("0.3s"))).toBe(true);
    expect(capture.advance()).toBe(true);
    capture.sent(8000);
    expect(capture.accepts(msg("0.9s"))).toBe(false);
    expect(capture.advance()).toBe(true);
    capture.sent(8000);
    expect(capture.accepts(msg("1.4s"))).toBe(false);
    expect(capture.accepts(msg("1.6s"))).toBe(true);
  });
  it("retains only the timed confirmed action when an interim arrives in the same message",()=>{
    const capture=new GeminiCaptureBoundary();
    capture.sent(16000);
    capture.accepts(msg("0.3s"));
    expect(capture.advance()).toBe(true);
    capture.sent(16000);
    const mixed={serverContent:{...msg("1.2s").serverContent,interimInputTranscription:{text:"fold"}}};
    expect(capture.accepts(mixed)).toBe(true);
    const result=reduceGeminiTranscriptMessage(emptyState(),mixed,"time","gemini-3.5-transcribe-live");
    expect(result.events).toMatchObject([{transcript:"check",isFinal:true}]);
    expect(capture.accepts({serverContent:{...mixed.serverContent,parts:[{inputTranscription:{text:"fold"}}]}})).toBe(false);
  });
  it("requires a new segment if word times have not been observed",()=>{
    const capture=new GeminiCaptureBoundary();
    capture.sent(32000);
    expect(capture.accepts(msg())).toBe(true);
    expect(capture.advance()).toBe(false);
  });
});

describe("long-running Voice isolation",()=>{
  it("rearms one retry only after a minute of delivered audio",()=>{
    const b=new GeminiCaptureBoundary();
    b.sent(959999);
    expect(b.stable).toBe(false);
    b.sent(1);
    expect(b.stable).toBe(true);
  });
  it("rejects an entire timed result with a later word from a previous turn",()=>{
    const b=new GeminiCaptureBoundary();
    b.sent(16000);
    const msg=(...times:string[])=>({serverContent:{inputTranscription:{text:"seat five call",words:times.map(startOffset=>({startOffset}))}}});
    b.accepts(msg("0s"));expect(b.advance()).toBe(true);b.sent(16000);
    expect(b.accepts(msg("1.1s","0.3s"))).toBe(false);
    expect(b.accepts(msg("1.1s","2.3s"))).toBe(false);
    expect(b.accepts(msg("1.1s","1.3s"))).toBe(true);
  });
});
