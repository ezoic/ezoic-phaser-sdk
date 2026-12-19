import type Phaser from 'phaser';
import * as PhaserModule from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPhaserAds } from '../src';
import type { BreakOptions, GameSdkResult, InitResult, PhaserAds } from '../src';

// Phaser 3 ESM has named exports; Phaser 4 also provides the default namespace.
const RuntimePhaser = ('default' in PhaserModule ? PhaserModule.default : PhaserModule) as typeof Phaser;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

class ScriptedSdk {
  result = deferred<GameSdkResult>();
  options?: BreakOptions;
  init = vi.fn(async (): Promise<InitResult> => ({ mode: 'test', environment: 'local', simulated: true }));
  commercialBreak = vi.fn((options?: BreakOptions) => { this.options = options; return this.result.promise; });
  rewardedBreak = vi.fn((options?: BreakOptions) => { this.options = options; return this.result.promise; });
  gameplayStart = vi.fn(async () => ({ success: true }));
  gameplayStop = vi.fn(async () => ({ success: true }));
  destroy = vi.fn();
  start() { this.options?.onStart?.(); }
}

let game: Phaser.Game;
let sdk: ScriptedSdk;
let ads: PhaserAds;
let gameDead = false;
const keys = ['play', 'hud', 'menu'];

async function createGame(): Promise<Phaser.Game> {
  return new Promise(resolve => {
    let created = 0;
    const scenes = keys.map(key => class extends RuntimePhaser.Scene {
      constructor() { super({ key, active: true }); }
      create() {
        created++;
        if (created === keys.length) queueMicrotask(() => {
          instance.loop.stop();
          resolve(instance);
        });
      }
    });
    const instance = new RuntimePhaser.Game({
      type: RuntimePhaser.HEADLESS, width: 320, height: 200,
      banner: false, audio: { noAudio: true }, scene: scenes,
      fps: { forceSetTimeOut: true },
    });
  });
}

function expectPaused(paused: boolean) {
  for (const key of keys) expect(game.scene.isPaused(key), key).toBe(paused);
  expect(game.sound.mute).toBe(paused);
}

beforeEach(async () => {
  game = await createGame();
  gameDead = false;
  game.events.once('destroy', () => { gameDead = true; });
  sdk = new ScriptedSdk();
  ads = createPhaserAds({ game, sdk });
});
afterEach(() => {
  ads.destroy();
  if (!gameDead) { game.destroy(true); game.headlessStep(0, 0); }
});

