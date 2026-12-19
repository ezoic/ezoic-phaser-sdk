import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'jsdom', setupFiles: ['test/setup.ts'], globals: true,
    environmentOptions: { jsdom: { pretendToBeVisual: true } },
    projects: [
      { extends: true, test: { name: 'Phaser 4.3' } },
      {
        extends: true,
        resolve: { alias: { phaser: fileURLToPath(new URL('./node_modules/phaser3/dist/phaser.esm.js', import.meta.url)) } },
        test: { name: 'Phaser 3.90' },
      },
    ],
  },
});
