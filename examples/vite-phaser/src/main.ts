import Phaser from 'phaser';
import { createGameSDK } from '@ezoic/game-sdk';
import { createPhaserAds } from '@ezoic/phaser-sdk';
import type { GameSdkResult } from '@ezoic/phaser-sdk';

const mode = new URLSearchParams(location.search).get('mode') === 'live' ? 'live' : 'test';
const score = document.querySelector<HTMLParagraphElement>('#score')!;
const status = document.querySelector<HTMLPreElement>('#status')!;
const reward = document.querySelector<HTMLButtonElement>('#reward')!;
let round = 1;
let coins = 0;
let caught = 0;
let waiting = true;
let ready = false;
let disposed = false;

function showScore() {
  if (disposed) return;
  score.textContent = `Round ${round} · ${caught}/5 stars · ${coins} coins`;
}
function showResult(label: string, result: GameSdkResult | object) {
  if (disposed) return;
  const test = ads.simulated ? 'TEST (simulated)' : ads.mode?.toUpperCase();
  status.textContent = `${test ?? mode} · environment: ${ads.environment ?? 'unknown'}\n${label}: ${JSON.stringify(result)}`;
}
function controls() {
  if (disposed) return;
  reward.disabled = !ready || waiting || ads.busy;
}

class CatchGame extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private star!: Phaser.GameObjects.Arc;
  private arrows?: Phaser.Types.Input.Keyboard.CursorKeys;

  constructor() { super('play'); }
  create() {
    this.add.text(16, 16, 'Catch five stars to finish each round', { color: '#f3f4f6', fontSize: '18px' });
    this.player = this.add.rectangle(320, 330, 90, 18, 0x60a5fa);
    this.star = this.add.circle(Phaser.Math.Between(20, 620), 50, 10, 0xfbbf24);
    this.arrows = this.input.keyboard?.createCursorKeys();
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!waiting) this.player.x = Phaser.Math.Clamp(pointer.x, 45, 595);
    });
    showScore();
  }
  override update(_time: number, delta: number) {
    if (disposed || waiting || ads.busy) return;
    const step = Math.min(delta, 40) / 1000;
    if (this.arrows?.left.isDown) this.player.x -= 350 * step;
    if (this.arrows?.right.isDown) this.player.x += 350 * step;
    this.player.x = Phaser.Math.Clamp(this.player.x, 45, 595);
    this.star.y += (150 + round * 10) * step;
    if (Math.abs(this.star.y - this.player.y) < 18 && Math.abs(this.star.x - this.player.x) < 50) {
      caught++;
      coins++;
      this.resetStar();
      showScore();
      if (caught === 5) void nextRound();
    } else if (this.star.y > 365) this.resetStar();
  }
  private resetStar() {
    this.star.setPosition(Phaser.Math.Between(20, 620), 50);
  }
}

const sdk = createGameSDK();
const game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: 640, height: 380,
  backgroundColor: '#1f2937', scene: [CatchGame],
});
const ads = createPhaserAds({ game, sdk });

async function nextRound() {
  waiting = true;
  controls();
  const stopped = await ads.gameplayStop();
  if (disposed) return;
  showResult('Gameplay stop', stopped);
  const result = await ads.commercialBreak({ position: 'midgame' });
  if (disposed) return;
  showResult('Between rounds', result);
  round++;
  caught = 0;
  showScore();
  const gameplay = await ads.gameplayStart();
  if (disposed) return;
  if (!gameplay.success) showResult('Gameplay start', gameplay);
  waiting = false;
  controls();
}

reward.addEventListener('click', async () => {
  if (disposed || !ready || waiting || ads.busy) return;
  waiting = true;
  controls();
  const stopped = await ads.gameplayStop();
  if (disposed) return;
  showResult('Gameplay stop', stopped);
  const result = await ads.rewardedBreak({ rewardName: '10 coins' });
  if (disposed) return;
  if (result.rewarded) coins += 10;
  showScore();
  showResult('Rewarded break', result);
  const gameplay = await ads.gameplayStart();
  if (disposed) return;
  if (!gameplay.success) showResult('Gameplay start', gameplay);
  waiting = false;
  controls();
});

async function start() {
  const result = await ads.init({ mode });
  if (disposed) return;
  showResult('Init', result);
  ready = !result.error;
  waiting = false;
  controls();
  if (ready) {
    const gameplay = await ads.gameplayStart();
    if (disposed) return;
    if (!gameplay.success) showResult('Gameplay start', gameplay);
  }
}
void start();

window.addEventListener('pagehide', () => {
  disposed = true;
  ads.destroy();
  sdk.destroy();
  game.destroy(true);
}, { once: true });