describe('Phaser scene and audio lifecycle', () => {
  it('does not pause before onStart and pauses before the caller hook', async () => {
    await ads.init({ mode: 'test' });
    const onStart = vi.fn(() => expectPaused(true));
    const pending = ads.commercialBreak({ onStart, position: 'midgame', custom: 42 });
    expectPaused(false);
    expect(sdk.options).toMatchObject({ position: 'midgame', custom: 42 });
    sdk.start();
    expect(onStart).toHaveBeenCalledOnce();
    sdk.result.resolve({ success: true, watched: true, simulated: true, message: 'shown' });
    expect(await pending).toEqual({ success: true, rewarded: false, mode: 'test', watched: true, simulated: true, message: 'shown' });
    expectPaused(false);
  });

  it('leaves state untouched for no-fill without onStart', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.result.resolve({ success: false, error: 'unfilled' });
    expect(await pending).toMatchObject({ success: false, error: 'unfilled', rewarded: false });
    expectPaused(false);
  });

  it('restores state after no-fill following onStart', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.start();
    expectPaused(true);
    sdk.result.resolve({ success: false, error: 'unfilled' });
    expect(await pending).toMatchObject({ error: 'unfilled' });
    expectPaused(false);
  });

  it('restores state after SDK rejection', async () => {
    await ads.init();
    const pending = ads.rewardedBreak();
    sdk.start();
    sdk.result.reject(new Error('broken'));
    expect(await pending).toMatchObject({ success: false, error: 'internal', message: 'broken', rewarded: false });
    expectPaused(false);
  });

  it('restores state after synchronous SDK throw following onStart', async () => {
    await ads.init();
    sdk.commercialBreak.mockImplementation(options => { options?.onStart?.(); throw new Error('sync'); });
    expect(await ads.commercialBreak()).toMatchObject({ error: 'internal', message: 'sync' });
    expectPaused(false);
  });

  it('keeps the game paused after a caller hook throws until the ad ends', async () => {
    await ads.init();
    const pending = ads.commercialBreak({ onStart() { throw new Error('caller'); } });
    sdk.start();
    expectPaused(true);
    expect(ads.busy).toBe(true);
    sdk.result.resolve({ success: true });
    expect(await pending).toMatchObject({ success: false, error: 'lifecycle', message: 'caller' });
    expectPaused(false);
  });

  it('does not resume a pre-paused scene or unmute pre-muted sound', async () => {
    await ads.init();
    game.scene.pause('menu');
    game.sound.mute = true;
    const pending = ads.commercialBreak();
    sdk.start();
    sdk.result.resolve({ success: true });
    await pending;
    expect(game.scene.isActive('play')).toBe(true);
    expect(game.scene.isActive('hud')).toBe(true);
    expect(game.scene.isPaused('menu')).toBe(true);
    expect(game.sound.mute).toBe(true);
  });

  it('only pauses named active scenes and honors muteAudio false', async () => {
    ads.destroy();
    ads = createPhaserAds({ game, sdk, scenes: ['play', 'missing'], muteAudio: false });
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.start();
    expect(game.scene.isPaused('play')).toBe(true);
    expect(game.scene.isActive('hud')).toBe(true);
    expect(game.sound.mute).toBe(false);
    sdk.result.resolve({ success: true });
    await pending;
    expectPaused(false);
  });

  it('does not resume a scene stopped during an ad', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.start();
    game.scene.stop('play');
    sdk.result.resolve({ success: true });
    await pending;
    expect(game.scene.isActive('play')).toBe(false);
    expect(game.scene.isPaused('play')).toBe(false);
    expect(game.scene.isActive('hud')).toBe(true);
  });

  it('does not resume a stopped and restarted scene paused by the game', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.start();
    game.scene.stop('play');
    game.scene.start('play');
    game.scene.pause('play');
    sdk.result.resolve({ success: true });
    await pending;
    expect(game.scene.isPaused('play')).toBe(true);
    expect(game.scene.isActive('hud')).toBe(true);
  });

  it('does not resume a replacement scene with the same key', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.start();
    game.scene.remove('play');
    game.scene.add('play', new RuntimePhaser.Scene({ key: 'play' }), true);
    game.scene.pause('play');
    sdk.result.resolve({ success: true });
    await pending;
    expect(game.scene.isPaused('play')).toBe(true);
  });

  it('does not resume again or unmute again when the game already restored state', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.start();
    game.scene.resume('play');
    game.sound.mute = false;
    const resume = vi.spyOn(game.scene, 'resume');
    sdk.result.resolve({ success: true });
    await pending;
    expect(resume.mock.calls.map(call => call[0])).toEqual(['hud', 'menu']);
    expectPaused(false);
  });

  it('cancels and restores on destroy without destroying the injected SDK', async () => {
    await ads.init();
    const pending = ads.rewardedBreak();
    sdk.start();
    const destroyListeners = game.events.listenerCount('destroy');
    ads.destroy();
    expect(await pending).toMatchObject({ success: false, error: 'cancelled', rewarded: false });
    expectPaused(false);
    expect(ads.busy).toBe(false);
    expect(sdk.destroy).not.toHaveBeenCalled();
    expect(game.events.listenerCount('destroy')).toBe(destroyListeners - 1);
    expect(await ads.commercialBreak()).toMatchObject({ error: 'cancelled' });
    expect(await ads.rewardedBreak()).toMatchObject({ error: 'cancelled' });
    expect(await ads.gameplayStart()).toMatchObject({ error: 'cancelled' });
    expect(await ads.gameplayStop()).toMatchObject({ error: 'cancelled' });
    expect(await ads.init()).toMatchObject({ error: 'cancelled' });
  });

  it('ignores late core success and late onStart after cancel', async () => {
    await ads.init();
    const onStart = vi.fn();
    const pending = ads.rewardedBreak({ onStart });
    ads.destroy();
    const outcome = await pending;
    sdk.start();
    sdk.result.resolve({ success: true, rewarded: true });
    await sdk.result.promise;
    await Promise.resolve();
    expect(outcome).toMatchObject({ error: 'cancelled', rewarded: false });
    expect(onStart).not.toHaveBeenCalled();
    expectPaused(false);
  });

  it('cancels on real game destruction without resuming scenes or unmuting', async () => {
    await ads.init();
    const pending = ads.rewardedBreak();
    sdk.start();
    const resume = vi.spyOn(game.scene, 'resume');
    const setMute = vi.spyOn(game.sound, 'mute', 'set');
    game.destroy(true);
    game.headlessStep(0, 0);
    expect(await pending).toMatchObject({ error: 'cancelled', rewarded: false });
    expect(resume).not.toHaveBeenCalled();
    expect(setMute).not.toHaveBeenCalled();
    expect(ads.busy).toBe(false);
  });

  it('lets destroy from a real resume event cancel an otherwise rewarded result', async () => {
    await ads.init();
    const pending = ads.rewardedBreak();
    sdk.start();
    game.scene.getScene('play').sys.events.once('resume', () => ads.destroy());
    sdk.result.resolve({ success: true, rewarded: true });
    expect(await pending).toMatchObject({ success: false, rewarded: false, error: 'cancelled' });
    expectPaused(false);
  });

  it('does not call caller onStart after a real mute event destroys the adapter', async () => {
    await ads.init();
    const onStart = vi.fn();
    const pending = ads.rewardedBreak({ onStart });
    game.sound.destroy();
    game.sound = new RuntimePhaser.Sound.HTML5AudioSoundManager(game);
    game.sound.once(RuntimePhaser.Sound.Events.GLOBAL_MUTE, () => ads.destroy());
    sdk.start();
    expect(await pending).toMatchObject({ error: 'cancelled', rewarded: false });
    expect(onStart).not.toHaveBeenCalled();
    expectPaused(false);
  });

  it('ignores duplicate start events', async () => {
    await ads.init();
    const onStart = vi.fn();
    const pending = ads.commercialBreak({ onStart });
    sdk.start();
    sdk.start();
    sdk.result.resolve({ success: true });
    await pending;
    expect(onStart).toHaveBeenCalledOnce();
    expectPaused(false);
  });
});

