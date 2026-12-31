# Sounds

The recorded sounds and music the game plays (`src/audio/soundFiles.ts`; M6.4g, and the music and the results loop in M6.4h, and the items' in M9.8). Tane picked these by ear from free sound libraries: on 2026-11-30, and the first six in `items/` (M9.8, the power-ups) on 2027-01-01. The last six (M9.16: `crab`, `conch`, `parrot`, `wave`, `tick` and `land`) are Claude's first choices, judged from their length, level and spectrogram and not yet listened to, until Tane picks. The drift's screech, the boost's whoosh, the snow crunch, the bump's thud and the lap chime are made in code (`src/audio/`).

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
| `items/box.ogg` | your box taken | confirmation_001, Interface Sounds | Kenney | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/kenney_interfacesounds/Audio/confirmation_001.ogg | `063564703b6094d70718a3e787a55cc9141611e4ecd6b6637f8828f79b4a8c3a` |
| `items/gust.ogg` | your Gust used, and louder your Gale | sfx100v2_air_02, 100 CC0 SFX #2 | rubberduck | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/100-cc0-sfx-2/sfx100v2_air_02.ogg | `c2d5d5f73b70c155797c1655bdd1850145a47606803e1d9b6dd9c59d35a6909a` |
| `items/seaweed.ogg` | your Seaweed dropped, and a kart hit by one | slime_08, 40 CC0 water / splash / slime SFX | rubberduck | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/40-cc0-water-splash-slime-sfx/slime_08.ogg | `d658b872438737d4bfd0b3b7c1b325f94a4467796266e02ff6f79cf8f3001666` |
| `items/coconut.ogg` | your Coconut let go, and a kart hit by one or by a Gull | qubodupImpactWood, Impact | qubodup | CC0 | https://github.com/zuujis-cc0/opengameart-sound-effect-11/blob/a9b33a0416afc42cff1f4fbbe86b80396819818d/impact/qubodupImpact/qubodupImpact/qubodupImpactWood.ogg | `58aae44cb6edfe78d72a1854c83786fc8084ca87c6603d44905773e812cb101a` |
| `items/gull.wav` | your Gull let go, one nearly at you, and a kart hit by one | Seagull Ambient 4, Solo Seagull Sound Effects | Rango Mango | CC0 | https://github.com/zuujis-cc0/opengameart-sound-effect-10/blob/538d3bddc49aa1df623de928267b7c7bcdfad7a6/solo-seagull-sound-effects/Seagull%20Ambient%204.wav | `14b6fcd3f05376a75bb4a01f1cf60ba10499e43e4d62eec59290409a92b93613` |
| `items/bubble.ogg` | a Bubble popped by a hit | pop1, 3 Pop Sounds | wubitog | CC0 | https://github.com/zuujis-cc0/opengameart-sound-effect-11/blob/a9b33a0416afc42cff1f4fbbe86b80396819818d/3-pop-sounds/3pops/3pops/pop1.ogg | `e8ef22564c704a6f6217e03885cba51ebd7761360e59fc8e247b2f4f97bc4e0e` |
| `items/crab.ogg` | your Crab dropped, and a kart hit by one | wood_falling_05, 100 CC0 metal and wood SFX | rubberduck | CC0 | https://github.com/lavenderdotpet/CC0-Public-Domain-Sounds/blob/f2b6264f9ab89fabc266914c3654685d68c5a39b/100-CC0-wood-metal-SFX/wood_falling_05.ogg | `b3ed00cd0113912a28b65f56488ecf66002ab7f3dba68a675eca81684f9b10d5` |
| `items/conch.mp3` | your Conch blown, and a kart hit by one | French horn, sustained C, loudest layer (MOHorn_sus_C3_v4_1), VS Chamber Orchestra: Community Edition | Versilian Studios (Sam Gossner, Simon Dalzell) | CC0 | https://github.com/nhNet/smr-samples/blob/eef9930eb85931781e9c19e4c782f3238fef0e00/vsco2/MOHorn_sus_C3_v4_1.mp3 | `8752aa80854dc8d7b589ce88504008ef30c18c59f920d6bc0bf60c568b2dc9a4` |
| `items/parrot.ogg` | your Parrot let go, one taking your item, and yours bringing you one | Perruche | Bubulcus | CC-BY 3.0 | https://commons.wikimedia.org/wiki/File:Perruche.ogg | `8870a2036758011c97fda822cbca85cd4e491456e943cf32e64418876b894639` |
| `items/wave.ogg` | your Big Wave let go, one nearly at you, and a kart hit by one | ocean-wave-1, plinkfx | Maximilian Feix | CC0 | https://github.com/Robj1925/free-sfx-library/blob/813cc8a0956de622a273504a2d173e1462894e3b/sounds/plinkfx/nature/ocean-wave-1.ogg | `ca521a2bacb31f4c92f853ea1b2e812407c252632451439cac8076ec78c6cfd0` |
| `items/tick.ogg` | each picture as your item rolls | hover-1, plinkfx | Maximilian Feix | CC0 | https://github.com/Robj1925/free-sfx-library/blob/813cc8a0956de622a273504a2d173e1462894e3b/sounds/plinkfx/ui/hover-1.ogg | `b24e6d3fd46107dbd8863b882ccfcda6780587671e32c7f68823afba68018e3d` |
| `items/land.ogg` | your item landing | UIClick_CasualMusicalConfirm_OS_01, Oculus Audio Pack 01 | Oculus VR, LLC | CC-BY 4.0 | https://github.com/facebookincubator/Meta-open-sound/blob/a35af6ccc89efbb119778d41d12db03ecafb3889/corpora/oculus-audio-pack/ogg/UIClick_CasualMusicalConfirm_OS_01.ogg | `d81f848c21504e2b9f1383f942ede62335488f39a8edbc4a248ed38831544c84` |

## Credits

These four need their authors named (here, and in the game's README, `README.md`, since M6.9d):

- **"Raining Bits"** (low-fi version) by **Gundatsch**, https://opengameart.org/content/raining-bits, licensed under CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/). Used unchanged (`Raining Bits LowFi.ogg`).
- **"Driving Game Stylish Retro Beat"** by **ISAo**, https://opengameart.org/content/driving-game-stylish-retro-beat, licensed under OGA-BY 3.0 (https://static.opengameart.org/OGA-BY-3.0.txt). Used unchanged (`dova_DETROIT BEAT_1.mp3`).
- **"Perruche"** by **Bubulcus**, https://commons.wikimedia.org/wiki/File:Perruche.ogg, licensed under CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/). The file is unchanged; the game plays its first two calls.
- **"Oculus Audio Pack 01"** by **Oculus VR, LLC** (https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Files renamed to the UCS naming convention; OGG previews transcoded from the original WAVs. The game uses one of them, `UIClick_CasualMusicalConfirm_OS_01.ogg`, renamed and otherwise unchanged. (The pack asks for this wording.)

## The licences

- **CC0** (Creative Commons Zero 1.0, https://creativecommons.org/publicdomain/zero/1.0/): free to use for any purpose, with no credit needed. They are credited here anyway, with thanks.
- `countdown.ogg` is offered under several licences on its page; it is used here under CC0.
- `gravel.mp3` is Freesound's 128 kbps preview of the recording (`251662_3719168-hq.mp3`), which carries the recording's licence.
- **CC-BY 3.0**, **CC-BY 4.0** and **OGA-BY 3.0**: free to use, share and change, as long as the author is credited (above).
- `finish.ogg` and `results.ogg` are `Race Finish Best/Race Finish Best (Jingle).ogg` and `Race Finish Best (Loop)_BPM132.ogg` from the pack's OGG download (`ogg_racing_game_finish_jingle.zip`).
- The music files are each the track's own download from its page, renamed: `S31-Winning the Race.ogg`, `awake10_megaWall.mp3`, `The Rush_2.mp3` and `midnight_cruiser_0.mp3`.
- The first six files in `items/` came from copies of the packs on GitHub (the source links), renamed and otherwise unchanged. The packs' own pages were not read, as those sites refuse automated reading, so their licence is known as follows:
  - `items/box.ogg`: the Kenney pack's own `License.txt`, in the same copy, says "Creative Commons Zero, CC0".
  - `items/seaweed.ogg`, `items/coconut.ogg`, `items/gull.wav` and `items/bubble.ogg`: **credited from a mirror's README**, which says every entry in it is CC0. The author and the licence are second-hand.
  - `items/gust.ogg`: **credited from a mirror's `LICENSE` file**, which is CC0 1.0. The author and the licence are second-hand.
- The last six in `items/` (M9.16), renamed and otherwise unchanged:
  - `items/parrot.ogg`: the licence was read on the file's own Wikimedia Commons page.
  - `items/conch.mp3`: a French horn, not a conch. The licence was read in the library's own repository (`sgossner/VSCO-2-CE`); this MP3 of its recording is from `nhNet/smr-samples`, whose README also says CC0.
  - `items/wave.ogg` and `items/tick.ogg`: made in code by their author. The licence was read in the maker's own repository (`maximilianfeix/plinkfx`); the files are from `Robj1925/free-sfx-library`, which carries the same licence text.
  - `items/land.ogg`: the licence was read in the maker's own repository (`facebookincubator/Meta-open-sound`), which the file is from.
  - `items/crab.ogg`: **credited from two mirrors**, which both say CC0. The author and the licence are second-hand.
