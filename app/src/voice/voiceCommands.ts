/**
 * Voice navigation commands. Every command starts with the wake word ("Mirror, open games") and
 * names a button on the screen; the button whose label best matches is clicked. Saying only the
 * wake word arms the listener for one command (`WAKE_ARM_MS`).
 */

export const WAKE_WORDS = ['mirror'] as const;

/** After the wake word alone, the next thing said within this window is the command. */
export const WAKE_ARM_MS = 6000;

/** Spoken or labelled words that mean the same thing, mapped to one form. */
const SYNONYMS: Record<string, string> = {
  analyze: 'analyse',
  analysis: 'analyse',
  analyses: 'analyse',
  scan: 'analyse',
  posture: 'analyse',
  games: 'game',
  exercises: 'exercise',
  workout: 'exercise',
  exit: 'back',
  close: 'back',
  return: 'back',
  previous: 'back',
  begin: 'start',
  continue: 'next',
  skip: 'next',
  okay: 'ok',
};

/** Words that carry no meaning in a command: "please open the games" is "games". */
const FILLERS = new Set([
  'please', 'open', 'go', 'to', 'the', 'a', 'an', 'press', 'click', 'tap', 'select', 'choose', 'pick',
  'button', 'show', 'me', 'can', 'you', 'i', 'want', 'lets', 'let', 'us', 'now', 'on', 'hey', 'ok', 'hi',
  'and', 'then', 'page', 'screen', 'menu', 'for', 'of',
]);

const HELP_PHRASES = ['help', 'what can i say', 'options', 'commands'];

export type VoiceIntent =
  | { kind: 'wake' }
  | { kind: 'help' }
  | { kind: 'command'; words: string[] };

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Meaningful, canonical words of a spoken command or a button label. */
export function keyWords(text: string): string[] {
  return words(text)
    .map((word) => SYNONYMS[word] ?? word)
    .filter((word) => !FILLERS.has(word));
}

/**
 * What a recognised phrase asks for. Text before the last wake word is ignored ("…the mirror,
 * mirror back" → back). Without a wake word the phrase counts only while `armed`.
 */
export function parseUtterance(text: string, armed: boolean): VoiceIntent | null {
  const all = words(text);
  let start = -1;
  for (let i = all.length - 1; i >= 0; i -= 1) {
    if ((WAKE_WORDS as readonly string[]).includes(all[i]!)) {
      start = i + 1;
      break;
    }
  }
  if (start < 0 && !armed) return null;
  const rest = all.slice(Math.max(0, start));
  if (rest.length === 0) return start >= 0 ? { kind: 'wake' } : null;
  const phrase = rest.join(' ');
  if (HELP_PHRASES.some((help) => phrase === help || phrase.startsWith(`${help} `))) return { kind: 'help' };
  const meaningful = keyWords(phrase);
  if (meaningful.length === 0) return start >= 0 ? { kind: 'wake' } : null;
  return { kind: 'command', words: meaningful };
}

/** Lowest word overlap (shared / all distinct words) that counts as naming a button. */
const MIN_MATCH = 0.5;

/**
 * Index of the label the command names best, or null when none is close enough. An exact match
 * wins; otherwise the largest word overlap, the earlier label on a tie (screen order).
 */
export function matchLabel(command: readonly string[], labels: readonly string[]): number | null {
  const said = new Set(command);
  let best: { index: number; score: number } | null = null;
  labels.forEach((label, index) => {
    const own = new Set(keyWords(label));
    if (own.size === 0) return;
    let shared = 0;
    for (const word of own) if (said.has(word)) shared += 1;
    if (shared === 0) return;
    const union = new Set([...own, ...said]).size;
    const score = shared / union;
    if (score >= MIN_MATCH && (!best || score > best.score)) best = { index, score };
  });
  return (best as { index: number; score: number } | null)?.index ?? null;
}

/**
 * Words the recogniser may hear: the wake word, command words and every word on the screen's
 * buttons. A closed vocabulary makes a small offline model far more accurate. `[unk]` absorbs
 * everything else said in the room.
 */
export function grammarFor(labels: readonly string[]): string[] {
  const vocabulary = new Set<string>([...WAKE_WORDS, ...FILLERS, ...Object.keys(SYNONYMS), 'home', 'what', 'say']);
  for (const phrase of HELP_PHRASES) for (const word of words(phrase)) vocabulary.add(word);
  for (const label of labels) for (const word of words(label)) vocabulary.add(word);
  return [...vocabulary].sort().concat('[unk]');
}
