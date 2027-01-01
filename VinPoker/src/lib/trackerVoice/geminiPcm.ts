export const GEMINI_LIVE_PCM_SAMPLE_RATE = 16_000;
export const GEMINI_LIVE_PCM_BATCH_SAMPLES = 1_600;

// Causal 16 kHz filter, scoped to one microphone stream. Keep the original
// timeline (including pauses) so the recognizer still sees speech boundaries.
export class DealerMicFilter {
  // Second-order Butterworth high pass at 85 Hz.
  private readonly k = Math.tan(Math.PI * 85 / GEMINI_LIVE_PCM_SAMPLE_RATE);
  private readonly b = 1 / (1 + Math.SQRT2*this.k + this.k*this.k);
  private readonly a1 = 2*(this.k*this.k - 1)*this.b;
  private readonly a2 = (1 - Math.SQRT2*this.k + this.k*this.k)*this.b;
  private z1 = 0;
  private z2 = 0;
  private energy = 0;
  private count = 0;
  private floor = 20;
  private gain = 1;
  private target = 1;

  process(samples:Int16Array) {
    for (let i=0; i<samples.length; i++) {
      const x=this.b*samples[i];
      const y=x+this.z1;
      this.z1=this.z2-2*x-this.a1*y;
      this.z2=x-this.a2*y;
      this.energy+=y*y;
      // 10 ms windows independent of the browser callback size. Follow
      // downward changes quickly, never learn loud speech as room noise.
      if (++this.count===160) {
        const rms=Math.sqrt(this.energy/160);
        this.floor += (Math.min(400,rms)-this.floor)*(rms<this.floor ? 0.25 : 0.015);
        this.target = Math.max(0.5,Math.min(1,0.5*rms/Math.max(1,this.floor)));
        this.energy=this.count=0;
      }
      // Open immediately on transients. No hard gate or amplification.
      if (Math.abs(y)>4*this.floor) this.target=1;
      this.gain+=(this.target-this.gain)*(this.target>this.gain ? 0.08 : 0.001);
      // Limit filter overshoot smoothly near full scale.
      const v=y*this.gain;
      samples[i]=Math.round(Math.abs(v)<=30000 ? v :
        Math.sign(v)*(30000+2700*Math.tanh((Math.abs(v)-30000)/2700)));
    }
  }
}

function clampSample(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** Converts Web Audio float samples into the 16 kHz PCM format Gemini Live accepts. */
export function resampleMonoToPcm16(
  source: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = GEMINI_LIVE_PCM_SAMPLE_RATE,
): Int16Array {
  if (!Number.isFinite(sourceSampleRate) || sourceSampleRate <= 0) {
    throw new Error("invalid_source_sample_rate");
  }
  if (!Number.isFinite(targetSampleRate) || targetSampleRate <= 0) {
    throw new Error("invalid_target_sample_rate");
  }
  if (source.length === 0) return new Int16Array();

  const ratio = sourceSampleRate / targetSampleRate;
  const output = new Int16Array(Math.max(1, Math.floor(source.length / ratio)));

  for (let outputIndex = 0; outputIndex < output.length; outputIndex += 1) {
    const sourcePosition = outputIndex * ratio;
    const before = Math.min(source.length - 1, Math.floor(sourcePosition));
    const after = Math.min(source.length - 1, before + 1);
    const interpolation = sourcePosition - before;
    const sample = clampSample(source[before] + ((source[after] - source[before]) * interpolation));
    output[outputIndex] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }

  return output;
}

/** A capture owns its phase. Integer ticks prevent drift at 44.1 kHz. */
export class StreamingPcm16 {
  private phase = 0;
  private tail = new Float32Array(0);
  constructor(private readonly rate: number) {
    if (!Number.isFinite(rate) || rate <= 0) throw new Error("invalid_source_sample_rate");
  }

  push(block: Float32Array): Int16Array {
    const scale = GEMINI_LIVE_PCM_SAMPLE_RATE;
    const input = new Float32Array(this.tail.length + block.length);
    input.set(this.tail);
    input.set(block, this.tail.length);
    const out = new Int16Array(Math.floor((input.length * scale - this.phase) / this.rate));
    let count = 0;
    while (count < out.length) {
      const i = Math.floor(this.phase / scale);
      const fraction = (this.phase % scale) / scale;
      if (fraction && i + 1 >= input.length) break;
      const sample = clampSample(fraction ? input[i] + (input[i+1]-input[i])*fraction : input[i]);
      out[count++] = Math.round(sample * (sample < 0 ? 0x8000 : 0x7fff));
      this.phase += this.rate;
    }
    const consumed = Math.floor(this.phase / scale);
    this.tail = input.slice(consumed);
    this.phase %= scale;
    return out.subarray(0,count);
  }
}

export function pcm16ToLittleEndianBytes(samples: Int16Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    bytes[index * 2] = value & 0xff;
    bytes[(index * 2) + 1] = (value >> 8) & 0xff;
  }
  return bytes;
}

/** Encodes browser PCM bytes into the base64 payload required by Gemini Live. */
export function pcmBytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export function createGeminiLiveAudioPayload(bytes: Uint8Array): {
  data: string;
  mimeType: "audio/pcm;rate=16000";
} {
  return {
    data: pcmBytesToBase64(bytes),
    mimeType: "audio/pcm;rate=16000",
  };
}

/** Accumulates ScriptProcessor fragments into the 100 ms PCM frames Gemini Live expects. */
export class Pcm16FrameAccumulator {
  private pending = new Int16Array();

  push(samples: Int16Array): Int16Array[] {
    if (samples.length === 0) return [];
    const merged = new Int16Array(this.pending.length + samples.length);
    merged.set(this.pending);
    merged.set(samples, this.pending.length);
    const frames: Int16Array[] = [];
    let offset = 0;
    while (merged.length - offset >= GEMINI_LIVE_PCM_BATCH_SAMPLES) {
      frames.push(merged.slice(offset, offset + GEMINI_LIVE_PCM_BATCH_SAMPLES));
      offset += GEMINI_LIVE_PCM_BATCH_SAMPLES;
    }
    this.pending = merged.slice(offset);
    return frames;
  }

  flush(): Int16Array | null {
    if (this.pending.length === 0) return null;
    const frame = this.pending;
    this.pending = new Int16Array();
    return frame;
  }

  clear(): void {
    this.pending = new Int16Array();
  }
}
