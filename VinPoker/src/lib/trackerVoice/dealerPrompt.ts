import type { RealtimeTranscriptionProvider } from "./types";
import clips from "./dealer.vi.json";

const digits = "không một hai ba bốn năm sáu bảy tám chín".split(" ");
const scales = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"];

export function speakChips(value: number): string {
  if (!Number.isSafeInteger(value) || value <= 0) return "";
  const groups: string[] = [];
  for (let i = 0; value; i++, value = Math.floor(value / 1000)) {
    const n = value % 1000;
    if (!n) continue;
    const words: string[] = [];
    const tens = Math.floor(n / 10) % 10;
    const ones = n % 10;
    const hundreds = Math.floor(n / 100);
    if (hundreds || value >= 1000) words.push(digits[hundreds], "trăm");
    if (tens >= 2) words.push(digits[tens], "mươi");
    else if (tens === 1) words.push("mười");
    else if (words.length && ones) words.push("lẻ");
    if (ones) words.push(tens > 1 && ones === 1 ? "mốt" : tens && ones === 5 ? "lăm" : digits[ones]);
    if (i) words.push(scales[i]);
    groups.unshift(words.join(" "));
  }
  return groups.join(" ");
}

// KorvaTTS 0.1.3, hoang_nam preset (dogenthq/KorvaTTS, Apache-2.0).
// Only fixed phrases were rendered offline. No hand data goes to a TTS service.
const segments: Record<string, number[]> = clips;
const phrases = Object.keys(segments).sort((a,b) => b.length - a.length);
export function promptClips(text: string): string[] {
  if (!/^Ghế (?:10|[1-9])(?:, vui lòng đọc lại hành động\.| (?:bet|raise lên) [\p{L} ]+\. Dealer, đúng chưa\?)$/u.test(text)) return [];
  let rest = text.toLowerCase().replace(/ghế (10|[1-9])\b/, (_, n) => "ghế " + (n==="10"?"mười":digits[Number(n)]))
    .replace("raise lên", "tố lên").replace("bet", "cược").replace(". dealer,", "")
    .replace(/[,.?]/g, "").trim();
  const parts: string[] = [];
  while (rest) {
    const match = phrases.find(p => rest === p || rest.startsWith(p + " "));
    if (!match) return []; // Never speak a partial amount.
    parts.push(match);
    rest = rest.slice(match.length).trim();
  }
  return parts;
}

let audio: Promise<AudioBuffer> | undefined;
export function loadDealerAudio(ctx: AudioContext) {
  audio ??= fetch(new URL("./dealer.vi.mp3", import.meta.url))
    .then(res => {
      if (!res.ok) throw Error("dealer_audio_unavailable");
      return res.arrayBuffer();
    })
    .then(bytes => ctx.decodeAudioData(bytes))
    .catch(error => { audio = undefined; throw error; });
  return audio;
}

// Use Pipecat's AlwaysUserMuteStrategy pattern. Mute the uplink until the
// speaker finishes and keep the realtime session open.
export function playDealerPrompt(text: string,
  provider: (RealtimeTranscriptionProvider & { readonly promptAudioContext?: AudioContext | null }) | null,
  done: (spoken: boolean) => void): () => void {
  const ctx = provider?.promptAudioContext;
  // The packaged audio has no Check, Call, Fold or All-in samples.
  // Use an installed Vietnamese voice for seat confirmation only.
  if (/^Ghế (?:10|[1-9]) (?:Check|Call|Fold|All-in|Bet|Raise)(?: [\p{L} ]+)? đúng không\?$/u.test(text)
    && provider?.muteForPrompt && window.speechSynthesis && window.SpeechSynthesisUtterance) {
    const synth = window.speechSynthesis;
    const voice = synth.getVoices().find(v => v.localService && /^vi\b/i.test(v.lang));
    if (voice && !synth.speaking && !synth.pending) {
      const line = new SpeechSynthesisUtterance(text.replace(" Call ", " theo ").replace(" Fold ", " bỏ bài ")
        .replace(" Check ", " xem ").replace(" All-in ", " tất tay ").replace(" Bet ", " cược ").replace(" Raise ", " tố lên "));
      line.voice = voice;
      line.lang = voice.lang;
      const restore = provider.muteForPrompt();
      let closed = false;
      const finish = (ok:boolean, cancelled=false) => {
        if (closed) return;
        closed = true;
        window.clearTimeout(timer);
        if (!ok) synth.cancel();
        restore();
        if (!cancelled) done(ok);
      };
      const timer = window.setTimeout(()=>finish(false),10000);
      line.onend = ()=>finish(true);
      line.onerror = ()=>finish(false);
      try { synth.speak(line); } catch { finish(false); }
      return ()=>finish(false,true);
    }
  }
  const parts = promptClips(text);
  if (!ctx || ctx.state !== "running" || !parts.length || !provider?.muteForPrompt) {
    done(false);
    return () => {};
  }
  const restore = provider.muteForPrompt();
  let closed = false;
  const sources: AudioBufferSourceNode[] = [];
  let tail: number | undefined;
  const finish = (spoken: boolean, cancelled = false) => {
    if (closed) return;
    closed = true;
    window.clearTimeout(timeout);
    window.clearTimeout(tail);
    for (const node of sources) {
      node.onended = null;
      node.disconnect();
    }
    restore();
    if (!cancelled) done(spoken);
  };
  const timeout = window.setTimeout(() => finish(false), 15000);
  loadDealerAudio(ctx).then(buffer => {
    if (closed) return;
    let start = ctx.currentTime + 0.02;
    for (const part of parts) {
      const [offset, duration] = segments[part];
      const source = ctx.createBufferSource();
      sources.push(source);
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(start, offset, duration);
      start += duration + 0.025;
    }
    sources[sources.length - 1].onended = () => {
      tail = window.setTimeout(() => finish(true), 220);
    };
  }).catch(() => finish(false));
  return () => finish(false, true);
}
