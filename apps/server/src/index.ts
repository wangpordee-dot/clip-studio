import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { config, projectsDir } from './config.ts';
import { recoverInterruptedJobs } from './db.ts';
import { registerRoutes } from './routes.ts';

mkdirSync(projectsDir, { recursive: true });
recoverInterruptedJobs();

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'warn' },
  disableRequestLogging: true,
  bodyLimit: 2 * 1024 * 1024,
});

await app.register(multipart, {
  limits: { fileSize: 50 * 1024 ** 3, files: 50 },
});
// ใช้ reply.sendFile สำหรับไฟล์สื่อ (รองรับ Range) — ไม่เปิดเสิร์ฟโฟลเดอร์ data ตรง ๆ
await app.register(fastifyStatic, { root: projectsDir, serve: false });

await registerRoutes(app);

if (config.isProd) {
  const dist = path.join(config.webDir, 'dist');
  if (!existsSync(dist)) {
    console.error('ยังไม่ได้ build หน้าเว็บ — รัน npm run build ก่อน npm start');
    process.exit(1);
  }
  await app.register(fastifyStatic, { root: dist, decorateReply: false, wildcard: false });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'ไม่พบ API นี้' } });
    return reply.type('text/html').sendFile('index.html', dist);
  });
} else {
  // dev: ใช้ Vite เป็น middleware บนพอร์ตเดียวกัน (HMR ทำงาน)
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: config.webDir,
    configFile: path.join(config.webDir, 'vite.config.ts'),
    // โหลด config ผ่าน module runner (ไม่เขียนไฟล์ชั่วคราว → tsx watch ไม่รีสตาร์ทวนไม่จบ)
    configLoader: 'runner',
    server: { middlewareMode: true, hmr: { port: config.port + 1 } },
    appType: 'spa',
  });
  await app.register(import('@fastify/middie'));
  app.use((req, res, next) => {
    if (req.url?.startsWith('/api/')) return next();
    vite.middlewares(req, res, next);
  });
}

try {
  await app.listen({ port: config.port, host: '127.0.0.1' });
  console.log(`\n  Clip Studio พร้อมใช้งาน → http://localhost:${config.port}\n`);
} catch (err) {
  const e = err as NodeJS.ErrnoException;
  if (e.code === 'EADDRINUSE') console.error(`พอร์ต ${config.port} ถูกใช้อยู่ — ปิดโปรแกรมที่ใช้พอร์ตนี้ หรือเปลี่ยน PORT ใน .env`);
  else console.error(err);
  process.exit(1);
}
