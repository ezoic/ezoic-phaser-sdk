import type Phaser from 'phaser';

export type AdMode = 'live' | 'test';
export type AdEnvironment = 'ezoic' | 'local' | 'unavailable' | null;
export interface InitOptions {
  mode?: AdMode;
  breakCooldownSec?: number;
  [key: string]: unknown;
}
export interface InitResult {
  environment: AdEnvironment;
  mode: AdMode;
  simulated?: boolean;
  error?: string;
  message?: string;
}
export interface BreakOptions {
  position?: 'preroll' | 'midgame';
  format?: 'auto' | 'display' | 'video';
  rewardName?: string;
  onStart?: () => void;
  [key: string]: unknown;
}
export interface GameSdkResult {
  success: boolean;
  error?: string;
  message?: string;
  rewarded?: boolean;
  watched?: boolean;
  simulated?: boolean;
}
/** The caller owns this SDK. The adapter never destroys it. */
export interface EzoicGameSdkLike {
  init(options?: InitOptions): Promise<InitResult>;
  commercialBreak(options?: BreakOptions): Promise<GameSdkResult>;
  rewardedBreak(options?: BreakOptions): Promise<GameSdkResult>;
  gameplayStart(): Promise<GameSdkResult>;
  gameplayStop(): Promise<GameSdkResult>;
}
export interface AdOutcome extends GameSdkResult {
  rewarded: boolean;
  mode: AdMode | null;
}
export interface PhaserAdsOptions {
  game: Phaser.Game;
  sdk: EzoicGameSdkLike;
  scenes?: 'active' | string[];
  muteAudio?: boolean;
}
export interface PhaserAds {
  init(options?: InitOptions): Promise<InitResult>;
  commercialBreak(options?: BreakOptions): Promise<AdOutcome>;
  rewardedBreak(options?: BreakOptions): Promise<AdOutcome>;
  gameplayStart(): Promise<GameSdkResult>;
  gameplayStop(): Promise<GameSdkResult>;
  readonly busy: boolean;
  readonly mode: AdMode | null;
  readonly environment: AdEnvironment;
  readonly simulated: boolean;
  destroy(): void;
}
