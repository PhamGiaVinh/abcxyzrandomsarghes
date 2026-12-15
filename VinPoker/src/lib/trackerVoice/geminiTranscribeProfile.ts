export const TRACKER_VOICE_GEMINI_LEGACY_MODEL = "gemini-3.1-flash-live-preview";
export const TRACKER_VOICE_GEMINI_TRANSCRIBE_MODEL = "gemini-3.5-transcribe-live";

export type GeminiTranscribeLanguageProfile = "auto" | "vi_en";

export interface GeminiLiveConnectionProfile {
  model: string;
  config: Record<string, unknown>;
}

// ASR biasing remains canonical. Error spellings are handled only by the strict hardener.
export const TRACKER_VOICE_GEMINI_TRANSCRIBE_VOCABULARY = [
  "fold", "bỏ bài", "check", "kiểm", "check bài", "call", "theo", "theo bài",
  "all in", "all-in", "tất tay", "bet", "cược", "raise", "raise to", "tố lên",
  "seat one", "seat two", "seat three", "seat four", "seat five", "seat six", "seat seven", "seat eight", "seat nine", "seat ten",
  "ghế số một", "ghế số hai", "ghế số ba", "ghế số bốn", "ghế số năm", "ghế số sáu", "ghế số bảy", "ghế số tám", "ghế số chín", "ghế số mười",
  "nghìn", "ngàn", "triệu", "thousand", "million",
  "raise 50k", "raise 80k", "raise 100k", "raise 120k", "raise 150k", "raise 200k", "raise 250k", "raise 500k",
  "raise 1000", "raise one thousand", "raise một nghìn", "seat four raise 1000",
  "raise 120 nghìn", "raise một trăm nghìn", "raise một trăm hai mươi nghìn", "raise hai trăm nghìn", "raise năm trăm nghìn",
  "raise 1 triệu 750 nghìn", "raise 1 million and 200 thousand",
  "raise one hundred thousand", "raise one hundred twenty thousand",
  "bet 50k", "bet 80k", "bet 100k", "bet 120k", "bet 200k", "bet 500k",
  "cược năm mươi nghìn", "cược tám mươi nghìn", "cược một trăm nghìn", "cược hai trăm nghìn",
  "báo sai action", "gọi floor", "button", "small blind", "big blind", "call all in",
  "K bích K cơ", "9 bích 9 rô",
  "ghế 8 cầm K bích K cơ", "ghế 8 có K bích K cơ", "ghế 9 cầm Q rô Q tép",
  "flop K bích 9 cơ 5 rô", "flop năm bích bảy cơ hai tép", "turn hai rô", "river át tép",
  "river át bích", "turn át bích", "turn át tép", "át bích", "át tép", "át chuồn",
  "seat three bet 1000 chip", "kết thúc ván",
] as const;

export function parseGeminiTranscribeLanguageProfile(value: unknown): GeminiTranscribeLanguageProfile | null {
  return value === "auto" || value === "vi_en" ? value : null;
}

export type VoiceSilenceMs = 200 | 300 | 600;
export function voiceSilence(value:unknown):VoiceSilenceMs {
  return value===200 || value===300 ? value : 600;
}
function automaticVadConfig(silenceDurationMs:VoiceSilenceMs=600) {
  return {
    automaticActivityDetection: {
      disabled: false,
      prefixPaddingMs: 300,
      silenceDurationMs,
    },
  };
}

/** The only reviewed profile builder used by Preview and the authenticated Edge session. */
export function buildGeminiTranscribeProfile(mode: GeminiTranscribeLanguageProfile, silence:VoiceSilenceMs=600): GeminiLiveConnectionProfile {
  return {
    model: TRACKER_VOICE_GEMINI_TRANSCRIBE_MODEL,
    config: {
      responseModalities: ["TEXT"],
      inputAudioTranscription: {
        languageCodes: mode === "auto" ? [] : ["vi-VN", "en-US"],
        customVocabulary: [...TRACKER_VOICE_GEMINI_TRANSCRIBE_VOCABULARY,
          ...(silence===600?[]:["già bích","già tép","đầm cơ","đầm rô","bồi bích","bồi tép","mười chuồn","mười bích","hai bích","hai tép","át rô","át cơ","ba rô","ba cơ","lá một","lá hai","lá ba","tiếp tục"])],
        mode: "VERBATIM",
      },
      realtimeInputConfig: automaticVadConfig(silence),
    },
  };
}

/** Legacy is retained only for existing configured rows and shares the single VAD/vocabulary policy. */
export function buildGeminiVoiceProfile(
  model: string,
  mode: GeminiTranscribeLanguageProfile,
  silence:VoiceSilenceMs=600,
): GeminiLiveConnectionProfile | null {
  if (model === TRACKER_VOICE_GEMINI_TRANSCRIBE_MODEL) return buildGeminiTranscribeProfile(mode,silence);
  if (model !== TRACKER_VOICE_GEMINI_LEGACY_MODEL) return null;
  return {
    model,
    config: {
      responseModalities: ["AUDIO"],
      inputAudioTranscription: {
        languageCodes: mode === "auto" ? [] : ["vi-VN", "en-US"],
        customVocabulary: [...TRACKER_VOICE_GEMINI_TRANSCRIBE_VOCABULARY],
      },
      realtimeInputConfig: automaticVadConfig(),
    },
  };
}

/** A resumption handle is accepted only after Gemini returned it for this live provider instance. */
export function buildGeminiLiveConnectConfig(
  profile: GeminiLiveConnectionProfile,
  sessionResumptionHandle: string | null,
): Record<string, unknown> {
  return {
    ...profile.config,
    sessionResumption: sessionResumptionHandle ? { handle: sessionResumptionHandle } : {},
  };
}

export function buildGeminiEphemeralTokenRequest(
  now: number,
  profile: GeminiLiveConnectionProfile,
): Record<string, unknown> {
  const { responseModalities, ...liveConfig } = profile.config;
  return {
    uses: 1,
    newSessionExpireTime: new Date(now + 60_000).toISOString(),
    expireTime: new Date(now + 20 * 60_000).toISOString(),
    // This is the auth_tokens wire format. The JS SDK accepts
    // liveConnectConstraints and serializes it to bidiGenerateContentSetup.
    bidiGenerateContentSetup: {
      model: `models/${profile.model}`,
      ...(Array.isArray(responseModalities)
        ? { generationConfig: { responseModalities } }
        : {}),
      ...liveConfig,
    },
  };
}
