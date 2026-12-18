import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  apiFetch,
  clearAuthSession,
  getAuthToken,
  getStoredUser,
  setAuthSession,
} from '../lib/api';
import { getOfflineCache, setOfflineCache } from '../lib/offlineDb';
import { syncEngine, type SyncState } from '../lib/syncEngine';
import { currentYearMonth } from '../lib/format';
import type {
  Account,
  Category,
  UserProfile,
  Workspace,
  WorkspaceMember,
} from '../lib/types';

interface AppContextValue {
  user: UserProfile | null;
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  setActiveWorkspaceId: (id: string) => void;
  members: WorkspaceMember[];
  accounts: Account[];
  categories: Category[];
  selectedMonth: string;
  setSelectedMonth: (ym: string) => void;
  selectedMemberId: string;
  setSelectedMemberId: (id: string) => void;
  syncStatus: { state: SyncState; pendingCount: number; serverOnline: boolean };
  loginWithSession: (token: string, user: UserProfile) => Promise<void>;
  logout: () => void;
  refreshWorkspaceData: () => Promise<void>;
  deferredInstallPrompt: any;
  triggerPwaInstall: () => Promise<void>;
  toast: string | null;
  showToast: (msg: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserProfile | null>(() => getStoredUser());
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string>(
    () => localStorage.getItem('fidesp_active_ws') || ''
  );
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentYearMonth());
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [syncStatus, setSyncStatus] = useState(() => syncEngine.getSnapshot());
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4000);
  }, []);

  const setActiveWorkspaceId = useCallback((id: string) => {
    setActiveWorkspaceIdState(id);
    localStorage.setItem('fidesp_active_ws', id);
    setSelectedMemberId('');
  }, []);

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0] || null;

  const loadWorkspaces = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const data = await apiFetch<{ workspaces: Workspace[] }>('/api/workspaces');
      setWorkspaces(data.workspaces);
      await setOfflineCache('workspaces', data.workspaces);
      if (data.workspaces.length > 0) {
        const exists = data.workspaces.some((w) => w.id === activeWorkspaceId);
        if (!exists) {
          setActiveWorkspaceId(data.workspaces[0].id);
        }
      }
    } catch {
      const cached = await getOfflineCache<Workspace[]>('workspaces');
      if (cached) setWorkspaces(cached);
    }
  }, [activeWorkspaceId, setActiveWorkspaceId]);

  const loadBootstrap = useCallback(async (wsId: string) => {
    if (!wsId || !getAuthToken()) return;
    try {
      const data = await apiFetch<{
        workspace: Workspace;
        members: WorkspaceMember[];
        accounts: Account[];
        categories: Category[];
      }>(`/api/workspaces/${wsId}/bootstrap`);
      setMembers(data.members);
      setAccounts(data.accounts);
      setCategories(data.categories);
      await setOfflineCache(`bootstrap_${wsId}`, data);
    } catch {
      const cached = await getOfflineCache<any>(`bootstrap_${wsId}`);
      if (cached) {
        setMembers(cached.members || []);
        setAccounts(cached.accounts || []);
        setCategories(cached.categories || []);
      }
    }
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    await loadWorkspaces();
    if (activeWorkspace?.id) {
      await loadBootstrap(activeWorkspace.id);
    }
    await queryClient.invalidateQueries();
  }, [activeWorkspace?.id, loadBootstrap, loadWorkspaces, queryClient]);

  // Monitor PWA beforeinstallprompt
  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const triggerPwaInstall = useCallback(async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    setDeferredInstallPrompt(null);
  }, [deferredInstallPrompt]);

  // Inicia Sync Engine (detector de servidor online + drenagem automática do IndexedDB)
  useEffect(() => {
    const unsub = syncEngine.subscribe(setSyncStatus);
    syncEngine.setOnSyncedCallback(() => {
      showToast('Servidor detectado! Dados pendentes salvos no PostgreSQL.');
      void refreshWorkspaceData();
    });
    void syncEngine.start();
    return unsub;
  }, [refreshWorkspaceData, showToast]);

  // Carrega workspaces quando autenticado
  useEffect(() => {
    if (user && getAuthToken()) {
      void loadWorkspaces();
    }
  }, [user, loadWorkspaces]);

  // Carrega bootstrap quando muda o workspace ativo
  useEffect(() => {
    if (activeWorkspace?.id) {
      void loadBootstrap(activeWorkspace.id);
    }
  }, [activeWorkspace?.id, loadBootstrap]);

  // WebSocket Realtime (sincronização instantânea entre dispositivos)
  useEffect(() => {
    const token = getAuthToken();
    if (!user || !token) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let closed = false;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
      ws = new WebSocket(url);

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === 'realtime_event') {
            void queryClient.invalidateQueries();
            if (activeWorkspace?.id && data.workspace_id === activeWorkspace.id) {
              void loadBootstrap(activeWorkspace.id);
            }
          }
        } catch {
          // ignora
        }
      };

      ws.onopen = () => {
        // Servidor voltou via WS -> garante flush imediato de pendências offline!
        void syncEngine.probeAndFlush();
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 4000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [user, activeWorkspace?.id, loadBootstrap, queryClient]);

  const loginWithSession = useCallback(
    async (token: string, loggedUser: UserProfile) => {
      setAuthSession(token, loggedUser);
      setUser(loggedUser);
      await loadWorkspaces();
      void syncEngine.probeAndFlush();
    },
    [loadWorkspaces]
  );

  const logout = useCallback(() => {
    clearAuthSession();
    setUser(null);
    setWorkspaces([]);
    setMembers([]);
    setAccounts([]);
    setCategories([]);
    queryClient.clear();
  }, [queryClient]);

  return (
    <AppContext.Provider
      value={{
        user,
        workspaces,
        activeWorkspace,
        setActiveWorkspaceId,
        members,
        accounts,
        categories,
        selectedMonth,
        setSelectedMonth,
        selectedMemberId,
        setSelectedMemberId,
        syncStatus,
        loginWithSession,
        logout,
        refreshWorkspaceData,
        deferredInstallPrompt,
        triggerPwaInstall,
        toast,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 bg-slate-900 text-white text-sm px-4 py-3 rounded-xl shadow-xl border border-emerald-500/40 flex items-center gap-2 max-w-sm">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp deve ser usado dentro de AppProvider');
  return ctx;
}
