import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import dotenv from 'dotenv';
import os from 'os';
import path from 'path';
import fs from 'fs';
import QRCode from 'qrcode';

import { checkDbHealth, withUserRls } from './db.js';
import { verifyToken } from './auth.js';
import { registerWsClient, startPostgresRealtimeListener } from './realtime.js';
import { authRoutes } from './routes/auth.js';
import { workspaceRoutes } from './routes/workspaces.js';
import { transactionRoutes } from './routes/transactions.js';
import { splitRoutes } from './routes/splits.js';
import { budgetRoutes } from './routes/budgets.js';
import { syncRoutes } from './routes/sync.js';
import { adminUserRoutes } from './routes/adminUsers.js';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

function getLanIp(): string {
  const ifaces = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        candidates.push(iface.address);
      }
    }
  }
  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ||
    candidates.find((ip) => ip.startsWith('10.')) ||
    candidates[0] ||
    '127.0.0.1'
  );
}

const app = Fastify({ logger: { level: 'info' } });

await app.register(cors, {
  origin: true,
  credentials: true,
});

await app.register(multipart, {
  limits: { fileSize: 5 * 1024 * 1024 },
});

await app.register(websocket);

// Servir uploads de comprovantes
const uploadsDir = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
await app.register(fastifyStatic, {
  root: uploadsDir,
  prefix: '/uploads/',
  decorateReply: false,
});

// Servir frontend PWA compilado (web/dist) na mesma porta 3000
const webDistDir = path.resolve(process.cwd(), '../web/dist');
if (fs.existsSync(webDistDir)) {
  await app.register(fastifyStatic, {
    root: webDistDir,
    prefix: '/',
  });
}

// Healthcheck usado pelo detector de servidor (Web IndexedDB + Android WorkManager)
app.get('/api/health', async (_request, reply) => {
  const dbOk = await checkDbHealth();
  const lanIp = getLanIp();
  if (!dbOk) {
    return reply.code(503).send({ status: 'degraded', app: 'Fidesp', db: 'disconnected' });
  }
  return {
    status: 'ok',
    app: 'Fidesp',
    db: 'connected',
    serverTime: new Date().toISOString(),
    lanUrl: `http://${lanIp}:${PORT}`,
  };
});

// Informações e QR Code dinâmico para instalar o Fidesp no celular (PWA / Android)
app.get('/api/install-info', async () => {
  const lanIp = getLanIp();
  const lanUrl = `http://${lanIp}:${PORT}`;
  const qrDataUrl = await QRCode.toDataURL(lanUrl, {
    width: 320,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
  return {
    appName: 'Fidesp',
    lanIp,
    port: PORT,
    lanUrl,
    localUrl: `http://localhost:${PORT}`,
    qrDataUrl,
  };
});

app.get('/api/qrcode.png', async (_request, reply) => {
  const lanIp = getLanIp();
  const lanUrl = `http://${lanIp}:${PORT}`;
  const buffer = await QRCode.toBuffer(lanUrl, {
    width: 360,
    margin: 2,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
  return reply.type('image/png').send(buffer);
});

// WebSocket Realtime (autenticado via query ?token=...)
app.get('/ws', { websocket: true }, async (socket, request) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  const token = url.searchParams.get('token');
  const payload = token ? verifyToken(token) : null;

  if (!payload) {
    socket.close(4001, 'Não autenticado');
    return;
  }

  let workspaceIds: string[] = [];
  try {
    workspaceIds = await withUserRls(payload.userId, async (client) => {
      const res = await client.query(
        'SELECT workspace_id FROM public.espaco_membros WHERE user_id = $1 AND deleted_at IS NULL',
        [payload.userId]
      );
      return res.rows.map((r) => r.workspace_id as string);
    });
  } catch {
    workspaceIds = [];
  }

  registerWsClient(socket, payload.userId, workspaceIds);
  socket.send(JSON.stringify({ type: 'connected', app: 'Fidesp', workspaces: workspaceIds }));
});

// Rotas da API
await app.register(authRoutes);
await app.register(workspaceRoutes);
await app.register(transactionRoutes);
await app.register(splitRoutes);
await app.register(budgetRoutes);
await app.register(syncRoutes);
await app.register(adminUserRoutes);

// Fallback SPA para rotas do React Router quando web/dist estiver disponível
app.setNotFoundHandler((request, reply) => {
  if (request.url.startsWith('/api/') || request.url.startsWith('/uploads/')) {
    return reply.code(404).send({ error: 'Rota não encontrada.' });
  }
  const indexHtml = path.join(webDistDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    return reply.type('text/html').send(fs.readFileSync(indexHtml));
  }
  return reply.code(404).send({ error: 'Frontend ainda não compilado.' });
});

// Inicia listener Realtime do PostgreSQL e gera QR Code PNG na raiz do projeto
await startPostgresRealtimeListener();

const lanIp = getLanIp();
const lanUrl = `http://${lanIp}:${PORT}`;
const qrPath = path.resolve(process.cwd(), '../qrcode-fidesp.png');
await QRCode.toFile(qrPath, lanUrl, {
  width: 360,
  margin: 2,
  color: { dark: '#0F172A', light: '#FFFFFF' },
});

await app.listen({ port: PORT, host: HOST });
console.log(`\n=============================================================`);
console.log(`  FIDESP — Sistema de Controle Financeiro Online!`);
console.log(`  PC (Local):      http://localhost:${PORT}`);
console.log(`  Celular (Wi-Fi): ${lanUrl}`);
console.log(`  QR Code salvo:   ${qrPath}`);
console.log(`=============================================================\n`);
