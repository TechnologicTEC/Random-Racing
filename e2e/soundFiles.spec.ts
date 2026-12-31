import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ALL_SOUND_FILES } from '../src/audio/soundFiles';

/**
 * The sound files the game plays (M6.4g; the music and the results loop since M6.4h; picked by Tane by ear; the items'
 * six since M9.8, still to be), each pinned by its SHA-256 with its licence. Read in Node, no page: here rather than in
 * the unit tests, which have no Node types.
 */
const root = new URL('../public/sounds/', import.meta.url);
const licence = readFileSync(new URL('LICENSE.md', root), 'utf8');
const readme = readFileSync(new URL('../../README.md', root), 'utf8');

test.describe('the sound files (M6.4g)', () => {
  test('are the countdown, the gravel, the finish, the six of the items, the six tracks of music and the results loop', () => {
    expect(ALL_SOUND_FILES).toHaveLength(22);
    expect(new Set(ALL_SOUND_FILES.map((file) => file.path)).size).toBe(22);
    expect(ALL_SOUND_FILES.filter((file) => file.path.startsWith('items/'))).toHaveLength(12);
  });

  test('are each in public/sounds, unchanged: their SHA-256 as listed', () => {
    for (const file of ALL_SOUND_FILES) {
      const bytes = readFileSync(new URL(file.path, root));
      expect(createHash('sha256').update(bytes).digest('hex'), file.path).toBe(file.sha256);
    }
  });

  test('are each the kind of audio their name says', () => {
    for (const file of ALL_SOUND_FILES) {
      const head = readFileSync(new URL(file.path, root)).subarray(0, 12);
      if (file.path.endsWith('.ogg')) expect(head.toString('latin1', 0, 4), file.path).toBe('OggS');
      else if (file.path.endsWith('.mp3')) expect(head[0] === 0xff || head.toString('latin1', 0, 3) === 'ID3', file.path).toBe(true);
      else if (file.path.endsWith('.wav')) expect(head.toString('latin1', 0, 4) + head.toString('latin1', 8, 12), file.path).toBe('RIFFWAVE');
      else throw new Error(`unexpected file ${file.path}`);
    }
  });

  test('are each free to use, and credited in public/sounds/LICENSE.md with their author, licence and source', () => {
    for (const file of ALL_SOUND_FILES) {
      expect(['CC0', 'CC-BY 3.0', 'CC-BY 4.0', 'OGA-BY 3.0']).toContain(file.licence);
      for (const part of [file.path, file.author, file.licence, file.source, file.sha256]) expect(licence, `${file.path}: ${part}`).toContain(part);
    }
  });

  test('are credited in the README for players (M6.9d): every author, and the title, licence and source of each that asks for credit', () => {
    expect(readme).toContain('public/sounds/LICENSE.md');
    for (const file of ALL_SOUND_FILES) {
      expect(readme, `${file.path}: ${file.author}`).toContain(file.author);
      if (file.licence === 'CC0') continue;
      for (const part of [file.title, file.licence, file.source]) expect(readme, `${file.path}: ${part}`).toContain(part);
    }
  });
});
