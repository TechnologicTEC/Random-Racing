/**
 * The recorded sounds the game plays (M6.4g; the music and the results loop since M6.4h; the items' since M9.8), in
 * `public/sounds/`: picked by Tane by ear from free sound libraries (2026-11-30; the items' on 2027-01-01), each pinned
 * by its SHA-256 and credited in `public/sounds/LICENSE.md`. The short ones are decoded whole (`SOUND_FILES`,
 * `ITEM_SOUNDS`); the music and the results loop are streamed.
 */

export interface SoundFile {
  /** Its path in `public/sounds/`. */
  path: string;
  sha256: string;
  title: string;
  author: string;
  licence: 'CC0' | 'CC-BY 3.0' | 'CC-BY 4.0' | 'OGA-BY 3.0';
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
  /** For a recording that runs on past the sound wanted: played for `length` seconds, faded out over the last `fade` (M9.16). */
  part?: { length: number; fade: number };
}

/**
 * The items' sounds (M9.8), picked by Tane by ear (2027-01-01); the last six (M9.16) are first choices, until he picks. To play another file, change its row
 * here and in `public/sounds/LICENSE.md`; nothing else knows which file it is.
 */
export const ITEM_SOUNDS = {
  box: {
    path: 'items/box.ogg',
    sha256: '063564703b6094d70718a3e787a55cc9141611e4ecd6b6637f8828f79b4a8c3a',
    title: 'confirmation_001, Interface Sounds',
    author: 'Kenney',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/kenney_interfacesounds/Audio/confirmation_001.ogg',
    from: 0,
    peak: 0.9,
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
    sha256: 'd658b872438737d4bfd0b3b7c1b325f94a4467796266e02ff6f79cf8f3001666',
    title: 'slime_08, 40 CC0 water / splash / slime SFX',
    author: 'rubberduck',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/40-cc0-water-splash-slime-sfx/slime_08.ogg',
    from: 0.033,
    peak: 0.95,
  },
  coconut: {
    path: 'items/coconut.ogg',
    sha256: '58aae44cb6edfe78d72a1854c83786fc8084ca87c6603d44905773e812cb101a',
    title: 'qubodupImpactWood, Impact',
    author: 'qubodup',
    licence: 'CC0',
    source: 'https://github.com/zuujis-cc0/opengameart-sound-effect-11/blob/a9b33a0416afc42cff1f4fbbe86b80396819818d/impact/qubodupImpact/qubodupImpact/qubodupImpactWood.ogg',
    from: 0,
    peak: 1.01,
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
  crab: {
    path: 'items/crab.ogg',
    sha256: 'b3ed00cd0113912a28b65f56488ecf66002ab7f3dba68a675eca81684f9b10d5',
    title: 'wood_falling_05, 100 CC0 metal and wood SFX',
    author: 'rubberduck',
    licence: 'CC0',
    source: 'https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/100-CC0-wood-metal-SFX/wood_falling_05.ogg',
    from: 0.014,
    peak: 1.01,
  },
  conch: {
    path: 'items/conch.mp3',
    sha256: '8752aa80854dc8d7b589ce88504008ef30c18c59f920d6bc0bf60c568b2dc9a4',
    title: 'French horn, sustained C, loudest layer (MOHorn_sus_C3_v4_1), VS Chamber Orchestra: Community Edition',
    author: 'Versilian Studios (Sam Gossner, Simon Dalzell)',
    licence: 'CC0',
    source: 'https://github.com/nhNet/smr-samples/blob/eef9930eb85931781e9c19e4c782f3238fef0e00/vsco2/MOHorn_sus_C3_v4_1.mp3',
    // A French horn: one note held for 8 s.
    from: 0,
    peak: 0.26,
    part: { length: 1, fade: 0.3 },
  },
  parrot: {
    path: 'items/parrot.ogg',
    sha256: '8870a2036758011c97fda822cbca85cd4e491456e943cf32e64418876b894639',
    title: 'Perruche',
    author: 'Bubulcus',
    licence: 'CC-BY 3.0',
    source: 'https://commons.wikimedia.org/wiki/File:Perruche.ogg',
    // The first two squawks of a run of them.
    from: 0.19,
    peak: 0.88,
    part: { length: 0.52, fade: 0.05 },
  },
  wave: {
    path: 'items/wave.ogg',
    sha256: 'ca521a2bacb31f4c92f853ea1b2e812407c252632451439cac8076ec78c6cfd0',
    title: 'ocean-wave-1, plinkfx',
    author: 'Maximilian Feix',
    licence: 'CC0',
    source: 'https://github.com/Robj1925/free-sfx-library/blob/813cc8a0956de622a273504a2d173e1462894e3b/sounds/plinkfx/nature/ocean-wave-1.ogg',
    // Begun part way up its swell, so it breaks half a second in.
    from: 0.2,
    peak: 0.64,
  },
  tick: {
    path: 'items/tick.ogg',
    sha256: 'b24e6d3fd46107dbd8863b882ccfcda6780587671e32c7f68823afba68018e3d',
    title: 'hover-1, plinkfx',
    author: 'Maximilian Feix',
    licence: 'CC0',
    source: 'https://github.com/Robj1925/free-sfx-library/blob/813cc8a0956de622a273504a2d173e1462894e3b/sounds/plinkfx/ui/hover-1.ogg',
    from: 0,
    peak: 0.85,
  },
  land: {
    path: 'items/land.ogg',
    sha256: 'd81f848c21504e2b9f1383f942ede62335488f39a8edbc4a248ed38831544c84',
    title: 'UIClick_CasualMusicalConfirm_OS_01',
    author: 'Oculus VR, LLC',
    licence: 'CC-BY 4.0',
    source: 'https://github.com/facebookincubator/Meta-open-sound/blob/a35af6ccc89efbb119778d41d12db03ecafb3889/corpora/oculus-audio-pack/ogg/UIClick_CasualMusicalConfirm_OS_01.ogg',
    from: 0,
    peak: 0.88,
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
