import {
  VOICE_SAMPLE_MAX_SECONDS,
  VOICE_SAMPLE_MIN_SECONDS,
  VOICE_SAMPLE_SCRIPTS,
  VOICE_SAMPLE_SCRIPT_IDS,
  isVoiceSampleScriptId,
} from './creator-voice-sample-scripts';

describe('voice sample script catalog', () => {
  it('has unique ids', () => {
    // The id is what is persisted on CreatorProfile.voiceSampleScriptId, so a
    // duplicate would make a stored recording ambiguous about what was read.
    expect(new Set(VOICE_SAMPLE_SCRIPT_IDS).size).toBe(
      VOICE_SAMPLE_SCRIPT_IDS.length,
    );
  });

  it('offers more than one script', () => {
    // A single fixed script is trivially passed between creators; the choice
    // is the point.
    expect(VOICE_SAMPLE_SCRIPTS.length).toBeGreaterThan(1);
  });

  it('gives every script lines to read', () => {
    for (const script of VOICE_SAMPLE_SCRIPTS) {
      expect(script.title.trim()).not.toBe('');
      expect(script.blurb.trim()).not.toBe('');
      expect(script.lines.length).toBeGreaterThan(0);
      for (const line of script.lines) {
        expect(line.trim()).not.toBe('');
      }
    }
  });

  it('leaves no unclosed blank markers', () => {
    // The recorder styles `[bracketed]` blanks so they are not read aloud; an
    // unbalanced bracket would be rendered to the creator verbatim.
    for (const script of VOICE_SAMPLE_SCRIPTS) {
      for (const line of script.lines) {
        const opens = (line.match(/\[/g) ?? []).length;
        const closes = (line.match(/\]/g) ?? []).length;
        expect(opens).toBe(closes);
      }
    }
  });

  it('accepts only catalog ids', () => {
    expect(isVoiceSampleScriptId(VOICE_SAMPLE_SCRIPTS[0].id)).toBe(true);
    expect(isVoiceSampleScriptId('not-a-script')).toBe(false);
    expect(isVoiceSampleScriptId(null)).toBe(false);
    expect(isVoiceSampleScriptId(undefined)).toBe(false);
    expect(isVoiceSampleScriptId(42)).toBe(false);
  });

  it('bounds a recording to a sane window', () => {
    expect(VOICE_SAMPLE_MIN_SECONDS).toBeGreaterThan(0);
    expect(VOICE_SAMPLE_MAX_SECONDS).toBeGreaterThan(VOICE_SAMPLE_MIN_SECONDS);
  });
});
