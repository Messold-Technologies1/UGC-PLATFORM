export type VoiceLanguageOption = {
  slug: string;
  label: string;
  isPrimary: boolean;
  /** False means picking it shows the English lines instead. */
  hasScripts: boolean;
};

export type VoiceScriptLine = {
  id: string;
  lineNumber: number;
  text: string;
};

export type VoiceSample = {
  id: string;
  languageSlug: string;
  languageLabel: string;
  scriptText: string;
  audioKey: string;
  audioUrl: string | null;
  durationMs: number | null;
  createdAt: string;
};

export type VoiceSection = {
  languages: VoiceLanguageOption[];
  /** Null while the creator speaks several languages and has picked none. */
  primaryLanguageSlug: string | null;
  scriptLines: VoiceScriptLine[];
  scriptsFallbackToEnglish: boolean;
  sample: VoiceSample | null;
};

/** MIME types the server accepts for a voice sample. */
export const VOICE_SAMPLE_CONTENT_TYPES = [
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
] as const;

export const VOICE_SAMPLE_ACCEPT = ".webm,.m4a,.mp3,.ogg,.wav,audio/*";

/** Hard ceiling on the uploaded clip. A 30s voice note is ~500KB. */
export const VOICE_SAMPLE_MAX_BYTES = 10 * 1024 * 1024;

export const VOICE_SAMPLE_MIN_MS = 2_000;
export const VOICE_SAMPLE_MAX_MS = 60_000;
