import React, { useEffect, useState } from 'react';
import {
  Users,
  Plus,
  Copy,
  Check,
  Wallet,
  Tag,
  CloudOff,
  RefreshCw,
  UserPlus,
  ShieldCheck,
  Pencil,
  Trash2,
  Mail,
  MessageCircle,
  Smartphone,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';
import { getPendingMutations } from '../lib/offlineDb';
import { syncEngine } from '../lib/syncEngine';
import { formatBRL } from '../lib/format';
import type { OfflineMutation } from '../lib/types';

interface ManagedUser {
  id: string;
  nome: string;
  username: string;
  email: string;
  telefone?: string | null;
  is_master_admin: boolean;
  is_active: boolean;
}

interface NotificationDispatch {
  action: 'CRIADO' | 'EDITADO' | 'REMOVIDO';
  message: string;
  whatsappUrl: string | null;
  smsUrl: string | null;
  mailtoUrl: string | null;
}

export const SettingsPage: React.FC = () => {
  const { user, activeWorkspace, members, accounts, categories, refreshWorkspaceData, showToast } = useApp();

  // Admin Master (afsantos) — Gerenciamento de Acessos
  const [systemUsers, setSystemUsers] = useState<ManagedUser[]>([]);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [uNome, setUNome] = useState('');
  const [uUsername, setUUsername] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uTelefone, setUTelefone] = useState('');
  const [uSenha, setUSenha] = useState('');
  const [uActive, setUActive] = useState(true);
  const [lastNotification, setLastNotification] = useState<NotificationDispatch | null>(null);

  const [wsName, setWsName] = useState('');
  const [wsType, setWsType] = useState<'COMPARTILHADO' | 'PESSOAL'>('COMPARTILHADO');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [assistMemberName, setAssistMemberName] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [newAccBalance, setNewAccBalance] = useState('0');
  const [newCatName, setNewCatName] = useState('');
  const [newCatType, setNewCatType] = useState<'DESPESA' | 'RECEITA'>('DESPESA');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [pendingQueue, setPendingQueue] = useState<OfflineMutation[]>([]);

  const loadQueue = async () => {
    setPendingQueue(await getPendingMutations());
  };

  const loadSystemUsers = async () => {
    if (!user?.is_master_admin) return;
    try {
      const res = await apiFetch<{ users: ManagedUser[] }>('/api/admin/users');
      setSystemUsers(res.users);
    } catch {
      // ignora se offline
    }
  };

  useEffect(() => {
    void loadQueue();
    void loadSystemUsers();
  }, [user?.is_master_admin]);

  const resetUserForm = () => {
    setEditingUserId(null);
    setUNome('');
    setUUsername('');
    setUEmail('');
    setUTelefone('');
    setUSenha('');
    setUActive(true);
  };

  const handleSaveSystemUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUserId) {
        const res = await apiFetch(`/api/admin/users/${editingUserId}`, {
          method: 'PUT',
          body: JSON.stringify({
            nome: uNome,
            username: uUsername,
            email: uEmail,
            telefone: uTelefone,
            senha: uSenha,
            is_active: uActive,
          }),
        });
        setLastNotification(res.notification);
        showToast('Acesso atualizado! Aviso pronto para envio.');
      } else {
        const res = await apiFetch('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            nome: uNome,
            username: uUsername,
            email: uEmail,
            telefone: uTelefone,
            senha: uSenha,
          }),
        });
        setLastNotification(res.notification);
        showToast('Novo acesso criado! Aviso pronto para envio.');
      }
      resetUserForm();
      await loadSystemUsers();
      await refreshWorkspaceData();
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar acesso.');
    }
  };

  const startEditUser = (u: ManagedUser) => {
    setEditingUserId(u.id);
    setUNome(u.nome);
    setUUsername(u.username || '');
    setUEmail(u.email);
    setUTelefone(u.telefone || '');
    setUSenha('');
    setUActive(u.is_active);
  };

  const handleDeleteSystemUser = async (u: ManagedUser) => {
    if (!confirm(`Remover o acesso de "${u.nome}" (${u.username})?`)) return;
    try {
      const res = await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      setLastNotification(res.notification);
      showToast('Acesso removido! Aviso pronto para envio.');
      await loadSystemUsers();
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover acesso.');
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    await apiFetch('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ nome: wsName.trim(), tipo: wsType }),
    });
    setWsName('');
    showToast('Espaço criado com categorias iniciais pt-BR!');
    await refreshWorkspaceData();
  };

  const handleJoinWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    try {
      await apiFetch('/api/workspaces/join', {
        method: 'POST',
        body: JSON.stringify({ invite_code: inviteCodeInput.trim() }),
      });
      setInviteCodeInput('');
      showToast('Você entrou no grupo compartilhado!');
      await refreshWorkspaceData();
    } catch (err: any) {
      showToast(err.message || 'Código inválido.');
    }
  };

  const handleAddAssistedMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !assistMemberName.trim()) return;
    await apiFetch(`/api/workspaces/${activeWorkspace.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ display_name: assistMemberName.trim(), role: 'MEMBRO' }),
    });
    setAssistMemberName('');
    showToast('Participante sem conta adicionado!');
    await refreshWorkspaceData();
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !newAccName.trim()) return;
    await apiFetch(`/api/workspaces/${activeWorkspace.id}/accounts`, {
      method: 'POST',
      body: JSON.stringify({
        nome: newAccName.trim(),
        saldo_inicial: Number(newAccBalance.replace(',', '.')) || 0,
      }),
    });
    setNewAccName('');
    setNewAccBalance('0');
    showToast('Conta criada!');
    await refreshWorkspaceData();
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !newCatName.trim()) return;
    await apiFetch(`/api/workspaces/${activeWorkspace.id}/categories`, {
      method: 'POST',
      body: JSON.stringify({ nome: newCatName.trim(), tipo: newCatType }),
    });
    setNewCatName('');
    showToast('Categoria criada!');
    await refreshWorkspaceData();
  };

  const copyInvite = async () => {
    if (!activeWorkspace?.invite_code) return;
    await navigator.clipboard.writeText(activeWorkspace.invite_code).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* PAINEL EXCLUSIVO DO ADMINISTRADOR MASTER (afsantos) */}
      {user?.is_master_admin && (
        <div className="bg-white p-5 rounded-3xl border-2 border-emerald-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  Gerenciar Acessos ao Sistema (Admin Master)
                </h3>
                <p className="text-xs text-slate-500">
                  Inclua, edite ou remova usuários e envie o aviso direto por E-mail ou WhatsApp/Celular.
                </p>
              </div>
            </div>
          </div>

          {/* Cartão de Aviso Pronto (E-mail / WhatsApp / SMS) */}
          {lastNotification && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-emerald-900">
                  Aviso de Acesso ({lastNotification.action}) — Pronto para enviar:
                </span>
                <button
                  onClick={() => setLastNotification(null)}
                  className="text-xs text-emerald-700 font-bold hover:underline"
                >
                  Fechar
                </button>
              </div>
              <pre className="text-xs bg-white border border-emerald-100 rounded-xl p-3 whitespace-pre-wrap text-slate-700 font-sans">
                {lastNotification.message}
              </pre>
              <div className="flex flex-wrap gap-2">
                {lastNotification.whatsappUrl && (
                  <a
                    href={lastNotification.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" /> Enviar no WhatsApp
                  </a>
                )}
                {lastNotification.smsUrl && (
                  <a
                    href={lastNotification.smsUrl}
                    className="px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <Smartphone className="w-4 h-4" /> Enviar SMS
                  </a>
                )}
                {lastNotification.mailtoUrl && (
                  <a
                    href={lastNotification.mailtoUrl}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <Mail className="w-4 h-4" /> Enviar por E-mail
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Formulário Criar / Editar Acesso */}
          <form onSubmit={handleSaveSystemUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              placeholder="Nome completo"
              value={uNome}
              onChange={(e) => setUNome(e.target.value)}
              className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl"
            />
            <input
              type="text"
              required
              placeholder="Usuário de login (ex.: maria)"
              value={uUsername}
              onChange={(e) => setUUsername(e.target.value)}
              className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl"
            />
            <input
              type="email"
              required
              placeholder="E-mail da pessoa"
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl"
            />
            <input
              type="tel"
              placeholder="Celular / WhatsApp (ex.: 11999998888)"
              value={uTelefone}
              onChange={(e) => setUTelefone(e.target.value)}
              className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl"
            />
            <input
              type="password"
              required={!editingUserId}
              minLength={6}
              placeholder={editingUserId ? 'Nova senha (deixe vazio p/ manter)' : 'Senha inicial (mín. 6)'}
              value={uSenha}
              onChange={(e) => setUSenha(e.target.value)}
              className="px-3 py-2.5 text-xs border border-slate-300 rounded-xl"
            />
            <div className="flex items-center gap-2">
              {editingUserId && (
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={uActive}
                    onChange={(e) => setUActive(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  Ativo
                </label>
              )}
              <button
                type="submit"
                className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl"
              >
                {editingUserId ? 'Salvar Alteração' : '+ Criar Acesso'}
              </button>
              {editingUserId && (
                <button
                  type="button"
                  onClick={resetUserForm}
                  className="py-2.5 px-3 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl"
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>

          {/* Lista de Usuários do Sistema */}
          <div className="space-y-2">
            {systemUsers.map((u) => (
              <div
                key={u.id}
                className="p-3 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">{u.nome}</span>
                    <span className="text-xs font-mono text-slate-500">@{u.username}</span>
                    {u.is_master_admin && (
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800">
                        MASTER
                      </span>
                    )}
                    {!u.is_active && (
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-rose-100 text-rose-700">
                        BLOQUEADO
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    {u.email} {u.telefone ? `• Cel: ${u.telefone}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => startEditUser(u)}
                    className="p-2 bg-white border border-slate-200 text-slate-600 hover:text-indigo-600 rounded-xl"
                    title="Editar acesso"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  {!u.is_master_admin && (
                    <button
                      onClick={() => handleDeleteSystemUser(u)}
                      className="p-2 bg-white border border-slate-200 text-rose-500 hover:bg-rose-50 rounded-xl"
                      title="Remover acesso"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fila Offline Local (Servidor Desligado) */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <CloudOff className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Fila de Gravação Offline</h3>
              <p className="text-xs text-slate-500">
                Salva no aparelho se o servidor desligar e envia automaticamente ao religar.
              </p>
            </div>
          </div>
          <button
            onClick={async () => {
              await syncEngine.probeAndFlush();
              await loadQueue();
            }}
            className="px-3 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sincronizar
          </button>
        </div>

        {pendingQueue.length === 0 ? (
          <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl px-3.5 py-2.5 font-medium">
            Tudo sincronizado com o PostgreSQL local (`pagamentos`).
          </p>
        ) : (
          <ul className="space-y-2">
            {pendingQueue.map((item) => (
              <li
                key={item.mutation_id}
                className="flex items-center justify-between text-xs bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5"
              >
                <span className="font-semibold text-amber-900">{item.description_preview}</span>
                <span className="text-amber-700">Tentativas: {item.attempts}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Criar ou Entrar em Espaços Compartilhados */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateWorkspace} className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-600" />
            Criar Novo Espaço (Família, Casal, Sócios)
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Ex.: Casa & Família"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl"
            />
            <select
              value={wsType}
              onChange={(e) => setWsType(e.target.value as any)}
              className="px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
            >
              <option value="COMPARTILHADO">Compartilhado</option>
              <option value="PESSOAL">Pessoal</option>
            </select>
            <button type="submit" className="px-4 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl">
              Criar
            </button>
          </div>
        </form>

        <form onSubmit={handleJoinWorkspace} className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">Entrar em Grupo por Código</h3>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Ex.: A1B2C3D4"
              value={inviteCodeInput}
              onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
              className="flex-1 px-3 py-2 text-xs font-mono border border-slate-300 rounded-xl uppercase"
            />
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl">
              Entrar
            </button>
          </div>
        </form>
      </div>

      {/* Membros e Convite do Workspace Atual */}
      {activeWorkspace && (
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                Participantes de "{activeWorkspace.nome}"
              </h3>
              <p className="text-xs text-slate-500">
                Inclua pessoas mesmo sem app instalado para rateio de despesas.
              </p>
            </div>
            {activeWorkspace.tipo === 'COMPARTILHADO' && (
              <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                <span className="text-xs text-emerald-900">Código:</span>
                <code className="font-mono font-extrabold text-emerald-700">{activeWorkspace.invite_code}</code>
                <button onClick={copyInvite} className="text-emerald-700">
                  {copiedInvite ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            )}
          </div>

          {activeWorkspace.my_role === 'ADMIN' && (
            <form onSubmit={handleAddAssistedMember} className="flex gap-2">
              <input
                type="text"
                placeholder="Nome de participante sem conta..."
                value={assistMemberName}
                onChange={(e) => setAssistMemberName(e.target.value)}
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" /> Adicionar
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {members.map((m) => (
              <div key={m.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900">{m.display_name}</p>
                  <p className="text-[11px] text-slate-500">
                    {m.user_id ? 'Conta vinculada' : 'Sem conta'}
                  </p>
                </div>
                <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-slate-100 text-slate-700">
                  {m.role}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Contas e Categorias */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-600" /> Contas / Carteiras
          </h3>
          {activeWorkspace?.my_role === 'ADMIN' && (
            <form onSubmit={handleAddAccount} className="flex gap-2">
              <input
                type="text"
                placeholder="Ex.: Nubank, Itaú..."
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                placeholder="Saldo"
                value={newAccBalance}
                onChange={(e) => setNewAccBalance(e.target.value)}
                className="w-20 px-2.5 py-2 text-xs border border-slate-300 rounded-xl"
              />
              <button type="submit" className="px-3 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl">
                <Plus className="w-4 h-4" />
              </button>
            </form>
          )}
          <div className="space-y-1.5">
            {accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50">
                <span className="font-semibold text-slate-800">{a.nome}</span>
                <span className="font-bold text-slate-900">{formatBRL(a.saldo_atual ?? a.saldo_inicial)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Tag className="w-4 h-4 text-emerald-600" /> Categorias ({categories.length})
          </h3>
          {activeWorkspace?.my_role === 'ADMIN' && (
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                type="text"
                placeholder="Nova categoria..."
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl"
              />
              <select
                value={newCatType}
                onChange={(e) => setNewCatType(e.target.value as any)}
                className="px-2.5 py-2 text-xs border border-slate-300 rounded-xl bg-white"
              >
                <option value="DESPESA">Despesa</option>
                <option value="RECEITA">Receita</option>
              </select>
              <button type="submit" className="px-3 py-2 bg-slate-900 text-white text-xs font-bold rounded-xl">
                <Plus className="w-4 h-4" />
              </button>
            </form>
          )}
          <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
            {categories.map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700"
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: c.cor }} />
                {c.nome}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
