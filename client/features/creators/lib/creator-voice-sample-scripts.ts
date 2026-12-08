/**
 * Client mirror of the server voice-sample script catalog
 * (`server/src/creator-profile/creator-voice-sample-scripts.ts`).
 *
 * The recorder shows the words without a round trip, so the copy lives in both
 * places. Only the `id` is ever persisted, so the two must agree on ids; the
 * wording may drift without breaking anything already recorded, though there
 * is no reason to let it.
 *
 * Three scripts rather than one: a single fixed script is trivially passed
 * around between creators, and it forces everyone to demonstrate the same
 * narrow thing. Each of these pulls in a different direction — an ad read
 * (what brands buy), a self-introduction (what verifies the person), and a
 * range test (what a brand casting a voice listens for).
 */

export type VoiceSampleScript = {
  id: string;
  /** Short name shown on the picker tab. */
  title: string;
  /** One line on why a creator might choose this one. */
  blurb: string;
  /**
   * Paragraphs the creator reads aloud. `[square brackets]` mark a blank the
   * creator fills in with their own detail; the recorder styles those so they
   * are visibly not read out literally.
   */
  lines: string[];
  /** Delivery note shown under the script, not read aloud. */
  direction?: string;
};

export const VOICE_SAMPLE_SCRIPTS: readonly VoiceSampleScript[] = [
  {
    id: "brand-read",
    title: "The brand read",
    blurb:
      "A product read with a hook and a close — the work brands book you for.",
    lines: [
      "Okay, I've been using this for three weeks and I need to show you something.",
      "You know that 4 PM crash, where your skin just gives up? This fixed it.",
      "Two pumps in the morning — no sticky finish, no white cast, sits under makeup perfectly.",
      "I genuinely didn't expect to like it this much.",
      "If you've been waiting for something that does what it says, this is it.",
    ],
    direction:
      "Talk to one person, not an audience. Let it sound like a recommendation, not an announcement.",
  },
  {
    id: "honest-intro",
    title: "The honest intro",
    blurb:
      "Who you are, in your own voice. Fill the blanks with your real details.",
    lines: [
      "Hi, I'm [your name], and I create content from [your city].",
      "I shoot mostly in [your languages], and the work I enjoy most is [your niche] — honest reviews, day-in-my-life videos, that kind of thing.",
      "I film at home with natural light, I write my own scripts, and I deliver on time.",
      "If you're looking for someone who sounds like a real person and not an ad, that's me.",
    ],
    direction:
      "Say the bracketed parts as your own details — your real name, city, languages and niche.",
  },
  {
    id: "three-tones",
    title: "Three tones, one line",
    blurb: "The same sentence three ways — the fastest way to show your range.",
    lines: [
      "Honestly? I did not expect it to work this well.",
      "Honestly? I did not expect it to work this well.",
      "Honestly? I did not expect it to work this well.",
      "I'm [your name], and that's my range.",
    ],
    direction:
      "First excited, like you are telling a friend who will not believe you. Then calm and warm, like you are reassuring someone. Then slow and curious, like you are noticing it for the first time. Then close with your name.",
  },
] as const;

export const DEFAULT_VOICE_SAMPLE_SCRIPT_ID = "honest-intro";

export function findVoiceSampleScript(
  id: string | null | undefined,
): VoiceSampleScript | null {
  if (!id) return null;
  return VOICE_SAMPLE_SCRIPTS.find((script) => script.id === id) ?? null;
}

/**
 * Shortest and longest a voice sample may run. Mirrors the server constants —
 * the server re-validates, so these only exist to stop a doomed upload.
 */
export const VOICE_SAMPLE_MIN_SECONDS = 12;
export const VOICE_SAMPLE_MAX_SECONDS = 90;
export const VOICE_SAMPLE_MAX_BYTES = 10 * 1024 * 1024;

/** `m:ss`, for the live timer and the saved-clip label. */
export function formatVoiceSampleDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
