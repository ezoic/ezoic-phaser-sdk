# Catch five stars

Build the SDK at the repo root with `npm ci && npm run build`, then run
`npm install && npm run dev` here. The example needs the published
`@ezoic/game-sdk` 1.0.0 or newer. If that package is not yet public, wait for its
release before installing this example.

Move the blue paddle with the arrow keys or pointer. Catch five stars to finish
a round and request a commercial break. Click **Watch ad for +10 coins** for a
rewarded break. Coins increase only on confirmed rewarded success.

Default mode is **TEST (simulated)**. Use `?mode=live` on an Ezoic-integrated host
for real ads; live mode never falls back to test fills. The status shows mode,
environment and the full last outcome. `npm run build` checks TypeScript and
builds the static app. `npm run preview` serves that build locally.
