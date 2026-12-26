import { defineConfig, type Plugin } from 'vite';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = import.meta.dirname, app = resolve(root, 'vendor/discobot');
// Discobot's drum recordings are copied from it, not kept here twice.
const recordings = (): Plugin => ({
  name: 'discobot-recordings',
  buildStart() {
    const from = resolve(app, 'ui/public'), to = resolve(root, 'public');
    if (!existsSync(resolve(from, 'waves.bin'))) throw new Error('Discobot is missing. Run: git submodule update --init');
    mkdirSync(resolve(to, 'sounds'), { recursive: true });
    for (const file of ['waves.bin', 'sounds/kit-gogodze.bin', 'sounds/kit-swirly.bin']) cpSync(resolve(from, file), resolve(to, file));
  },
});
export default defineConfig({
  base: '/discobot-smithereens/',
  plugins: [recordings()],
  resolve: { alias: { '@discobot/engine': resolve(app, 'engine/src/index.ts'), '@app': resolve(app, 'ui/src') } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { port: 3700 },
});
