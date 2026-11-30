# Sounds

The recorded sounds the game plays (`src/audio/soundFiles.ts`, M6.4g). Tane picked each one by ear on 2026-11-30 from free sound libraries. The drift's screech, the boost's whoosh, the snow crunch, the bump's thud and the lap chime are made in code (`src/audio/`).

Every file is copied unchanged from its source and pinned by its SHA-256 (`src/audio/soundFiles.test.ts` checks them).

| File | Played as | Title | Author | Licence | Source | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| `countdown.ogg` | the countdown: three red lights and "go", a second apart | Race Start Countdown | kheetor | CC0 | https://opengameart.org/content/race-start-countdown | `f60feb6d0e950b9075562c9ca185fa9fb2234e60db82ab98ea9b7736b3f8dd75` |
| `gravel.mp3` | the wheels on rock, looped | Tires on Gravel Road 2 | OBXJohn | CC0 | https://freesound.org/people/OBXJohn/sounds/251662/ | `7fb1f952ddb3dc2ab3885303870414c7446ab591c7cd5b0defe239a88f34c5e4` |
| `finish.ogg` | the finish | Race Finish Best (Jingle), from Racing Game Finish & Jingle | MintoDog | CC0 | https://opengameart.org/node/162666 | `7798f97d1e429c251f1e00be80637ba04bf7bb74692ccd043c5548e97346f319` |

## The licences

- **CC0** (Creative Commons Zero 1.0, https://creativecommons.org/publicdomain/zero/1.0/): free to use for any purpose, with no credit needed. They are credited here anyway, with thanks.
- `countdown.ogg` is offered under several licences on its page; it is used here under CC0.
- `gravel.mp3` is Freesound's 128 kbps preview of the recording (`251662_3719168-hq.mp3`), which carries the recording's licence.
- `finish.ogg` is `Race Finish Best/Race Finish Best (Jingle).ogg` from the pack's OGG download (`ogg_racing_game_finish_jingle.zip`).
