import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Quantise large PNGs during `build:single` only. Source files and the static
 * build are untouched. Vite inlines `?url` images as data: URLs inside the JS
 * chunk before assets appear in the bundle, so this plugin rewrites those
 * data URLs in the JS (and then vite-plugin-singlefile inlines the JS).
 */
function compressPngsForSingle(): Plugin {
  const script = join(import.meta.dirname, 'tools/compress-png-for-single.py');

  const shrink = (src: Buffer): Buffer => {
    if (src.length < 80_000) return src;
    const dir = mkdtempSync(join(tmpdir(), 'single-png-'));
    try {
      const inp = join(dir, 'in.png');
      const out = join(dir, 'out.png');
      writeFileSync(inp, src);
      const r = spawnSync('python3', [script, inp, out], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`compress-png-for-single failed: ${r.stderr || r.stdout}`);
      const next = readFileSync(out);
      return next.length < src.length ? next : src;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  const rewrite = (text: string): string =>
    text.replace(/data:image\/png;base64,([A-Za-z0-9+/]+={0,2})/g, (all, b64: string) => {
      const src = Buffer.from(b64, 'base64');
      const next = shrink(src);
      if (next === src || next.length >= src.length) return all;
      return `data:image/png;base64,${next.toString('base64')}`;
    });

  return {
    name: 'compress-pngs-for-single',
    apply: 'build',
    generateBundle(_opts, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk' && item.code) item.code = rewrite(item.code);
        else if (item.type === 'asset' && typeof item.source === 'string') item.source = rewrite(item.source);
      }
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const single = mode === 'single';
  const buildMode = command === 'serve' ? 'dev' : single ? 'single' : 'static';
  return {
    // Pages serves the site under /pet-hospital-game/; the single file and a future Capacitor build use relative paths.
    base: mode === 'static' ? '/pet-hospital-game/' : './',
    define: { __BUILD_MODE__: JSON.stringify(buildMode) },
    // Compress first, then inline (vite-plugin-singlefile also hooks generateBundle).
    plugins: single ? [compressPngsForSingle(), viteSingleFile()] : [],
    build: {
      outDir: single ? 'release/single' : 'release/static',
      emptyOutDir: true,
      chunkSizeWarningLimit: 2000, // Phaser alone is ~1.4 MB minified

      ...(single ? { assetsInlineLimit: 100_000_000, cssCodeSplit: false } : {}),
    },
  };
});
