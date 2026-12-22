// Quick chat: ready-made speech bubbles players (and bots) can say, grouped by tone.
// Still no free text: everything is from these fixed lists, so nothing rude can be typed,
// and the Room Durable Object only has to check that a phrase is on the list.
// Phrases travel on the wire exactly like emotes ({ t: 'emote', e }).

import type { Mood } from './taunt';

export type ToneId = 'support' | 'amazed' | 'cocky' | 'dismiss' | 'taunt' | 'oops' | 'mad' | 'chat';

export interface Tone {
  id: ToneId;
  /** Tab label in the tray. */
  label: string;
  /** Tab icon in the tray. */
  icon: string;
  /** Bubble tint. */
  color: string;
  /** Face the pawn pulls while saying it. */
  mood: Mood | null;
  phrases: readonly string[];
}

/** Tones in tray order. Keep phrases short (they sit on one line over a pawn) and free of quotes and < &. */
export const TONES: readonly Tone[] = [
  {
    id: 'support', label: 'Nice', icon: '🤝', color: '#d9f8dd', mood: 'happy',
    phrases: ['Good luck!', 'You got this!', 'Nice move!', 'Well played!', 'Good game!', 'Respect 🙏'],
  },
  {
    id: 'amazed', label: 'Wow', icon: '🤩', color: '#d8f0ff', mood: 'happy',
    phrases: ['Whoa!', 'No way!', 'Big brain! 🧠', 'How?!', 'Genius move!', 'Didn’t see that!'],
  },
  {
    id: 'cocky', label: 'Boss', icon: '😎', color: '#fff1c2', mood: 'smirk',
    phrases: ['Too easy 😎', 'Calculated.', 'Bow to me 👑', 'Born to win', 'Pro move ✨', 'Watch and learn', 'I’m No. 1 ☝️', 'Still No. 1 👑'],
  },
  {
    id: 'dismiss', label: 'Meh', icon: '🙄', color: '#ece8f5', mood: 'smirk',
    phrases: ['Is that all?', 'Yawn… 🥱', 'Cute move', 'Try harder', 'Whatever 🙄', 'Was that a wall?'],
  },
  {
    id: 'taunt', label: 'Taunt', icon: '😜', color: '#ffdce6', mood: 'smirk',
    phrases: ['Catch me!', 'You wish!', 'Not today!', 'Come at me!', 'Too slow 🐢', 'Bye bye! 👋'],
  },
  {
    id: 'oops', label: 'Oops', icon: '😭', color: '#e6e2ff', mood: 'sad',
    phrases: ['Oops!', 'Sorry!', 'Nooo! 😭', 'So close!', 'My bad', 'Why me?!'],
  },
  {
    id: 'mad', label: 'Grr', icon: '😤', color: '#ffe1cc', mood: 'angry',
    phrases: ['Hurry up!', 'Seriously?!', 'Argh!', 'Not fair!', 'You’ll pay!'],
  },
  {
    id: 'chat', label: 'Chat', icon: '💬', color: '#eef4ff', mood: null,
    phrases: ['Hi! 👋', 'Thanks!', 'Hmm…', 'Let me think…', 'Rematch?', 'Bye! 👋'],
  },
];

/** Every phrase, in tray order. */
export const PHRASES: readonly string[] = TONES.flatMap((t) => t.phrases);

const TONE_OF = new Map<string, Tone>(TONES.flatMap((t) => t.phrases.map((p) => [p, t] as const)));

// Local Champion bubbles use the existing expressions without adding player
// buttons or expanding the online emote allowlist.
const champLines = {
  cocky: ['Yowaimoo~', 'Nah, I’d win.', 'I’m the strongest', 'Just warming up~'],
  dismiss: ['A wall? Cute~', 'Can’t reach me~', 'Missed me~'],
  amazed: ['Oh? You’re good!'],
};
for (const [id, lines] of Object.entries(champLines)) {
  const tone = TONES.find(t => t.id === id)!;
  for (const line of lines) TONE_OF.set(line, tone);
}

export function isPhrase(s: unknown): s is string {
  return typeof s === 'string' && TONE_OF.has(s);
}

/** The tone a phrase belongs to, or null when it isn't a phrase. */
export function toneOf(p: string): Tone | null {
  return TONE_OF.get(p) ?? null;
}

/** Face a pawn pulls while it says a phrase. */
export function moodForPhrase(p: string): Mood | null {
  return toneOf(p)?.mood ?? null;
}

// ------------------------------------------------------------------- bots

/**
 * Moments a bot may speak up:
 * - hello: the game starts
 * - gloat: the bot just placed a nasty wall
 * - walled: someone just sent the bot the long way round
 * - win / lose: the game is over
 * - lead: the bot just stepped ahead of every human (only the champion brags about that)
 */
export type BotMoment = 'hello' | 'gloat' | 'walled' | 'win' | 'lose' | 'lead';

/**
 * How a bot talks. 'cocky' is for the top bots that love to rub it in; 'champ' is the
 * Champion level, the number one, who never stops reminding you.
 */
export type BotVoice = 'friendly' | 'cocky' | 'champ';

