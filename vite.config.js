import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Two ways to develop:
//   npm run dev                 the API runs inside the Vite dev server (server/app.js, the laptop copy)
//   CLOUD=1 npx vite            the API is the Cloudflare Worker, run beside it with `wrangler dev` on port 8787
const CLOUD = process.env.CLOUD ? 'http://127.0.0.1:8787' : '';
const toWorker = Object.fromEntries(['/api', '/data', '/clips', '/trivia-img', '/meme-img'].map((p) => [p, { target: CLOUD, changeOrigin: true }]));

export default defineConfig({
  plugins: CLOUD ? [] : [{
    name: 'animahou-api',
    async configureServer(server) {
      const { app } = await import('./server/app.js');
      server.middlewares.use((req, res, next) => (req.url.startsWith('/api') || req.url.startsWith('/uploads') || req.url.startsWith('/trivia-img') || req.url.startsWith('/data/') ? app(req, res, next) : next()));
    },
  }],
  server: {
    proxy: CLOUD ? toWorker : undefined,
    watch: { ignored: ['**/server/animahou.db*', '**/server/uploads/**', '**/server/amq/data/**', '**/server/trivia/data/**', '**/cloud/**', '**/.wrangler/**'] },
  },
  build: { rollupOptions: { input: { main: resolve('index.html'), admin: resolve('admin.html'), staff: resolve('staff.html') } } },
});
