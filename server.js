import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyMultipart from '@fastify/multipart';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import notebookRoutes from './src/routes/notebooks.js';
import pageRoutes from './src/routes/pages.js';
import videoRoutes from './src/routes/video.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

const app = Fastify({ logger: true, bodyLimit: 500 * 1024 * 1024 });

await app.register(fastifyMultipart, {
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB per file
    files: 100,
  },
});

await app.register(fastifyStatic, {
  root: join(__dirname, 'public'),
  prefix: '/',
  // Dev-friendly: tell browsers to always revalidate JS/CSS source files so
  // module-import graphs pick up changes without manual cache-bust version
  // strings. Data endpoints (images, videos) set their own Cache-Control.
  setHeaders: (res, path) => {
    if (path.endsWith('.js') || path.endsWith('.css') || path.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
});

await app.register(notebookRoutes);
await app.register(pageRoutes);
await app.register(videoRoutes);

// SPA fallback — serve index.html for non-API, non-static routes
app.setNotFoundHandler((request, reply) => {
  if (request.url.startsWith('/api/')) {
    reply.code(404).send({ error: 'Not found' });
  } else {
    reply.sendFile('index.html');
  }
});

const port = parseInt(process.env.PORT || '3456', 10);
await app.listen({ port, host: '0.0.0.0' });
