# Item models and icons

The 3D models the item boxes and items are drawn with (`src/render/itemShapes.ts`, M9.5) and the icons of the held-item card (Milestone 9; Tane, 2026-12-31: free online models for the power-ups). Tane picked them on 2027-01-01; the Seaweed's, Bubble's and Coconut's icons are Claude's choices, which Tane left as they were. The models and icons of the Crab, Conch, Parrot and Big Wave (M9.15, M9.16) are Tane's picks of the same day.

Every file is pinned by its SHA-256 (`e2e/itemsView.spec.ts` checks them, with their credits here). They are copied unchanged from their sources, but for the Crab, the Conch and the Parrot (M9.15; Claude's choices, which Tane kept on 2027-01-01): those are cut down to what the game reads by `tools/cutModel.mjs`, and their rows give the SHA-256 of the file each was cut from and what was changed. The Big Wave is built in the game's own code. As the game draws them, the models are turned and sized, the kelp is laid flat, and each triangle's colour is read once from the file's material or picture: no picture of theirs is drawn.

## Models

| File | Drawn as | Title | Author | Licence | Source | SHA-256 | Changed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `crate.glb` | the item box | Crate 1 | CircuitZ | CC0 1.0 | https://poly.pizza/m/uJVMXFRdqJ | `7fb939ec409d430af518c7fb57203c579f7a37ef0776fa6c69d81c3ae1e6c149` | no |
| `coconut.glb` | the Coconut | Coconut, Food Kit | Kenney | CC0 1.0 | https://github.com/shorepine/kenney/blob/3694c6879e487c108f55677be7dd2ca75b07cc3b/3d/food/coconut.glb | `83b11a829c26c75068db48f4f89dd2e7143a076d00d181630975c73d5608c6c5` | no |
| `Textures/colormap.png` | the coconut's colours, read from beside it | colormap, Food Kit | Kenney | CC0 1.0 | https://github.com/shorepine/kenney/blob/3694c6879e487c108f55677be7dd2ca75b07cc3b/3d/food/Textures/colormap.png | `75baf74d9483a0fc56ac21ceba346fbe16fc24a2a1bf0524c53e6bbe802e1153` | no |
| `gull.glb` | the Gull | Flying seagull | Poly by Google | CC-BY 3.0 | https://poly.pizza/m/6Tpj_vcWP3f | `6cedd0b9b3c26818b34b920c542fd02fac3822d55fab7c2517fb50f1a4766e20` | no |
| `kelp.glb` | the Seaweed | Kelp | Poly by Google | CC-BY 3.0 | https://poly.pizza/m/4cFllH6Iazk | `3d8e3071c69e6f701a7061ab820293f63e96023ced132c559cc0cdb12542c7c6` | no |
| `crab.glb` | the Crab | Crab | jeremy | CC-BY 3.0 | https://poly.pizza/m/bmZ6-LnPmp0 | `d9b56b5bad0acc784bfdb18385c0d263dd2178fdd1aef955a1d638795851cb6d` | cut down from `0d833a4bc9573c33b2d824061893a98f4b985fe2624bd20b87c6583c457b7ae7`: normals left out, corners in the same place made one |
| `conch.glb` | the Conch | Seashell | Poly by Google | CC-BY 3.0 | https://poly.pizza/m/5ovn4mnRejL | `86ddcd1acca32343aaec00481bc841de8d30b8430a76a52b11bab29eb48eb979` | cut down from `ee2227271abddce34227a8c46aee0c52f81cd2d13e90043a5fc47d83f9852577`: the tall shell alone, without the scallop beside it; its picture left out, each triangle given the picture’s mean colour there |
| `parrot.glb` | the Parrot | Parrot | Poly by Google | CC-BY 3.0 | https://poly.pizza/m/dpl7B31PqWX | `716d93b939cab6ea7c497e9b8678d5a5155c1e880c0b75a7b961df1789a6b73a` | cut down from `58c0f9395b90a669d118fd276cbbb8e173bc5b747c845faf3834e750a3393253`: normals and picture places left out, corners in the same place made one |

## Icons

White shapes on a black square: the square is each file's first path, to be hidden or used as a mask.

| File | For | Title | Author | Licence | Source | SHA-256 |
| --- | --- | --- | --- | --- | --- | --- |
| `icons/wind-slap.svg` | the Gust | wind-slap | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/wind-slap.html | `27a417bf9337eba5b3273a77df6ffa255d58be05811853e1b18222815cf49452` |
| `icons/algae.svg` | the Seaweed | algae | Delapouite | CC-BY 3.0 | https://game-icons.net/1x1/delapouite/algae.html | `ecbc6ab5887f4d1c275addb73d2a8852a854cce82f0437b2f663a934e737d506` |
| `icons/bubbles.svg` | the Bubble | bubbles | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/bubbles.html | `796f6ba6654ba2a9b4d6b8f8c250846d1a5d4b94a522aca3ce75ce892c778af9` |
| `icons/coconuts.svg` | the Coconut | coconuts | Delapouite | CC-BY 3.0 | https://game-icons.net/1x1/delapouite/coconuts.html | `2dc82cc2debb4f8d97b39fa38ab7cd9beeb34fe79d71f831bc4d7bbdaf90505a` |
| `icons/seagull.svg` | the Gull | seagull | Delapouite | CC-BY 3.0 | https://game-icons.net/1x1/delapouite/seagull.html | `eeeb9ac3a0a86e6db5c20f807fc9991b612fa1703da7490c358851a7f1ff7cc4` |
| `icons/whirlwind.svg` | the Gale | whirlwind | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/whirlwind.html | `5ae969795fd335cd06c0de9cbeb2887895358ac072053142288ce1993ef11eef` |
| `icons/sad-crab.svg` | the Crab | sad-crab | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/sad-crab.html | `8bc73295d5ea5cb5dce968618d3f7153d2264efdf332e354934f532f81cd0f5d` |
| `icons/spiral-shell.svg` | the Conch | spiral-shell | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/spiral-shell.html | `525dd5545061cc613df40f0f45f5bcd4892c976f2f3bdddbb848f3767cfd4ff4` |
| `icons/parrot-head.svg` | the Parrot | parrot-head | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/parrot-head.html | `93ec5284238184155e398b9896fd377255d98cd73ae4679cf5a026908419cddb` |
| `icons/big-wave.svg` | the Big Wave | big-wave | Lorc | CC-BY 3.0 | https://game-icons.net/1x1/lorc/big-wave.html | `057e4a61208d62defeed10a27a3c4d01f56e7a98a0c2b0ea0bfab68a30cc197e` |

## Credits

These need their authors named (here, and in the game's `README.md`):

- **"Flying seagull"** and **"Kelp"** by **Poly by Google**, https://poly.pizza/m/6Tpj_vcWP3f and https://poly.pizza/m/4cFllH6Iazk, licensed under CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/).
- **"Seashell"** and **"Parrot"** by **Poly by Google**, https://poly.pizza/m/5ovn4mnRejL and https://poly.pizza/m/dpl7B31PqWX, and **"Crab"** by **jeremy**, https://poly.pizza/m/bmZ6-LnPmp0, licensed under CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/). All three were changed: cut down, as their rows above say.
- **"wind-slap"**, **"bubbles"**, **"whirlwind"**, **"sad-crab"**, **"spiral-shell"**, **"parrot-head"** and **"big-wave"** by **Lorc**, and **"algae"**, **"coconuts"** and **"seagull"** by **Delapouite**, https://game-icons.net, licensed under CC-BY 3.0 (https://creativecommons.org/licenses/by/3.0/).

## The licences

- **CC0** (Creative Commons Zero 1.0, https://creativecommons.org/publicdomain/zero/1.0/): free to use for any purpose, with no credit needed. They are credited here anyway, with thanks.
- **CC-BY 3.0**: free to use, share and change, as long as the author is credited (above).
- **From a mirror's README:** `coconut.glb` and `Textures/colormap.png` were copied from a GitHub mirror of Kenney's packs (`shorepine/kenney`), whose README says "All art is Kenney's, released under Creative Commons Zero". Kenney's own site (https://kenney.nl) refused automated reading, so its page was not read. Every other licence was read on the file's own page.
- The icons' files are from the project's own GitHub repository (`game-icons/icons`, commit `82d9488`).
