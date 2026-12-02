# Sounds

The recorded sounds and music the game plays (`src/audio/soundFiles.ts`; M6.4g, and the music and the results loop in M6.4h). Tane picked each one by ear on 2026-11-30 from free sound libraries. The drift's screech, the boost's whoosh, the snow crunch, the bump's thud and the lap chime are made in code (`src/audio/`).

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
