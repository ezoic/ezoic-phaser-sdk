import 'vitest-canvas-mock';
import { vi } from 'vitest';

// jsdom does not load Phaser's embedded default texture images.
Object.defineProperty(HTMLImageElement.prototype, 'src', {
  configurable: true,
  get() { return this.getAttribute('src') ?? ''; },
  set(value: string) {
    this.setAttribute('src', value);
    Object.defineProperty(this, 'width', { configurable: true, value: 32 });
    Object.defineProperty(this, 'height', { configurable: true, value: 32 });
    queueMicrotask(() => this.dispatchEvent(new Event('load')));
  },
});
window.focus = vi.fn();
