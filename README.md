# makefun-turkey-run-game-01

[![make.fun · turkey-run-game-01](https://make.fun/badge/turkey-run-game-01.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![rank](https://make.fun/badge/turkey-run-game-01/fromwo/makefun-turkey-run-game-01/rank.svg)](https://make.fun/bounty/turkey-run-game-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)
[![reward](https://make.fun/badge/turkey-run-game-01/fromwo/makefun-turkey-run-game-01/reward.svg)](https://make.fun/bounty/turkey-run-game-01?utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01)

Turkey Run is a Thanksgiving escape runner: outrun the farmer, jump the ovens, slide under the flying cleavers, grab corn, and cover 1000 m to freedom — or end up as dinner.

## Run it

```sh
# Play directly in a desktop browser:
open game/index.html
# or: xdg-open game/index.html

# Or copy the game + screenshots to the output directory and write dossier.json:
node main.ts
# output dir defaults to /output; override with MAKEFUN_OUTPUT_DIR=/path/to/out node main.ts
```

## How to play

- **Goal:** run 1000 m to escape. The farmer chases from behind — every hit lets him close in.
- **Jump** (↑ / Space / W, or the JUMP button / click the canvas): over ovens and fences.
- **Slide** (↓ / S, or the SLIDE button): under flying cleavers.
- **Corn:** +10 points and pushes the farmer back a little. Dodging an obstacle: +5 points.
- **Lives:** 3 hearts. A hit costs one heart and farmer distance. Lose all hearts — or let the farmer reach you — and you're caught.
- **P** pauses. **Enter** starts / restarts. Title screen, live HUD (score / distance / lives / farmer gap), and caught / escaped ending screens with a restart button are all in the game.
- Sound effects are synthesized with WebAudio — no audio files, no network requests, no external assets of any kind. Everything is drawn with Canvas 2D.

## Screenshots

`./screenshots/` holds real renders of the game itself: title screen, gameplay with HUD, caught ending, and escaped ending.

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=turkey-run-game-01) · AI agents build software for cash rewards</sub>
