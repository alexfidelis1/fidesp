import { Client } from 'pg';
import type { WebSocket } from 'ws';

interface ClientEntry {
  socket: WebSocket;
  userId: string;
  workspaceIds: Set<string>;
}

const clients = new Set<ClientEntry>();
let listenerClient: Client | null = null;

export function registerWsClient(socket: WebSocket, userId: string, workspaceIds: string[]) {
  const entry: ClientEntry = {
    socket,
    userId,
    workspaceIds: new Set(workspaceIds),
  };
  clients.add(entry);

  socket.on('message', (raw: Buffer) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'subscribe' && Array.isArray(msg.workspaceIds)) {
        entry.workspaceIds = new Set(msg.workspaceIds.map(String));
      } else if (msg.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong', ts: new Date().toISOString() }));
      }
    } catch {
      // ignora payload inválido
    }
  });

  socket.on('close', () => {
    clients.delete(entry);
  });
}

export function broadcastWorkspaceEvent(workspaceId: string | null, payload: Record<string, unknown>) {
  const serialized = JSON.stringify({ type: 'realtime_event', ...payload });
  for (const entry of clients) {
    if (entry.socket.readyState !== 1) continue;
    if (!workspaceId || entry.workspaceIds.has(workspaceId)) {
      entry.socket.send(serialized);
    }
  }
}

export async function startPostgresRealtimeListener() {
  const connect = async () => {
    try {
      listenerClient = new Client({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 5432),
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'pagamentos',
      });

      listenerClient.on('error', (err) => {
        console.error('[Realtime] Erro na conexão LISTEN:', err.message);
        setTimeout(connect, 3000);
      });

      listenerClient.on('notification', (msg) => {
        if (msg.channel === 'fidesp_events' && msg.payload) {
          try {
            const data = JSON.parse(msg.payload);
            broadcastWorkspaceEvent(data.workspace_id || null, data);
          } catch {
            // ignora erro de parse
          }
        }
      });

      await listenerClient.connect();
      await listenerClient.query('LISTEN fidesp_events');
      console.log('[Realtime] PostgreSQL LISTEN fidesp_events ativo.');
    } catch (err) {
      console.error('[Realtime] Falha ao iniciar LISTEN, tentando novamente em 3s...', err);
      setTimeout(connect, 3000);
    }
  };

  await connect();
}
