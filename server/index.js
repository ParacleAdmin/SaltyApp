import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { ROOT, UPLOAD_DIR } from './db.js';
import { createApi } from './api.js';

const PROD = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 5173;

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));
app.use('/api', createApi());
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));

const server = http.createServer(app);

if (PROD) {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: ROOT,
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  });
  app.use(vite.middlewares);
}

server.listen(PORT, () => {
  console.log(`SaltyApp ${PROD ? 'production' : 'dev'} server → http://localhost:${PORT}`);
});
