import React, { useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Link2,
  Clock,
  CheckCircle2,
  XCircle,
  Copy,
  Check,
  ShieldCheck,
  Trash2,
  Pencil,
  MessageCircle,
  Mail,
  Smartphone,
  Users,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ManagedUser {
  id: string;
  nome: string;
  username: string;
  email: string;
  telefone?: string | null;
  is_master_admin: boolean;
  is_active: boolean;
  aprovado: boolean;
  papel_espaco?: 'ADMIN' | 'MEMBRO' | null;
  espaco_id?: string | null;
  created_at: string;
}

interface InviteRow {
  id: string;
  token: string;
  observacao?: string | null;
  papel_sugerido: 'ADMIN' | 'MEMBRO';
  usos_maximos: number;
  usos_realizados: number;
  expira_em: string;
  ativo: boolean;
  espaco_nome?: string | null;
  created_at: string;
}

interface NotifyData {
  message: string;
  whatsappUrl: string | null;
  smsUrl: string | null;
  mailtoUrl: string | null;
}

interface AdminUsersPanelProps {
  currentWorkspaceId?: string | null;
}

export const AdminUsersPanel: React.FC<AdminUsersPanelProps> = ({ currentWorkspaceId }) => {
  const [tab, setTab] = useState<'pendentes' | 'manual' | 'link'>('manual');
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notify, setNotify] = useState<NotifyData | null>(null);

  // Formulário manual (criar/editar)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [telefone, setTelefone] = useState('');
  const [senha, setSenha] = useState('');
  const [papelManual, setPapelManual] = useState<'MEMBRO' | 'ADMIN'>('MEMBRO');
  const [saving, setSaving] = useState(false);

  // Gerar link de convite
  const [obsLink, setObsLink] = useState('');
  const [papelLink, setPapelLink] = useState<'MEMBRO' | 'ADMIN'>('MEMBRO');
  const [usosLink, setUsosLink] = useState('1');
  const [diasLink, setDiasLink] = useState('7');
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Seleção de perfil por usuário pendente
  const [pendingRoles, setPendingRoles] = useState<Record<string, 'MEMBRO' | 'ADMIN'>>({});

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [uRes, iRes] = await Promise.all([
        apiFetch<{ users: ManagedUser[] }>('/api/admin/users'),
        apiFetch<{ invites: InviteRow[] }>('/api/admin/invites'),
      ]);
      const list = uRes.users || [];
      setUsers(list);
      setInvites(iRes.invites || []);

      const pend = list.filter((u) => u.aprovado === false);
      if (pend.length > 0) {
        setTab('pendentes');
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao carregar usuários e convites.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const pendingUsers = useMemo(() => users.filter((u) => u.aprovado === false), [users]);
  const approvedUsers = useMemo(() => users.filter((u) => u.aprovado !== false), [users]);

  const buildInviteUrl = (token: string) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?convite=${token}`;
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // fallback
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotify(null);
    try {
      if (editingId) {
        const res = await apiFetch(`/api/admin/users/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            nome,
            username,
            email,
            telefone: telefone || null,
            ...(senha ? { senha } : {}),
          }),
        });
        // Atualiza também o perfil no espaço se necessário
        await apiFetch(`/api/admin/users/${editingId}/approve`, {
          method: 'POST',
          body: JSON.stringify({
            papel: papelManual,
            espaco_id: currentWorkspaceId || null,
          }),
        });
        if (res.notification) setNotify(res.notification);
      } else {
        const res = await apiFetch('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            nome,
            username,
            email,
            telefone: telefone || null,
            senha,
          }),
        });
        // Aplica o perfil escolhido no espaço atual
        if (res.user?.id) {
          await apiFetch(`/api/admin/users/${res.user.id}/approve`, {
            method: 'POST',
            body: JSON.stringify({
              papel: papelManual,
              espaco_id: currentWorkspaceId || null,
            }),
          });
        }
        if (res.notification) setNotify(res.notification);
      }
      setEditingId(null);
      setNome('');
      setUsername('');
      setEmail('');
      setTelefone('');
      setSenha('');
      setPapelManual('MEMBRO');
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Erro ao salvar usuário.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingLink(true);
    setError('');
    try {
      await apiFetch('/api/admin/invites', {
        method: 'POST',
        body: JSON.stringify({
          observacao: obsLink || null,
          papel_sugerido: papelLink,
          usos_maximos: Number(usosLink) || 1,
          dias_validade: Number(diasLink) || 7,
          espaco_id: currentWorkspaceId || null,
        }),
      });
      setObsLink('');
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Erro ao gerar link de cadastro.');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRevokeInvite = async (id: string) => {
    await apiFetch(`/api/admin/invites/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  const handleApproveUser = async (u: ManagedUser) => {
    setError('');
    setNotify(null);
    const chosenRole = pendingRoles[u.id] || u.papel_espaco || 'MEMBRO';
    try {
      const res = await apiFetch(`/api/admin/users/${u.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          papel: chosenRole,
          espaco_id: u.espaco_id || currentWorkspaceId || null,
        }),
      });
      if (res.notification) setNotify(res.notification);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Erro ao liberar acesso.');
    }
  };

  const handleDeleteUser = async (u: ManagedUser) => {
    if (!window.confirm(`Tem certeza que deseja excluir o acesso de ${u.nome} (@${u.username})?`)) return;
    setError('');
    try {
      const res = await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      if (res.notification) setNotify(res.notification);
      await loadAll();
    } catch (err: any) {
      setError(err.message || 'Erro ao excluir usuário.');
    }
  };

  const startEdit = (u: ManagedUser) => {
    setEditingId(u.id);
    setNome(u.nome);
    setUsername(u.username);
    setEmail(u.email);
    setTelefone(u.telefone || '');
    setSenha('');
    setPapelManual(u.papel_espaco === 'ADMIN' ? 'ADMIN' : 'MEMBRO');
    setTab('manual');
  };

  return (
    <div className="card-surface p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-extrabold text-slate-900 text-base">Central de Usuários & Acessos</h2>
            <p className="text-xs text-slate-500">
              Crie usuários manualmente, envie links de auto-cadastro e libere acessos ajustando o perfil.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {/* Abas de navegação */}
      <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-2xl">
        <button
          type="button"
          onClick={() => setTab('pendentes')}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
            tab === 'pendentes' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Clock className="w-4 h-4 text-amber-600" />
          <span>Aguardando</span>
          {pendingUsers.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
              {pendingUsers.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('manual')}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
            tab === 'manual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserPlus className="w-4 h-4 text-emerald-600" />
          <span>Criar Manual</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('link')}
          className={`py-2.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
            tab === 'link' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Link2 className="w-4 h-4 text-indigo-600" />
          <span>Enviar Link</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {error}
        </div>
      )}

      {notify && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2.5">
          <p className="text-xs font-bold text-emerald-900">Aviso pronto para enviar ao usuário:</p>
          <p className="text-xs text-emerald-800 bg-white/80 p-2.5 rounded-xl border border-emerald-100">
            {notify.message}
          </p>
          <div className="flex flex-wrap gap-2">
            {notify.whatsappUrl && (
              <a
                href={notify.whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </a>
            )}
            {notify.smsUrl && (
              <a
                href={notify.smsUrl}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Smartphone className="w-3.5 h-3.5" /> SMS
              </a>
            )}
            {notify.mailtoUrl && (
              <a
                href={notify.mailtoUrl}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" /> E-mail
              </a>
            )}
          </div>
        </div>
      )}

      {/* ABA 1: PENDENTES DE APROVAÇÃO (CADASTRADOS VIA LINK) */}
      {tab === 'pendentes' && (
        <div className="space-y-3">
          {pendingUsers.length === 0 ? (
            <div className="p-6 text-center rounded-2xl bg-slate-50 border border-dashed border-slate-200">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-800">Nenhum cadastro aguardando liberação</p>
              <p className="text-xs text-slate-500 mt-1">
                Quando alguém se cadastrar usando seu link de convite, aparecerá aqui para você ajustar o perfil e liberar o acesso.
              </p>
            </div>
          ) : (
            pendingUsers.map((u) => {
              const role = pendingRoles[u.id] || u.papel_espaco || 'MEMBRO';
              return (
                <div
                  key={u.id}
                  className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 text-[10px] font-black mb-1">
                        <Clock className="w-3 h-3" /> AGUARDANDO LIBERAÇÃO
                      </span>
                      <p className="font-extrabold text-slate-900 text-sm">{u.nome}</p>
                      <p className="text-xs text-slate-600">
                        @{u.username} • {u.email} {u.telefone ? `• ${u.telefone}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      value={role}
                      onChange={(e) =>
                        setPendingRoles((prev) => ({
                          ...prev,
                          [u.id]: e.target.value as 'MEMBRO' | 'ADMIN',
                        }))
                      }
                      className="px-3 py-2 rounded-xl bg-white border border-amber-300 text-xs font-bold text-slate-800 outline-none"
                    >
                      <option value="MEMBRO">Perfil: MEMBRO (só seus próprios lançamentos)</option>
                      <option value="ADMIN">Perfil: ADMIN (vê e gerencia tudo no espaço)</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => handleApproveUser(u)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Ajustar Perfil e Liberar Acesso
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteUser(u)}
                      className="px-3 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1 transition"
                    >
                      <XCircle className="w-4 h-4" /> Recusar
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ABA 2: CRIAR MANUALMENTE USUÁRIO E SENHA */}
      {tab === 'manual' && (
        <form onSubmit={handleSaveManual} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              {editingId ? 'Editar Usuário' : 'Cadastrar Usuário e Senha Manualmente'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setNome('');
                  setUsername('');
                  setEmail('');
                  setTelefone('');
                  setSenha('');
                }}
                className="text-xs font-bold text-slate-500 hover:text-slate-800"
              >
                Cancelar edição
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Nome completo"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              required
              placeholder="Usuário para login (ex: maria)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
            />
            <input
              type="email"
              required
              placeholder="E-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
            />
            <input
              type="tel"
              placeholder="WhatsApp / Celular (com DDD)"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
            />
            <input
              type="password"
              required={!editingId}
              placeholder={editingId ? 'Nova senha (opcional)' : 'Senha inicial (mín. 6 caracteres)'}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              className="px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
            />
            <select
              value={papelManual}
              onChange={(e) => setPapelManual(e.target.value as 'MEMBRO' | 'ADMIN')}
              className="px-3.5 py-2.5 text-sm font-semibold bg-white border border-slate-200 rounded-xl outline-none focus:border-emerald-500"
            >
              <option value="MEMBRO">Perfil: MEMBRO (só vê/lança o que é dele)</option>
              <option value="ADMIN">Perfil: ADMIN (vê e gerencia tudo)</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold rounded-xl shadow-sm transition"
          >
            {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Criar Usuário e Liberar Acesso'}
          </button>
        </form>
      )}

      {/* ABA 3: GERAR E ENVIAR LINK DE AUTO-CADASTRO */}
      {tab === 'link' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateInvite} className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-200 space-y-3">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
                Gerar Link de Auto-Cadastro
              </h3>
              <p className="text-xs text-indigo-700 mt-0.5">
                A pessoa se cadastra pelo link, mas só entra no Fidesp depois que você ajustar o perfil e liberar o acesso na aba <strong>Aguardando</strong>.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Identificação (ex: Convite Maria)"
                value={obsLink}
                onChange={(e) => setObsLink(e.target.value)}
                className="sm:col-span-3 px-3.5 py-2.5 text-sm bg-white border border-indigo-200 rounded-xl outline-none focus:border-indigo-500"
              />
              <select
                value={papelLink}
                onChange={(e) => setPapelLink(e.target.value as 'MEMBRO' | 'ADMIN')}
                className="px-3 py-2.5 text-xs font-bold bg-white border border-indigo-200 rounded-xl outline-none"
              >
                <option value="MEMBRO">Perfil sugerido: MEMBRO</option>
                <option value="ADMIN">Perfil sugerido: ADMIN</option>
              </select>
              <select
                value={usosLink}
                onChange={(e) => setUsosLink(e.target.value)}
                className="px-3 py-2.5 text-xs font-bold bg-white border border-indigo-200 rounded-xl outline-none"
              >
                <option value="1">1 uso (1 pessoa)</option>
                <option value="5">Até 5 cadastros</option>
                <option value="20">Até 20 cadastros</option>
              </select>
              <select
                value={diasLink}
                onChange={(e) => setDiasLink(e.target.value)}
                className="px-3 py-2.5 text-xs font-bold bg-white border border-indigo-200 rounded-xl outline-none"
              >
                <option value="1">Válido por 24 horas</option>
                <option value="7">Válido por 7 dias</option>
                <option value="30">Válido por 30 dias</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={creatingLink}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-extrabold rounded-xl inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Link2 className="w-4 h-4" />
              {creatingLink ? 'Gerando...' : 'Gerar Link de Cadastro'}
            </button>
          </form>

          {/* Lista de links gerados */}
          <div className="space-y-2.5">
            {invites.map((inv) => {
              const url = buildInviteUrl(inv.token);
              const expired = new Date(inv.expira_em).getTime() < Date.now();
              const usedUp = inv.usos_realizados >= inv.usos_maximos;
              const available = inv.ativo && !expired && !usedUp;
              const shareText = `Olá! Use este link para fazer seu cadastro no Fidesp: ${url} (após cadastrar, vou ajustar seu perfil e liberar seu acesso).`;

              return (
                <div
                  key={inv.id}
                  className={`p-3.5 rounded-2xl border space-y-2 ${
                    available ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-65'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-slate-900">
                        {inv.observacao || 'Link de Cadastro Fidesp'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Usos: {inv.usos_realizados}/{inv.usos_maximos} • Perfil sugerido: {inv.papel_sugerido} •{' '}
                        {available ? 'Ativo' : !inv.ativo ? 'Revogado' : expired ? 'Expirado' : 'Esgotado'}
                      </p>
                    </div>
                    {available && (
                      <button
                        type="button"
                        onClick={() => handleRevokeInvite(inv.id)}
                        className="text-[11px] font-bold text-rose-600 hover:underline"
                      >
                        Revogar
                      </button>
                    )}
                  </div>

                  {available && (
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg bg-slate-100 text-[11px] text-slate-700 truncate">
                        {url}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy(inv.id, url)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        {copiedId === inv.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === inv.id ? 'Copiado!' : 'Copiar'}
                      </button>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </a>
                      <a
                        href={`mailto:?subject=${encodeURIComponent('Convite de Cadastro — Fidesp')}&body=${encodeURIComponent(shareText)}`}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Mail className="w-3.5 h-3.5" /> E-mail
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* LISTA DE USUÁRIOS LIBERADOS */}
      <div className="pt-3 border-t border-slate-100 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-500">
          <Users className="w-4 h-4" />
          Usuários Liberados ({approvedUsers.length})
        </div>

        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 overflow-hidden bg-white">
          {approvedUsers.map((u) => (
            <div key={u.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-slate-900">{u.nome}</p>
                  {u.is_master_admin ? (
                    <span className="px-2 py-0.5 rounded-full bg-slate-900 text-emerald-300 text-[10px] font-black">
                      ADMIN MASTER
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                      {u.papel_espaco || 'MEMBRO'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  @{u.username} • {u.email} {u.telefone ? `• ${u.telefone}` : ''}
                </p>
              </div>

              {!u.is_master_admin && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEdit(u)}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                    title="Editar usuário e perfil"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteUser(u)}
                    className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                    title="Excluir usuário"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