const BOT_LINES: Record<BotVoice, Record<BotMoment, readonly string[]>> = {
  friendly: {
    hello: ['Hi! 👋', 'Good luck!'],
    gloat: ['Catch me!', 'Oops!', 'Sorry!'],
    walled: ['Whoa!', 'Nice move!', 'Hmm…', 'Argh!'],
    win: ['Good game!', 'Well played!', 'Rematch?'],
    lose: ['Good game!', 'Well played!', 'Respect 🙏'],
    lead: ['Catch me!'],
  },
  cocky: {
    hello: ['Watch and learn', 'Too easy 😎', 'Born to win'],
    gloat: ['Too easy 😎', 'Calculated.', 'Bow to me 👑', 'Too slow 🐢', 'Bye bye! 👋'],
    walled: ['Is that all?', 'Cute move', 'Was that a wall?', 'You wish!'],
    win: ['Too easy 😎', 'Bow to me 👑', 'Calculated.', 'Watch and learn'],
    lose: ['Not fair!', 'You’ll pay!', 'Rematch?', 'Seriously?!'],
    lead: ['Catch me!', 'Too slow 🐢'],
  },
  champ: {
    hello: ['Nah, I’d win.', 'I’m the strongest'],
    gloat: ['Yowaimoo~', 'Missed me~'],
    walled: ['A wall? Cute~', 'Is that all?'],
    win: ['Yowaimoo~'],
    lose: ['Oh? You’re good!', 'Rematch?'],
    lead: ['Yowaimoo~', 'Can’t reach me~', 'Just warming up~'],
  },
};

const pick = <T>(xs: readonly T[], rand: () => number): T => xs[Math.floor(rand() * xs.length) % xs.length];

/**
 * A line for a bot to say at a moment. Every line is on the PHRASES list, so the Room
 * Durable Object can broadcast it as an ordinary emote.
 */
export function botLine(moment: BotMoment, voice: BotVoice = 'friendly', rand = Math.random): string {
  return pick(BOT_LINES[voice][moment], rand);
}

/** What a bot answers to each tone a player uses on it. */
const REPLIES: Record<BotVoice, Record<ToneId, readonly string[]>> = {
  friendly: {
    support: ['Thanks!', 'You got this!', 'Good luck!'],
    amazed: ['Thanks!', 'Hmm…'],
    cocky: ['No way!', 'Hmm…', 'Let me think…'],
    dismiss: ['Hmm…', 'Sorry!'],
    taunt: ['You wish!', 'Catch me!', 'Hmm…'],
    oops: ['So close!', 'You got this!'],
    mad: ['Sorry!', 'Let me think…'],
    chat: ['Hi! 👋', 'Hmm…', 'Thanks!'],
  },
  cocky: {
    support: ['Thanks!', 'Calculated.'],
    amazed: ['Calculated.', 'Bow to me 👑', 'Pro move ✨'],
    cocky: ['You wish!', 'Cute move', 'Watch and learn'],
    dismiss: ['Watch and learn', 'You’ll pay!'],
    taunt: ['Not today!', 'Too slow 🐢', 'Come at me!'],
    oops: ['Too easy 😎', 'Yawn… 🥱'],
    mad: ['Whatever 🙄', 'Too easy 😎'],
    chat: ['Hmm…', 'Watch and learn'],
  },
  champ: {
    support: ['Calculated.', 'I’m No. 1 ☝️'],
    amazed: ['Calculated.', 'Bow to me 👑', 'I’m No. 1 ☝️'],
    cocky: ['Yowaimoo~', 'Nah, I’d win.'],
    dismiss: ['Watch and learn', 'Bow to me 👑'],
    taunt: ['Not today!', 'Too slow 🐢', 'I’m No. 1 ☝️'],
    oops: ['Too easy 😎', 'Yawn… 🥱'],
    mad: ['Whatever 🙄', 'Too easy 😎', 'Still No. 1 👑'],
    chat: ['Hmm…', 'Watch and learn', 'I’m No. 1 ☝️'],
  },
};

/** What a bot says back when a player says phrase `p` (null when `p` isn't a phrase). */
export function botReply(p: string, voice: BotVoice = 'friendly', rand = Math.random): string | null {
  const t = toneOf(p);
  return t ? pick(REPLIES[voice][t.id], rand) : null;
}

/**
 * Bot levels that talk 'cocky'. Add a level id here to give it the trash-talking voice;
 * every other level is 'friendly'.
 */
export const COCKY_LEVELS: ReadonlySet<string> = new Set<string>([]);

export function voiceFor(level: string | undefined): BotVoice {
  if (level === 'champion') return 'champ';
  return level && COCKY_LEVELS.has(level) ? 'cocky' : 'friendly';
}

/** How likely a bot speaks up at each moment (bots shouldn't talk every turn). */
export const BOT_TALK_ODDS: Record<BotVoice, Record<BotMoment | 'reply', number>> = {
  friendly: { hello: 0.4, gloat: 0.5, walled: 0.3, win: 0.7, lose: 0.6, lead: 0, reply: 0.6 },
  cocky: { hello: 0.9, gloat: 0.8, walled: 0.6, win: 1, lose: 0.9, lead: 0, reply: 0.85 },
  champ: { hello: 1, gloat: 1, walled: 0.9, win: 1, lose: 1, lead: 0.35, reply: 1 },
};
