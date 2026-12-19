import type Phaser from 'phaser';
import type {
  AdMode, AdEnvironment, AdOutcome, BreakOptions, GameSdkResult,
  InitOptions, InitResult, PhaserAds, PhaserAdsOptions,
} from './types';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function checkedResult(result: GameSdkResult): GameSdkResult {
  if (!result || typeof result.success !== 'boolean') throw new Error('Invalid SDK result');
  return { ...result };
}

export function createPhaserAds({ game, sdk, scenes = 'active', muteAudio = true }: PhaserAdsOptions): PhaserAds {
  let destroyed = false;
  let gameDestroyed = false;
  let ready = false;
  let mode: AdMode | null = null;
  let environment: AdEnvironment = null;
  let simulated = false;
  let initPromise: Promise<InitResult> | undefined;
  let active: { cancel: () => void } | undefined;
  const pending = new Set<() => void>();

  const failure = (error: string, detail?: string): AdOutcome => ({
    success: false, rewarded: false, error, mode,
    ...(detail === undefined ? {} : { message: detail }),
  });

  function owned<T>(run: () => Promise<T>, cancelled: () => T, failed: (error: unknown) => T): Promise<T> {
    return new Promise(resolve => {
      let settled = false;
      const settle = (result: T) => {
        if (settled) return;
        settled = true;
        pending.delete(cancel);
        resolve(result);
      };
      const cancel = () => settle(cancelled());
      pending.add(cancel);
      Promise.resolve().then(() => destroyed ? cancelled() : run()).then(
        result => settle(result), error => settle(failed(error)),
      );
    });
  }

  function init(options?: InitOptions): Promise<InitResult> {
    const cancelled = (): InitResult => ({ environment, mode: mode ?? 'live', simulated, error: 'cancelled' });
    if (destroyed) return Promise.resolve(cancelled());
    if (!initPromise) {
      initPromise = owned(async () => {
        const result = await sdk.init(options);
        if (destroyed) return cancelled();
        if (!result || !['live', 'test'].includes(result.mode)
          || ![null, 'ezoic', 'local', 'unavailable'].includes(result.environment)) {
          throw new Error('Invalid SDK init result');
        }
        mode = result.mode;
        environment = result.environment;
        simulated = result.simulated === true;
        ready = !result.error;
        return result;
      }, cancelled, error => ({ environment, mode: mode ?? 'live', simulated, error: 'internal', message: message(error) }));
    }
    return initPromise;
  }

  function runBreak(kind: 'commercial' | 'rewarded', options: BreakOptions = {}): Promise<AdOutcome> {
    if (destroyed) return Promise.resolve(failure('cancelled'));
    if (!ready) return Promise.resolve(failure('notReady'));
    if (active) return Promise.resolve(failure('busy'));

    return new Promise(resolve => {
      let settled = false;
      let started = false;
      let muted = false;
      let lifecycleError: string | undefined;
      const paused = new Map<string, { scene: Phaser.Scene; invalidate: () => void }>();

      function restore(): void {
        let restoreError: unknown;
        for (const [key, { scene, invalidate }] of paused) {
          try {
            scene.sys.events.off('shutdown', invalidate);
            scene.sys.events.off('destroy', invalidate);
            // A new scene with the same key does not belong to this break.
            if (!gameDestroyed && game.scene.getScene(key) === scene && scene.sys.isPaused()) game.scene.resume(key);
          } catch (error) { restoreError ??= error; }
        }
        paused.clear();
        try {
          if (!gameDestroyed && muted && game.sound.mute) game.sound.mute = false;
        } catch (error) { restoreError ??= error; }
        muted = false;
        if (restoreError !== undefined) throw restoreError;
      }

      function finish(value: GameSdkResult): void {
        if (settled) return;
        settled = true;
        let result: GameSdkResult;
        try { result = checkedResult(value); }
        catch (error) { result = { success: false, error: 'internal', message: message(error) }; }
        if (lifecycleError !== undefined && result.error !== 'cancelled') {
          result = { success: false, error: 'lifecycle', message: lifecycleError };
        }
        try { restore(); }
        catch (error) { result = { success: false, error: 'lifecycle', message: message(error) }; }
        if (destroyed) result = failure('cancelled');
        active = undefined;
        resolve({ ...result, rewarded: kind === 'rewarded' && result.success === true && result.rewarded === true, mode });
      }

      active = { cancel: () => finish(failure('cancelled')) };

      function onStart(): void {
        if (settled || started) return;
        started = true;
        try {
          const targets = scenes === 'active'
            ? game.scene.getScenes(true)
            : scenes.map(key => game.scene.getScene(key)).filter((scene): scene is Phaser.Scene => !!scene);
          for (const scene of targets) {
            if (settled) return;
            if (scene.sys.isActive() && !scene.sys.isPaused()) {
              const key = scene.sys.settings.key;
              const invalidate = () => {
                paused.delete(key);
                scene.sys.events.off('shutdown', invalidate);
                scene.sys.events.off('destroy', invalidate);
              };
              paused.set(key, { scene, invalidate });
              scene.sys.events.once('shutdown', invalidate);
              scene.sys.events.once('destroy', invalidate);
              game.scene.pause(key);
            }
          }
          if (settled) return;
          if (muteAudio && !game.sound.mute) {
            muted = true;
            game.sound.mute = true;
          }
          if (settled || destroyed) return;
          options.onStart?.();
        } catch (error) {
          // The visible ad still owns pause/mute until its terminal result.
          lifecycleError = message(error);
        }
      }

      try {
        const result = kind === 'commercial'
          ? sdk.commercialBreak({ ...options, onStart })
          : sdk.rewardedBreak({ ...options, onStart });
        Promise.resolve(result).then(finish, error => finish({ success: false, error: 'internal', message: message(error) }));
      } catch (error) {
        finish({ success: false, error: 'internal', message: message(error) });
      }
    });
  }

  function gameplay(kind: 'gameplayStart' | 'gameplayStop'): Promise<GameSdkResult> {
    if (destroyed) return Promise.resolve(failure('cancelled'));
    if (!ready) return Promise.resolve(failure('notReady'));
    return owned(async () => checkedResult(await sdk[kind]()), () => failure('cancelled'),
      error => ({ success: false, error: 'internal', message: message(error) }));
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    game.events.off('destroy', onGameDestroy);
    active?.cancel();
    for (const cancel of pending) cancel();
  }

  function onGameDestroy(): void {
    gameDestroyed = true;
    destroy();
  }

  game.events.once('destroy', onGameDestroy);

  return {
    init,
    commercialBreak: options => runBreak('commercial', options),
    rewardedBreak: options => runBreak('rewarded', options),
    gameplayStart: () => gameplay('gameplayStart'),
    gameplayStop: () => gameplay('gameplayStop'),
    get busy() { return active !== undefined; },
    get mode() { return mode; },
    get environment() { return environment; },
    get simulated() { return simulated; },
    destroy,
  };
}
