# Sounds

The recorded sounds and music the game plays (`src/audio/soundFiles.ts`; M6.4g, and the music and the results loop in M6.4h, and the items' in M9.8). Tane picked these by ear on 2026-11-30 from free sound libraries. The six in `items/` (M9.8, the power-ups) are Claude's first choices from free sound libraries, chosen by length and level: they stand until Tane has listened and picked. The drift's screech, the boost's whoosh, the snow crunch, the bump's thud and the lap chime are made in code (`src/audio/`).

Every file is copied unchanged from its source and pinned by its SHA-256 (`e2e/soundFiles.spec.ts` checks them, with their credits here).

| File | Played as | Title | Author | Licence | Source | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| `countdown.ogg` | the countdown: three red lights and "go", a second apart | Race Start Countdown | kheetor | CC0 | https://opengameart.org/content/race-start-countdown | `f60feb6d0e950b9075562c9ca185fa9fb2234e60db82ab98ea9b7736b3f8dd75` |
| `gravel.mp3` | the wheels on rock, looped | Tires on Gravel Road 2 | OBXJohn | CC0 | https://freesound.org/people/OBXJohn/sounds/251662/ | `7fb1f952ddb3dc2ab3885303870414c7446ab591c7cd5b0defe239a88f34c5e4` |
| `finish.ogg` | the finish | Race Finish Best (Jingle), from Racing Game Finish & Jingle | MintoDog | CC0 | https://opengameart.org/node/162666 | `7798f97d1e429c251f1e00be80637ba04bf7bb74692ccd043c5548e97346f319` |
| `results.ogg` | the results card, looped | Race Finish Best (Loop), from Racing Game Finish & Jingle | MintoDog | CC0 | https://opengameart.org/node/162666 | `cda0e8ca23e0de9a2136a77ef3645046096805c501615e07f45189917f5a2c67` |
| `music/winning-the-race.ogg` | an island's music | Winning the Race | section31 | CC0 | https://opengameart.org/content/winning-the-race | `5716030703559b68b1e2a158b56024f5233e282673e1c2796a6af279187dc258` |
| `music/awake.mp3` | an island's music | Awake! (Megawall 10) | cynicmusic | CC0 | https://opengameart.org/content/awake-megawall-10 | `462c85304df0ea5369cb98aaae158108c92227fa5f442fb63a2da6febbe82ded` |
| `music/the-rush.mp3` | an island's music | The Rush | tebruno99 | CC0 | https://opengameart.org/content/the-rush | `25f3056aa69985f878fd70526b4661d3f0492f1c4adb1174dadea837ac265f5d` |
| `music/midnight-cruiser.mp3` | an island's music | Midnight Cruiser | Zane Little Music | CC0 | https://opengameart.org/content/midnight-cruiser | `be0285ba239d85c47c6a0de6466123e3fe8dbc4ad4d9419ccd224ab8ea2b54fc` |
| `music/raining-bits.ogg` | an island's music | Raining Bits (low-fi version) | Gundatsch | CC-BY 3.0 | https://opengameart.org/content/raining-bits | `f05601e2154e125e122a5d7bb6c0032525f02652a53a6d55db26c1feaf92beb0` |
| `music/driving-game-retro-beat.mp3` | an island's music | Driving Game Stylish Retro Beat | ISAo | OGA-BY 3.0 | https://opengameart.org/content/driving-game-stylish-retro-beat | `0d8516d487226778b06cb215def844d2c3786eba7a1b3159461aa20361b3db47` |
| `items/box.ogg` | your box taken | confirmation_002, Interface Sounds | Kenney | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/kenney_interfacesounds/Audio/confirmation_002.ogg | `33b17a9a9a2397c62b285c52c33a907fdffb476909c99e42dde603f6a7a8b12c` |
| `items/gust.ogg` | your Gust used, and louder your Gale | sfx100v2_air_02, 100 CC0 SFX #2 | rubberduck | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/100-cc0-sfx-2/sfx100v2_air_02.ogg | `c2d5d5f73b70c155797c1655bdd1850145a47606803e1d9b6dd9c59d35a6909a` |
| `items/seaweed.ogg` | your Seaweed dropped, and a kart hit by one | slime_04, 40 CC0 water / splash / slime SFX | rubberduck | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/40-cc0-water-splash-slime-sfx/slime_04.ogg | `56f914928bf8f81662a1c4f354ef690600abd5172bb1cf259f55cb38ed7e4a1d` |
| `items/coconut.ogg` | your Coconut let go, and a kart hit by one or by a Gull | impactWood_medium_002, Impact Sounds | Kenney | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/kenney_impactsounds/Audio/impactWood_medium_002.ogg | `3f3f1917428b828f733a963167833c707bf88296ff158e1559c57c5cb813d799` |
| `items/gull.wav` | your Gull let go, one nearly at you, and a kart hit by one | Seagull Ambient 4, Solo Seagull Sound Effects | Rango Mango | CC0 | https://github.com/zuujis-cc0/opengameart-sound-effect-10/blob/538d3bddc49aa1df623de928267b7c7bcdfad7a6/solo-seagull-sound-effects/Seagull%20Ambient%204.wav | `14b6fcd3f05376a75bb4a01f1cf60ba10499e43e4d62eec59290409a92b93613` |
| `items/bubble.ogg` | a Bubble popped by a hit | pop1, 3 Pop Sounds | wubitog | CC0 | https://github.com/zuujis-cc0/opengameart-sound-effect-11/blob/a9b33a0416afc42cff1f4fbbe86b80396819818d/3-pop-sounds/3pops/3pops/pop1.ogg | `e8ef22564c704a6f6217e03885cba51ebd7761360e59fc8e247b2f4f97bc4e0e` |

## Credits

These two need their authors named (here, and in the game's README, `README.md`, since M6.9d):

- **"Raining Bits"** (low-fi version) by **Gundatsch**, https://opengameart.org/content/raining-bits, licensed under CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/). Used unchanged (`Raining Bits LowFi.ogg`).
- **"Driving Game Stylish Retro Beat"** by **ISAo**, https://opengameart.org/content/driving-game-stylish-retro-beat, licensed under OGA-BY 3.0 (https://static.opengameart.org/OGA-BY-3.0.txt). Used unchanged (`dova_DETROIT BEAT_1.mp3`).

## The licences

- **CC0** (Creative Commons Zero 1.0, https://creativecommons.org/publicdomain/zero/1.0/): free to use for any purpose, with no credit needed. They are credited here anyway, with thanks.
- `countdown.ogg` is offered under several licences on its page; it is used here under CC0.
- `gravel.mp3` is Freesound's 128 kbps preview of the recording (`251662_3719168-hq.mp3`), which carries the recording's licence.
- **CC-BY 3.0** and **OGA-BY 3.0**: free to use, share and change, as long as the author is credited (above).
- `finish.ogg` and `results.ogg` are `Race Finish Best/Race Finish Best (Jingle).ogg` and `Race Finish Best (Loop)_BPM132.ogg` from the pack's OGG download (`ogg_racing_game_finish_jingle.zip`).
- The music files are each the track's own download from its page, renamed: `S31-Winning the Race.ogg`, `awake10_megaWall.mp3`, `The Rush_2.mp3` and `midnight_cruiser_0.mp3`.
- The six files in `items/` came from copies of the packs on GitHub (the source links), renamed and otherwise unchanged. The packs' own pages were not read, as those sites refuse automated reading, so their licence is known as follows:
  - `items/box.ogg` and `items/coconut.ogg`: each Kenney pack's own `License.txt`, in the same copy, says "Creative Commons Zero, CC0".
  - `items/seaweed.ogg`, `items/gull.wav` and `items/bubble.ogg`: **credited from a mirror's README**, which says every entry in it is CC0. The author and the licence are second-hand.
  - `items/gust.ogg`: **credited from a mirror's `LICENSE` file**, which is CC0 1.0. The author and the licence are second-hand.
