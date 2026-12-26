import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Schreibt den Service Worker mit der Liste der gebauten Dateien. Schriften lädt er erst bei Bedarf. */
function serviceWorker(): Plugin {
  return {
    name: 'engram-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_o, bundle) {
      const gebaut = Object.keys(bundle).filter((d) => !/\.(woff2?|map|html)$/.test(d)), oeffentlich = readdirSync('src/web/public');
      const dateien = ['/index.html', ...[...gebaut, ...oeffentlich].map((d) => `/${d}`)].sort(), vorlage = readFileSync('src/web/sw.js', 'utf8');
      const inhalt = Object.values(bundle).map((d) => ('code' in d ? d.code : String(d.source))).join('');
      const fassung = createHash('sha256').update(inhalt + dateien.join() + vorlage + oeffentlich.map((d) => readFileSync(`src/web/public/${d}`, 'base64')).join()).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: vorlage.replace('__FASSUNG__', fassung).replace('__DATEIEN__', JSON.stringify(dateien)) });
    },
  };
}

export default defineConfig({
  root: 'src/web',
  build: { outDir: '../../dist/web', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0, license: { fileName: 'lizenzen.md' } },
  plugins: [serviceWorker()],
  server: { proxy: { '/api': 'http://localhost:8080', '/auth': 'http://localhost:8080' } },
});
