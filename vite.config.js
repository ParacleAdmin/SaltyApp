import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * `--mode demo` builds the GitHub Pages version: the server/ routes run in the browser,
 * with these Node-only modules swapped for browser versions in src/demo/.
 */
function demoBackend() {
  const swap = {
    express: 'src/demo/express.js',
    './db.js': 'src/demo/db.js',
    './platform.js': 'src/demo/platform.js',
  };
  return {
    name: 'saltybank-demo-backend',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !swap[source]) return null;
      if (!importer.replace(/\\/g, '/').includes('/server/')) return null;
      // normalizePath: on Windows a backslash id would load a second copy of the module (and a second database)
      return normalizePath(path.join(root, swap[source]));
    },
  };
}

/**
 * GitHub Pages serves 404.html for unknown paths; make it the app so deep links (/b/..., /join/...) work.
 * Pages other sites link to (the policies on Google's consent screen) get a copy of their own, so they
 * answer 200 rather than 404.
 */
const LINKED_PAGES = ['terms', 'privacy'];
function spaFallback() {
  return {
    name: 'saltybank-404',
    closeBundle() {
      const dist = path.join(root, 'dist');
      const index = path.join(dist, 'index.html');
      if (!fs.existsSync(index)) return;
      // Served from a domain's root (Cloudflare Pages): one rewrite rule does it, and a 404.html would only get in its way.
      if (process.env.PAGES_BASE === '/') fs.writeFileSync(path.join(dist, '_redirects'), '/* /index.html 200\n');
      else fs.copyFileSync(index, path.join(dist, '404.html'));
      for (const page of LINKED_PAGES) {
        fs.mkdirSync(path.join(dist, page), { recursive: true });
        fs.copyFileSync(index, path.join(dist, page, 'index.html'));
      }
    },
  };
}

/**
 * Modes:
 *   (default)  served by the Node server (npm run dev / npm start)
 *   demo       GitHub Pages, server/ running in the browser (npm run build:demo)
 *   supabase   GitHub Pages, Supabase Auth + Edge Function "api" (npm run build:supabase, .env.supabase)
 */
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  const pages = demo || mode === 'supabase';
  return {
    base: pages ? process.env.PAGES_BASE || '/SaltyApp/' : '/',
    plugins: [react(), ...(demo ? [demoBackend()] : []), ...(pages ? [spaFallback()] : [])],
  };
});
