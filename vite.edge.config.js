import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * `npm run build:api` bundles the server/ routes into one file for the Supabase Edge Function
 * (supabase/functions/api/app.js), with the Node-only modules swapped for Supabase versions.
 */
const swap = {
  express: 'src/demo/express.js',
  './db.js': 'server/edge/db.js',
  './platform.js': 'server/edge/platform.js',
  './identity.js': 'server/edge/identity.js',
};

export default defineConfig({
  plugins: [
    {
      name: 'saltybank-edge-modules',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !swap[source]) return null;
        if (!importer.replace(/\\/g, '/').includes('/server/')) return null;
        return normalizePath(path.join(root, swap[source]));
      },
    },
  ],
  ssr: { noExternal: true },
  build: {
    ssr: 'server/edge/main.js',
    outDir: 'supabase/functions/api',
    emptyOutDir: false,
    target: 'esnext',
    minify: false,
    copyPublicDir: false,
    rollupOptions: {
      // Deno loads these itself (npm: packages, Node built-ins).
      external: [/^npm:/, /^node:/],
      output: { entryFileNames: 'app.js', format: 'es' },
    },
  },
});