describe('SDK boundary', () => {
  it('caches init and blocks breaks until init resolves', async () => {
    const ready = deferred<InitResult>();
    sdk.init.mockImplementation(() => ready.promise);
    expect(await ads.commercialBreak()).toMatchObject({ error: 'notReady', rewarded: false });
    const first = ads.init({ mode: 'test', breakCooldownSec: 15, extra: 'kept' });
    expect(ads.init({ mode: 'live' })).toBe(first);
    await Promise.resolve();
    expect(sdk.init).toHaveBeenCalledExactlyOnceWith({ mode: 'test', breakCooldownSec: 15, extra: 'kept' });
    expect(await ads.rewardedBreak()).toMatchObject({ error: 'notReady' });
    expect(sdk.commercialBreak).not.toHaveBeenCalled();
    expect(sdk.rewardedBreak).not.toHaveBeenCalled();
    ready.resolve({ mode: 'test', environment: 'local', simulated: true });
    await first;
    expect(ads.mode).toBe('test');
    expect(ads.environment).toBe('local');
    expect(ads.simulated).toBe(true);
  });

  it('keeps failed init unready and handles rejection', async () => {
    sdk.init.mockRejectedValue(new Error('init failure'));
    expect(await ads.init()).toMatchObject({ error: 'internal', message: 'init failure' });
    expect(await ads.commercialBreak()).toMatchObject({ error: 'notReady' });
  });

  it('keeps a core init error unready', async () => {
    sdk.init.mockResolvedValue({ mode: 'live', environment: 'unavailable', error: 'unavailable' });
    expect(await ads.init()).toMatchObject({ error: 'unavailable' });
    expect(await ads.commercialBreak()).toMatchObject({ error: 'notReady' });
  });

  it('ignores init resolution after destroy', async () => {
    const ready = deferred<InitResult>();
    sdk.init.mockImplementation(() => ready.promise);
    const pending = ads.init();
    await Promise.resolve();
    ads.destroy();
    expect(await pending).toMatchObject({ error: 'cancelled' });
    ready.resolve({ mode: 'test', environment: 'local', simulated: true });
    await ready.promise;
    await Promise.resolve();
    expect(ads.mode).toBe(null);
    expect(ads.environment).toBe(null);
  });

  it('rejects overlap without calling the core again', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    expect(ads.busy).toBe(true);
    expect(await ads.rewardedBreak()).toMatchObject({ error: 'busy', rewarded: false });
    expect(sdk.rewardedBreak).not.toHaveBeenCalled();
    expect(sdk.commercialBreak).toHaveBeenCalledOnce();
    sdk.result.resolve({ success: true });
    await pending;
    expect(ads.busy).toBe(false);
  });

  it.each([
    [true, true, true], [true, false, false], [true, undefined, false],
    [false, true, false], [false, false, false],
  ])('grants reward only for success=%s and rewarded=%s', async (success, rewarded, expected) => {
    await ads.init();
    const pending = ads.rewardedBreak({ rewardName: 'coins', extra: 17 });
    expect(sdk.options).toMatchObject({ rewardName: 'coins', extra: 17 });
    sdk.result.resolve({ success, rewarded, simulated: true });
    expect(await pending).toMatchObject({ success, rewarded: expected, mode: 'test', simulated: true });
  });

  it('never grants rewards for commercial breaks', async () => {
    await ads.init();
    const pending = ads.commercialBreak();
    sdk.result.resolve({ success: true, rewarded: true });
    expect(await pending).toMatchObject({ rewarded: false });
  });

  it('cancels pending gameplay promptly and suppresses late success', async () => {
    await ads.init();
    const result = deferred<GameSdkResult>();
    sdk.gameplayStart.mockImplementation(() => result.promise);
    const pending = ads.gameplayStart();
    await Promise.resolve();
    ads.destroy();
    const outcome = await pending;
    expect(outcome).toMatchObject({ error: 'cancelled' });
    result.resolve({ success: true });
    await result.promise;
    expect(outcome.success).toBe(false);
  });

  it('restores state and settles an invalid injected SDK result', async () => {
    await ads.init();
    const pending = ads.rewardedBreak();
    sdk.start();
    sdk.result.resolve(null as unknown as GameSdkResult);
    expect(await pending).toMatchObject({ error: 'internal', message: 'Invalid SDK result', rewarded: false });
    expectPaused(false);
    expect(ads.busy).toBe(false);
  });

  it('passes gameplay calls through and contains their errors', async () => {
    expect(await ads.gameplayStart()).toMatchObject({ error: 'notReady' });
    await ads.init();
    expect(await ads.gameplayStart()).toEqual({ success: true });
    expect(await ads.gameplayStop()).toEqual({ success: true });
    sdk.gameplayStop.mockRejectedValue(new Error('stop failed'));
    expect(await ads.gameplayStop()).toMatchObject({ error: 'internal', message: 'stop failed' });
  });
});
