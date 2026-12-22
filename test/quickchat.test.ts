import { describe, expect, it } from 'vitest';
import {
  BOT_TALK_ODDS, PHRASES, TONES, botLine, botReply, isPhrase, moodForPhrase, toneOf, voiceFor,
} from '../src/shared/quickchat';
import { ALL_EMOTES } from '../src/shared/protocol';

const moments = ['hello', 'gloat', 'walled', 'win', 'lose', 'lead'] as const;

describe('quick chat phrases', () => {
  it('are unique, short and safe to put in HTML attributes', () => {
    expect(new Set(PHRASES).size).toBe(PHRASES.length);
    for (const p of PHRASES) {
      expect(p.length).toBeLessThanOrEqual(18);
      expect(p).not.toMatch(/["<>&']/);
    }
  });

  it('may all travel on the wire as emotes', () => {
    for (const p of PHRASES) expect(ALL_EMOTES).toContain(p);
  });

  it('cover many tones, each with a few lines', () => {
    expect(TONES.length).toBeGreaterThanOrEqual(7);
    for (const t of TONES) expect(t.phrases.length).toBeGreaterThanOrEqual(4);
    expect(toneOf('Too easy 😎')?.id).toBe('cocky');
    expect(toneOf('Is that all?')?.id).toBe('dismiss');
    expect(toneOf('Whoa!')?.id).toBe('amazed');
    expect(toneOf('👍')).toBeNull();
  });

  it('knows a phrase from anything else', () => {
    expect(isPhrase('Nice move!')).toBe(true);
    expect(isPhrase('Nice move')).toBe(false);
    expect(isPhrase(42)).toBe(false);
  });

  it('gives pawns a face that fits the tone', () => {
    expect(moodForPhrase('Good luck!')).toBe('happy');
    expect(moodForPhrase('Nooo! 😭')).toBe('sad');
    expect(moodForPhrase('Argh!')).toBe('angry');
    expect(moodForPhrase('Calculated.')).toBe('smirk');
    expect(moodForPhrase('Hmm…')).toBeNull();
  });
});

describe('bot lines', () => {
  it('keeps the Champion victory smirk out of player quick chat', () => {
    const line = botLine('win', 'champ');
    expect(line).toBe('Yowaimoo~');
    expect(moodForPhrase(line)).toBe('smirk');
    expect(ALL_EMOTES).not.toContain(line);
    expect(PHRASES).not.toContain(line);
  });

  it('are always phrases from the list, for every voice and moment', () => {
    for (const voice of ['friendly', 'cocky', 'champ'] as const) {
      for (const m of moments) {
        for (let i = 0; i < 20; i++) expect(isPhrase(botLine(m, voice, () => i / 20))).toBe(true);
      }
      for (const p of PHRASES) expect(isPhrase(botReply(p, voice, () => 0.99))).toBe(true);
    }
  });

  it('only reply to phrases', () => {
    expect(botReply('👍')).toBeNull();
  });

  it('talk cocky only for cocky levels', () => {
    expect(voiceFor('easy')).toBe('friendly');
    expect(voiceFor(undefined)).toBe('friendly');
    expect(BOT_TALK_ODDS.cocky.gloat).toBeGreaterThan(BOT_TALK_ODDS.friendly.gloat);
  });

  it('give the champion its number-one voice, the chattiest of all', () => {
    expect(voiceFor('champion')).toBe('champ');
    for (const m of ['hello', 'gloat', 'walled', 'win', 'lose', 'lead'] as const) {
      expect(BOT_TALK_ODDS.champ[m]).toBeGreaterThanOrEqual(BOT_TALK_ODDS.cocky[m]);
    }
    expect(isPhrase('I’m No. 1 ☝️')).toBe(true);
  });
});
