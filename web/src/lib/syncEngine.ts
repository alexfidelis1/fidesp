import { apiFetch, checkServerAlive, getAuthToken, ServerOfflineError } from './api';
import {
  enqueueOfflineMutation,
  getPendingMutations,
  removeOfflineMutation,
  updateOfflineMutationError,
} from './offlineDb';
import { generateUuid } from './format';
import type { OfflineMutation } from './types';

export type SyncState = 'synced' | 'syncing' | 'offline';

type Listener = (status: { state: SyncState; pendingCount: number; serverOnline: boolean }) => void;

/**
 * Motor Offline-First do Fidesp:
 * 1. Se o servidor cair ou estiver desligado, grava os dados no IndexedDB.
 * 2. Monitora continuamente GET /api/health (a cada 5s) + evento window.online + visibilidade da aba.
 * 3. Assim que o servidor volta a ficar de pé, drena automaticamente toda a fila pendente
 *    para POST /api/sync/batch com idempotência e Last-Write-Wins!
 */
class FidespSyncEngine {
  private listeners = new Set<Listener>();
  private serverOnline = true;
  private syncing = false;
  private pendingCount = 0;
  private intervalId: number | null = null;
  private onSyncedCallback: (() => void) | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  setOnSyncedCallback(cb: () => void) {
    this.onSyncedCallback = cb;
  }

  getSnapshot() {
    const state: SyncState = this.syncing
      ? 'syncing'
      : !this.serverOnline || this.pendingCount > 0
      ? 'offline'
      : 'synced';
    return { state, pendingCount: this.pendingCount, serverOnline: this.serverOnline };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((l) => l(snap));
  }

  async start() {
    await this.refreshPendingCount();

    window.addEventListener('online', () => {
      void this.probeAndFlush();
    });
    window.addEventListener('offline', () => {
      this.serverOnline = false;
      this.emit();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.probeAndFlush();
      }
    });

    if (this.intervalId) clearInterval(this.intervalId);
    // Verifica saúde do servidor a cada 5 segundos para detectar religamento automático
    this.intervalId = window.setInterval(() => {
      void this.probeAndFlush();
    }, 5000);

    await this.probeAndFlush();
  }

  async refreshPendingCount() {
    const items = await getPendingMutations();
    this.pendingCount = items.length;
    this.emit();
  }

  async queueOfflineAction(
    entityType: OfflineMutation['entity_type'],
    workspaceId: string,
    payload: Record<string, any>,
    descriptionPreview: string
  ): Promise<OfflineMutation> {
    const mutation: OfflineMutation = {
      mutation_id: generateUuid(),
      entity_type: entityType,
      workspace_id: workspaceId,
      client_updated_at: new Date().toISOString(),
      payload,
      description_preview: descriptionPreview,
      created_at: new Date().toISOString(),
      attempts: 0,
    };
    await enqueueOfflineMutation(mutation);
    this.serverOnline = false;
    await this.refreshPendingCount();
    return mutation;
  }

  async probeAndFlush(): Promise<boolean> {
    const alive = await checkServerAlive();
    const wasOffline = !this.serverOnline;
    this.serverOnline = alive;

    if (!alive) {
      this.emit();
      return false;
    }

    if (wasOffline) {
      // Servidor acabou de voltar!
      this.emit();
    }

    const token = getAuthToken();
    if (!token) {
      this.emit();
      return true;
    }

    const pending = await getPendingMutations();
    this.pendingCount = pending.length;
    if (pending.length === 0) {
      if (wasOffline) this.onSyncedCallback?.();
      this.emit();
      return true;
    }

    if (this.syncing) return true;
    this.syncing = true;
    this.emit();

    try {
      const response = await apiFetch<{
        results: Array<{ mutation_id: string; status: 'applied' | 'duplicate' | 'error'; error?: string }>;
      }>('/api/sync/batch', {
        method: 'POST',
        body: JSON.stringify({
          mutations: pending.map((m) => ({
            mutation_id: m.mutation_id,
            entity_type: m.entity_type,
            workspace_id: m.workspace_id,
            client_updated_at: m.client_updated_at,
            payload: m.payload,
          })),
        }),
      });

      let anyApplied = false;
      for (const r of response.results) {
        if (r.status === 'applied' || r.status === 'duplicate') {
          await removeOfflineMutation(r.mutation_id);
          anyApplied = true;
        } else if (r.status === 'error') {
          await updateOfflineMutationError(r.mutation_id, r.error || 'Erro ao sincronizar');
        }
      }

      await this.refreshPendingCount();
      if (anyApplied) {
        this.onSyncedCallback?.();
      }
      return true;
    } catch (err) {
      if (err instanceof ServerOfflineError) {
        this.serverOnline = false;
      }
      return false;
    } finally {
      this.syncing = false;
      this.emit();
    }
  }
}

export const syncEngine = new FidespSyncEngine();
