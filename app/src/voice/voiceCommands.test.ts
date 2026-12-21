import { describe, expect, it } from 'vitest';
import { grammarFor, keyWords, matchLabel, parseUtterance } from './voiceCommands';

describe('parseUtterance', () => {
  it('needs the wake word unless armed', () => {
    expect(parseUtterance('open games', false)).toBeNull();
    expect(parseUtterance('mirror open games', false)).toEqual({ kind: 'command', words: ['game'] });
    expect(parseUtterance('open games', true)).toEqual({ kind: 'command', words: ['game'] });
  });

  it('treats the wake word alone as arming', () => {
    expect(parseUtterance('mirror', false)).toEqual({ kind: 'wake' });
    expect(parseUtterance('hey mirror please', false)).toEqual({ kind: 'wake' });
  });

  it('uses what follows the last wake word', () => {
    expect(parseUtterance('look in the mirror mirror go back', false)).toEqual({ kind: 'command', words: ['back'] });
  });

  it('recognises help', () => {
    expect(parseUtterance('mirror what can i say', false)).toEqual({ kind: 'help' });
    expect(parseUtterance('mirror help', false)).toEqual({ kind: 'help' });
  });

  it('ignores room talk that is only unknown words', () => {
    expect(parseUtterance('[unk] [unk]', false)).toBeNull();
  });
});

describe('matchLabel', () => {
  const home = ['Analyse', 'Demo analysis', 'Exercise', 'Game'];

  it('maps synonyms on both sides', () => {
    expect(keyWords('Exit')).toEqual(['back']);
    expect(matchLabel(['back'], ['Play again', 'Exit'])).toBe(1);
    expect(matchLabel(keyWords('start the scan'), home)).toBe(0);
  });

  it('prefers the closest label', () => {
    expect(matchLabel(['demo', 'analyse'], home)).toBe(1);
    expect(matchLabel(['analyse'], home)).toBe(0);
    expect(matchLabel(['game'], home)).toBe(3);
  });

  it('returns null when nothing is close', () => {
    expect(matchLabel(['banana'], home)).toBeNull();
    // One shared word out of four is not enough.
    expect(matchLabel(['demo', 'video', 'later'], ['Demo analysis'])).toBeNull();
  });
});

describe('grammarFor', () => {
  it('includes the wake word, button words and the unknown token', () => {
    const grammar = grammarFor(['Play again', 'Back']);
    expect(grammar).toContain('mirror');
    expect(grammar).toContain('again');
    expect(grammar[grammar.length - 1]).toBe('[unk]');
  });
});
