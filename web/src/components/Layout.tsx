import React, { useState } from 'react';
import {
  LayoutDashboard,
  Receipt,
  Scale,
  Target,
  Settings,
  Plus,
  QrCode,
  LogOut,
  RefreshCw,
  CheckCircle2,
  CloudOff,
  ChevronLeft,
  ChevronRight,
  Users,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { monthLabelPT } from '../lib/format';
import { syncEngine } from '../lib/syncEngine';
import { InstallQrModal } from './InstallQrModal';

export type PageKey = 'dashboard' | 'transactions' | 'splits' | 'budgets' | 'settings';

interface Props {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onOpenQuickAdd: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<Props> = ({
  activePage,
  onNavigate,
  onOpenQuickAdd,
  children,
}) => {
  const {
    user,
    workspaces,
    activeWorkspace,
    setActiveWorkspaceId,
    members,
    selectedMonth,
    setSelectedMonth,
    selectedMemberId,
    setSelectedMemberId,
    syncStatus,
    logout,
  } = useApp();
  const [qrOpen, setQrOpen] = useState(false);

  const navItems: Array<{ key: PageKey; label: string; icon: React.ReactNode }> = [
    { key: 'dashboard', label: 'Início', icon: <LayoutDashboard className="w-[19px] h-[19px]" /> },
    { key: 'transactions', label: 'Contas', icon: <Receipt className="w-[19px] h-[19px]" /> },
    { key: 'splits', label: 'Rateio', icon: <Scale className="w-[19px] h-[19px]" /> },
    { key: 'budgets', label: 'Metas', icon: <Target className="w-[19px] h-[19px]" /> },
    { key: 'settings', label: 'Mais', icon: <Settings className="w-[19px] h-[19px]" /> },
  ];

  const shiftMonth = (delta: number) => {
    const [y, m] = selectedMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const initials = (user?.nome || 'U')
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <div className="min-h-screen flex bg-[#F6F8FB] text-slate-900">
      {/* Sidebar Desktop Moderna */}
      <aside className="hidden md:flex flex-col w-68 w-[264px] bg-[#0B1220] text-slate-100 shrink-0 no-print border-r border-slate-800/80">
        <div className="p-5 flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center font-black text-slate-950 text-xl shadow-lg shadow-emerald-500/20">
            F
          </div>
          <div>
            <h1 className="font-extrabold text-lg tracking-tight leading-none text-white">Fidesp</h1>
            <p className="text-[11px] text-emerald-400 font-semibold mt-0.5">Dia 01 & Dia 15</p>
          </div>
        </div>

        <div className="px-4 pb-4">
          <label className="text-[10px] uppercase tracking-widest text-slate-400 font-bold block mb-1.5 px-1">
            Espaço Ativo
          </label>
          <select
            value={activeWorkspace?.id || ''}
            onChange={(e) => setActiveWorkspaceId(e.target.value)}
            className="w-full bg-slate-800/90 border border-slate-700/80 text-white text-xs font-semibold rounded-xl px-3 py-2.5 outline-none focus:border-emerald-500 transition"
          >
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.tipo === 'COMPARTILHADO' ? '👥 ' : '👤 '}
                {w.nome}
              </option>
            ))}
          </select>
        </div>

        <nav className="flex-1 px-3 space-y-1">
          {navItems.map((item) => {
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onNavigate(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-950/50'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <button
            onClick={() => setQrOpen(true)}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-300 rounded-xl text-xs font-bold transition"
          >
            <QrCode className="w-4 h-4" />
            Instalar no Celular
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 text-emerald-400 text-xs font-extrabold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="truncate">
                <p className="text-xs font-bold text-white truncate">{user?.nome}</p>
                <p className="text-[10px] text-slate-400 truncate">@{user?.username || user?.email}</p>
              </div>
            </div>
            <button
              onClick={logout}
              title="Sair"
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-xl transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Área Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Topbar Glassmorphism */}
        <header className="sticky top-0 z-30 glass-bar border-b px-4 sm:px-6 py-3 space-y-2.5 no-print">
          <div className="flex items-center justify-between gap-3 max-w-6xl mx-auto">
            <div className="flex items-center gap-2.5">
              <div className="md:hidden w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-black flex items-center justify-center shadow-sm">
                F
              </div>
              <div className="md:hidden">
                <span className="font-extrabold text-base text-slate-900 leading-none block">Fidesp</span>
                <span className="text-[10px] text-slate-500 font-semibold">{activeWorkspace?.nome}</span>
              </div>

              {/* Seletor de Mês Desktop */}
              <div className="hidden md:flex items-center bg-slate-100/90 border border-slate-200/70 rounded-2xl p-1">
                <button
                  onClick={() => shiftMonth(-1)}
                  className="p-1.5 hover:bg-white rounded-xl text-slate-600 transition"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-3.5 text-sm font-extrabold text-slate-800 min-w-[152px] text-center">
                  {monthLabelPT(selectedMonth)}
                </span>
                <button
                  onClick={() => shiftMonth(1)}
                  className="p-1.5 hover:bg-white rounded-xl text-slate-600 transition"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {members.length > 1 && activeWorkspace?.my_role === 'ADMIN' && (
                <div className="hidden md:flex items-center gap-1.5 bg-slate-100/90 border border-slate-200/70 rounded-2xl px-3 py-2">
                  <Users className="w-4 h-4 text-slate-500" />
                  <select
                    value={selectedMemberId}
                    onChange={(e) => setSelectedMemberId(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-700 outline-none"
                  >
                    <option value="">Todas as pessoas</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => void syncEngine.probeAndFlush()}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border transition ${
                  syncStatus.state === 'synced'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                    : syncStatus.state === 'syncing'
                    ? 'bg-sky-50 text-sky-700 border-sky-200/80'
                    : 'bg-amber-50 text-amber-800 border-amber-300'
                }`}
              >
                {syncStatus.state === 'synced' && <CheckCircle2 className="w-3.5 h-3.5" />}
                {syncStatus.state === 'syncing' && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                {syncStatus.state === 'offline' && <CloudOff className="w-3.5 h-3.5" />}
                <span>
                  {syncStatus.state === 'synced'
                    ? 'Online'
                    : syncStatus.state === 'syncing'
                    ? 'Salvando...'
                    : syncStatus.pendingCount > 0
                    ? `Offline (${syncStatus.pendingCount})`
                    : 'Offline'}
                </span>
              </button>

              <button
                onClick={() => setQrOpen(true)}
                className="md:hidden p-2 bg-slate-100 active:bg-slate-200 rounded-xl text-slate-700"
                title="QR Code para Celular"
              >
                <QrCode className="w-4 h-4" />
              </button>

              <button
                onClick={logout}
                className="md:hidden p-2 bg-slate-100 active:bg-slate-200 rounded-xl text-slate-500"
                title="Sair"
              >
                <LogOut className="w-4 h-4" />
              </button>

              {activeWorkspace?.my_role !== 'VISUALIZADOR' && (
                <button
                  onClick={onOpenQuickAdd}
                  className="hidden md:flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-extrabold rounded-2xl shadow-md shadow-emerald-600/20 transition"
                >
                  <Plus className="w-4 h-4" />
                  Novo Lançamento
                </button>
              )}
            </div>
          </div>

          {/* Barra de Mês Mobile */}
          <div className="md:hidden flex items-center gap-2">
            <div className="flex items-center bg-slate-100/90 border border-slate-200/70 rounded-2xl p-0.5 flex-1 justify-between">
              <button onClick={() => shiftMonth(-1)} className="p-2 active:bg-white rounded-xl text-slate-700">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-extrabold text-slate-800">{monthLabelPT(selectedMonth)}</span>
              <button onClick={() => shiftMonth(1)} className="p-2 active:bg-white rounded-xl text-slate-700">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {workspaces.length > 1 && (
              <select
                value={activeWorkspace?.id || ''}
                onChange={(e) => setActiveWorkspaceId(e.target.value)}
                className="bg-slate-100 border border-slate-200/70 text-slate-800 text-xs font-bold rounded-2xl px-2.5 py-2.5 max-w-[125px] truncate outline-none"
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.nome}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-28 md:pb-10 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* FAB Mobile Moderno */}
      {activeWorkspace?.my_role !== 'VISUALIZADOR' && (
        <button
          onClick={onOpenQuickAdd}
          aria-label="Novo lançamento rápido"
          className="md:hidden fixed bottom-[84px] right-4 z-40 h-13 py-3 px-5 bg-gradient-to-r from-emerald-600 to-teal-600 active:scale-95 text-white rounded-full shadow-xl shadow-emerald-600/35 flex items-center gap-2 font-extrabold text-sm no-print transition"
        >
          <Plus className="w-5 h-5" />
          <span>Lançar</span>
        </button>
      )}

      {/* Barra Inferior Mobile Flutuante Glass */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 glass-bar border-t flex justify-around py-2 px-2 no-print shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)]">
        {navItems.map((item) => {
          const active = activePage === item.key;
          return (
            <button
              key={item.key}
              onClick={() => onNavigate(item.key)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-2xl text-[11px] font-bold transition ${
                active ? 'text-emerald-700 bg-emerald-50' : 'text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <InstallQrModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
};
