import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const watch = process.argv.includes('--watch');
const require = createRequire(import.meta.url);

// codicon font/css shipped from devDependency into dist (no runtime deps)
const codiconDir = dirname(require.resolve('@vscode/codicons/dist/codicon.css'));
mkdirSync('dist', { recursive: true });
copyFileSync(join(codiconDir, 'codicon.css'), 'dist/codicon.css');
copyFileSync(join(codiconDir, 'codicon.ttf'), 'dist/codicon.ttf');

const common = { bundle: true, sourcemap: true, minify: !watch };
const contexts = await Promise.all([
  esbuild.context({ ...common, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js', platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'] }),
  esbuild.context({ ...common, entryPoints: ['src/webview/main.ts'], outfile: 'dist/webview.js', platform: 'browser', format: 'iife', target: 'es2022' }),
  esbuild.context({ ...common, entryPoints: ['src/webview/style.css'], outfile: 'dist/webview.css' }),
]);

if (watch) {
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.dispose()));
}
