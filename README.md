# @ezoic/phaser-sdk

A thin Phaser 3/4 adapter for the Ezoic Game SDK. It pauses running scenes and
mutes audio when an ad starts, then restores the state it changed. Ad delivery,
consent, cooldowns and test simulation belong to the injected core SDK.

## Install

Requires Node.js 20+ for tooling and Phaser >=3.60 <5 in your game.

```sh
npm install @ezoic/phaser-sdk @ezoic/game-sdk phaser
```

The Game SDK peer is optional for CDN users; the adapter bundles neither peer
and can be imported without a browser.

## Quick start

```ts
import Phaser from 'phaser';
import { createGameSDK } from '@ezoic/game-sdk';
import { createPhaserAds } from '@ezoic/phaser-sdk';

const game = new Phaser.Game({ /* your existing game config */ });
const sdk = createGameSDK();
const ads = createPhaserAds({ game, sdk });
const ready = await ads.init({ mode: 'test', breakCooldownSec: 30 });
console.log(ready.environment, ready.mode, ready.simulated);

// Between rounds:
await ads.gameplayStop();
const outcome = await ads.commercialBreak({ position: 'midgame' });
console.log(outcome);
await ads.gameplayStart();

// From an explicit player action:
const reward = await ads.rewardedBreak({ rewardName: '10 coins' });
if (reward.rewarded) {
  // Add the coins exactly once for this call.
}

// When disposing this integration:
ads.destroy();
sdk.destroy(); // Only if your application also owns this core instance.
```

The core also has a default singleton export:
`import EzGameSDK from '@ezoic/game-sdk'`. Pass it as `sdk: EzGameSDK` if you
want to share the core across integrations.

## CDN core

Load the Ezoic Game SDK CDN script from the Ezoic integration guide before
creating the adapter, then inject the installed global:

```js
import { createPhaserAds } from '@ezoic/phaser-sdk';

if (!window.EzGameSDK) throw new Error('Load the Ezoic Game SDK first');
const ads = createPhaserAds({ game, sdk: window.EzGameSDK });
await ads.init({ mode: 'test' });
```

No npm core import is needed for this path.

## API and outcomes

`createPhaserAds({ game, sdk, scenes: 'active', muteAudio: true })` returns:

- `init(options?)`: caches its first promise and configuration. Wait for it
  before requesting breaks. Failed initialization keeps the adapter unready.
- `commercialBreak(options?)` and `rewardedBreak(options?)`: always resolve
  an outcome. Options, including extra core fields, pass through unchanged
  except for the wrapped `onStart`.
- `gameplayStart()` / `gameplayStop()`: forward gameplay signals to the core;
  these do not pause Phaser scenes.
- Read-only `busy`, `mode`, `environment`, and `simulated`.
  Before init, mode/environment are null and simulated is false.
- `destroy()`: idempotent adapter teardown.

Every break outcome includes `success`, `rewarded`, and `mode`.
Core `error`, `message`, `watched`, and `simulated` fields are preserved.
Only a rewarded break with core `success === true && rewarded === true`
grants a reward. A commercial break never does.

| Outcome | Meaning |
| --- | --- |
| `success: true` | The core completed the break successfully. |
| `error: 'notReady'` | Init has not completed successfully; core was not called. |
| `error: 'busy'` | Another break is pending; core was not called. |
| `error: 'unfilled'` or another core code | The core declined or ended the break. |
| `error: 'internal'` | The injected SDK threw, rejected, or returned an invalid result; see message. |
| `error: 'lifecycle'` | A scene/audio operation or caller onStart failed; see message. |
| `error: 'cancelled'` | The adapter or Phaser game was destroyed. |

## Lifecycle rules

The default `scenes: 'active'` selects all currently active, unpaused scenes
when `onStart` arrives. An explicit array, such as `['play', 'hud']`, limits
that selection. Missing or inactive scenes are ignored.

No scenes or audio change while waiting for an ad, or for no-fill without
`onStart`. The caller's `onStart` runs after pause/mute. Duplicate start
events are ignored. If that hook throws, the adapter retains pause/mute until
the core finishes and returns a lifecycle failure.

At the end, only scenes paused by this break that still exist and remain paused
are resumed. A scene stopped, restarted, removed or replaced during the ad is
not resumed. Pre-paused scenes and pre-muted audio remain untouched.
Audio is unmuted only if this adapter muted it and it is still muted.
Set `muteAudio: false` to leave audio alone.

`destroy()` restores owned scene/audio changes, cancels pending adapter calls,
and removes its listeners. Late core results and start callbacks are ignored.
When Phaser emits its game destroy event, pending work is cancelled without
accessing scene/audio state.

The caller owns the core. The adapter **never calls sdk.destroy()**, and cancelling
the adapter does not close a visible native ad or release the core's ad ownership.
Dispose the adapter when leaving the game, and dispose the core separately only
when your application is finished with it. Do not create a replacement core to
overlap an ad that is still visible.

## Test and live modes

Use `init({ mode: 'test' })` while developing. The core provides simulated ads;
outcomes retain `mode: 'test'` and `simulated: true`. Test rewards are test
results and should not affect a production economy.

Use `init({ mode: 'live' })` for production (the core default). A live ad
requires an Ezoic-integrated host; an unavailable host never becomes a simulated
fill. Init is cached: choose the mode before the first call.

The playable [Vite example](examples/vite-phaser) defaults to test mode. Append
`?mode=live` to request live mode. It shows the mode, environment and simulation
flag next to each outcome.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run lint:publish
```

Vitest runs the same behavior suite against real Phaser 4.3.0 and Phaser 3.90.0
HEADLESS games, with three real scenes. jsdom supplies the DOM;
vitest-canvas-mock supplies canvas APIs; test/setup.ts dispatches load events for
Phaser's embedded default texture images, which jsdom does not load. No Phaser
scene, scene manager, or game is mocked. The scripted core double is the external
SDK boundary. No network ads or paid requests run in these tests.

Builds include ESM, CommonJS, source maps, and declarations for both formats.
MIT licensed.
