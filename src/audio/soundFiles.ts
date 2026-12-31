/**
 * The recorded sounds the game plays (M6.4g; the music and the results loop since M6.4h; the items' since M9.8), in
 * `public/sounds/`: picked by Tane by ear from free sound libraries (2026-11-30; the items' are still to be), each pinned
 * by its SHA-256 and credited in `public/sounds/LICENSE.md`. The short ones are decoded whole (`SOUND_FILES`,
 * `ITEM_SOUNDS`); the music and the results loop are streamed.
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

/** A sound of the items (M9.8): also where in the file to start playing, and how loud the file is at its loudest. */
export interface ItemSoundFile extends SoundFile {
  /** Seconds of silence at its start, passed over when it is played: the file itself stays as it came. */
  from: number;
  /** Its peak, 1 the most a file can hold: it is played at 1 / peak times its gain, so a quiet file is as loud as another. */
  peak: number;
}

/**
 * The items' sounds (M9.8): Claude's first choices, not yet listened to by Tane. To play another file, change its row
 * here and in `public/sounds/LICENSE.md`; nothing else knows which file it is.
 */
export const ITEM_SOUNDS = {
  box: {
    path: 'items/box.ogg',
    sha256: '33b17a9a9a2397c62b285c52c33a907fdffb476909c99e42dde603f6a7a8b12c',
    title: 'confirmation_002, Interface Sounds',
    author: 'Kenney',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/kenney_interfacesounds/Audio/confirmation_002.ogg',
    from: 0,
    peak: 0.89,
  },
  gust: {
    path: 'items/gust.ogg',
    sha256: 'c2d5d5f73b70c155797c1655bdd1850145a47606803e1d9b6dd9c59d35a6909a',
    title: 'sfx100v2_air_02, 100 CC0 SFX #2',
    author: 'rubberduck',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/100-cc0-sfx-2/sfx100v2_air_02.ogg',
    from: 0,
    peak: 0.6,
  },
  seaweed: {
    path: 'items/seaweed.ogg',
    sha256: '56f914928bf8f81662a1c4f354ef690600abd5172bb1cf259f55cb38ed7e4a1d',
    title: 'slime_04, 40 CC0 water / splash / slime SFX',
    author: 'rubberduck',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/40-cc0-water-splash-slime-sfx/slime_04.ogg',
    from: 0,
    peak: 1,
  },
  coconut: {
    path: 'items/coconut.ogg',
    sha256: '3f3f1917428b828f733a963167833c707bf88296ff158e1559c57c5cb813d799',
    title: 'impactWood_medium_002, Impact Sounds',
    author: 'Kenney',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/kenney_impactsounds/Audio/impactWood_medium_002.ogg',
    from: 0,
    peak: 0.88,
  },
  gull: {
    path: 'items/gull.wav',
    sha256: '14b6fcd3f05376a75bb4a01f1cf60ba10499e43e4d62eec59290409a92b93613',
    title: 'Seagull Ambient 4, Solo Seagull Sound Effects',
    author: 'Rango Mango',
    licence: 'CC0',
    source: 'https://github.com/zuujis-cc0/opengameart-sound-effect-10/blob/538d3bddc49aa1df623de928267b7c7bcdfad7a6/solo-seagull-sound-effects/Seagull%20Ambient%204.wav',
    from: 0.1,
    peak: 0.47,
  },
  bubble: {
    path: 'items/bubble.ogg',
    sha256: 'e8ef22564c704a6f6217e03885cba51ebd7761360e59fc8e247b2f4f97bc4e0e',
    title: 'pop1, 3 Pop Sounds',
    author: 'wubitog',
    licence: 'CC0',
    source: 'https://github.com/zuujis-cc0/opengameart-sound-effect-11/blob/a9b33a0416afc42cff1f4fbbe86b80396819818d/3-pop-sounds/3pops/3pops/pop1.ogg',
    from: 0.137,
    peak: 0.31,
  },
} as const satisfies Record<string, ItemSoundFile>;

export type ItemSoundName = keyof typeof ITEM_SOUNDS;

/** The music (M6.4h): one track an island, picked by its seed (`musicFor`), looped. */
export const MUSIC_TRACKS: readonly SoundFile[] = [
  {
    path: 'music/winning-the-race.ogg',
    sha256: '5716030703559b68b1e2a158b56024f5233e282673e1c2796a6af279187dc258',
    title: 'Winning the Race',
    author: 'section31',
    licence: 'CC0',
    source: 'https://opengameart.org/content/winning-the-race',
  },
  {
    path: 'music/awake.mp3',
    sha256: '462c85304df0ea5369cb98aaae158108c92227fa5f442fb63a2da6febbe82ded',
    title: 'Awake! (Megawall 10)',
    author: 'cynicmusic',
    licence: 'CC0',
    source: 'https://opengameart.org/content/awake-megawall-10',
  },
  {
    path: 'music/the-rush.mp3',
    sha256: '25f3056aa69985f878fd70526b4661d3f0492f1c4adb1174dadea837ac265f5d',
    title: 'The Rush',
    author: 'tebruno99',
    licence: 'CC0',
    source: 'https://opengameart.org/content/the-rush',
  },
  {
    path: 'music/midnight-cruiser.mp3',
    sha256: 'be0285ba239d85c47c6a0de6466123e3fe8dbc4ad4d9419ccd224ab8ea2b54fc',
    title: 'Midnight Cruiser',
    author: 'Zane Little Music',
    licence: 'CC0',
    source: 'https://opengameart.org/content/midnight-cruiser',
  },
  {
    path: 'music/raining-bits.ogg',
    sha256: 'f05601e2154e125e122a5d7bb6c0032525f02652a53a6d55db26c1feaf92beb0',
    title: 'Raining Bits (low-fi version)',
    author: 'Gundatsch',
    licence: 'CC-BY 3.0',
    source: 'https://opengameart.org/content/raining-bits',
  },
  {
    path: 'music/driving-game-retro-beat.mp3',
    sha256: '0d8516d487226778b06cb215def844d2c3786eba7a1b3159461aa20361b3db47',
    title: 'Driving Game Stylish Retro Beat',
    author: 'ISAo',
    licence: 'OGA-BY 3.0',
    source: 'https://opengameart.org/content/driving-game-stylish-retro-beat',
  },
];

/** The results card's music (M6.4h), looped. */
export const RESULTS_LOOP: SoundFile = {
  path: 'results.ogg',
  sha256: 'cda0e8ca23e0de9a2136a77ef3645046096805c501615e07f45189917f5a2c67',
  title: 'Race Finish Best (Loop)',
  author: 'MintoDog',
  licence: 'CC0',
  source: 'https://opengameart.org/node/162666',
};

/** Every sound file in `public/sounds/`. */
export const ALL_SOUND_FILES: readonly SoundFile[] = [...Object.values(SOUND_FILES), ...Object.values(ITEM_SOUNDS), ...MUSIC_TRACKS, RESULTS_LOOP];
