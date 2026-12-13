// Bundles the game into ../android/app/src/main/assets/game (or OUT_DIR)
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
const out = process.env.OUT_DIR || '../android/app/src/main/assets/game';
mkdirSync(out, { recursive: true });
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: `${out}/game.js`, legalComments: 'none' });
cpSync('src/index.html', `${out}/index.html`);
cpSync('public/assets', `${out}/assets`, { recursive: true });
console.log('built ->', out);
