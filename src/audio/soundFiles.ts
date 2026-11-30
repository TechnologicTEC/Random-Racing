/**
 * The recorded sounds the game plays (M6.4g), in `public/sounds/`: picked by Tane by ear from free sound libraries
 * (2026-11-30), each pinned by its SHA-256 and credited in `public/sounds/LICENSE.md`.
 */

export interface SoundFile {
  /** Its path in `public/sounds/`. */
  path: string;
  sha256: string;
  title: string;
  author: string;
  licence: 'CC0' | 'CC-BY 3.0' | 'OGA-BY 3.0';
  source: string;
}

export const SOUND_FILES = {
  countdown: {
    path: 'countdown.ogg',
    sha256: 'f60feb6d0e950b9075562c9ca185fa9fb2234e60db82ab98ea9b7736b3f8dd75',
    title: 'Race Start Countdown',
    author: 'kheetor',
    licence: 'CC0',
    source: 'https://opengameart.org/content/race-start-countdown',
  },
  gravel: {
    path: 'gravel.mp3',
    sha256: '7fb1f952ddb3dc2ab3885303870414c7446ab591c7cd5b0defe239a88f34c5e4',
    title: 'Tires on Gravel Road 2',
    author: 'OBXJohn',
    licence: 'CC0',
    source: 'https://freesound.org/people/OBXJohn/sounds/251662/',
  },
  finish: {
    path: 'finish.ogg',
    sha256: '7798f97d1e429c251f1e00be80637ba04bf7bb74692ccd043c5548e97346f319',
    title: 'Race Finish Best (Jingle)',
    author: 'MintoDog',
    licence: 'CC0',
    source: 'https://opengameart.org/node/162666',
  },
} as const satisfies Record<string, SoundFile>;

export type SoundFileName = keyof typeof SOUND_FILES;
