import { describe, expect, it } from 'vitest';
import { SONGS, freq, parseChords, parseLead } from '../src/audio/sound.ts';

describe('background music data', () => {
  for (const [name, song] of Object.entries(SONGS)) {
    it(`${name}: 8 bars of eighth notes with a chord on every step`, () => {
      const { notes, steps } = parseLead(song.lead);
      expect(steps).toBe(64);
      expect(notes.length).toBeGreaterThan(30);
      for (const n of notes) {
        expect(n.note, n.note).toMatch(/^[A-G][b#]?\d$/);
        expect(n.step + n.len).toBeLessThanOrEqual(steps);
      }
      const chords = parseChords(song.chords);
      expect(chords).toHaveLength(64);
      for (const c of chords) expect(c).toMatch(/^[A-G]b?m?$/);
    });
  }

  it('turns note names into pitches', () => {
    expect(freq('A4')).toBeCloseTo(440);
    expect(freq('C5')).toBeCloseTo(523.25, 1);
    expect(freq('Bb4')).toBeCloseTo(466.16, 1);
  });
});
